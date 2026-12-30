//! Native bridge for bb-plugin-tinyasr: offline speech recognition and spoken
//! language identification on the machine running bb.
//!
//! Commands:
//!   tinyasr-native transcribe --input FILE --models-dir DIR [--language auto|CODE]
//!                             [--threads N] [--beam N] [--hint TEXT] [--json]
//!   tinyasr-native languages  --models-dir DIR [--json]
//!   tinyasr-native version

use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

use serde_json::json;

const SAMPLE_RATE: u32 = tinyasr::SAMPLE_RATE;
const CORE_VAD: &str = "silero_vad.onnx";
const CORE_LID: &str = "tinylid.bin";
const CORE_PARA: &str = "tinypar.tpar";

struct Pack {
    name: String,
    file: String,
    languages: Vec<String>,
}

fn main() {
    if let Err(err) = run() {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first() else {
        print_usage();
        return Ok(());
    };
    let rest = &args[1..];
    match cmd.as_str() {
        "transcribe" => cmd_transcribe(rest),
        "languages" => cmd_languages(rest),
        "version" => {
            println!(
                "{}",
                json!({
                    "bridge": env!("CARGO_PKG_VERSION"),
                    "tinyasrApi": tinyasr::version(),
                })
            );
            Ok(())
        }
        "help" | "--help" | "-h" => {
            print_usage();
            Ok(())
        }
        other => Err(format!("unknown command `{other}` (try `help`)")),
    }
}

fn print_usage() {
    eprintln!(
        "tinyasr-native {}\n\
         \n\
         Usage:\n\
         \x20 tinyasr-native transcribe --input FILE --models-dir DIR [--language auto|CODE]\n\
         \x20                           [--threads N] [--beam N] [--hint TEXT] [--json]\n\
         \x20 tinyasr-native languages  --models-dir DIR [--json]\n\
         \x20 tinyasr-native version",
        env!("CARGO_PKG_VERSION")
    );
}

fn option(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|arg| arg == name)
        .and_then(|idx| args.get(idx + 1))
        .filter(|value| !value.starts_with("--"))
        .cloned()
}

fn flag(args: &[String], name: &str) -> bool {
    args.iter().any(|arg| arg == name)
}

fn require_option(args: &[String], name: &str) -> Result<String, String> {
    option(args, name).ok_or_else(|| format!("missing required option {name}"))
}

fn number_option(args: &[String], name: &str, default: usize, min: usize, max: usize) -> Result<usize, String> {
    match option(args, name) {
        None => Ok(default),
        Some(raw) => {
            let value: usize = raw
                .parse()
                .map_err(|_| format!("{name} must be an integer, got `{raw}`"))?;
            if value < min || value > max {
                return Err(format!("{name} must be between {min} and {max}, got {value}"));
            }
            Ok(value)
        }
    }
}

// ---------------------------------------------------------------------------
// TZF language discovery (mirrors TinyASR's public model metadata)

fn read_u16<R: Read>(reader: &mut R) -> Result<u16, String> {
    let mut buf = [0u8; 2];
    reader.read_exact(&mut buf).map_err(|err| err.to_string())?;
    Ok(u16::from_le_bytes(buf))
}

fn read_u32<R: Read>(reader: &mut R) -> Result<u32, String> {
    let mut buf = [0u8; 4];
    reader.read_exact(&mut buf).map_err(|err| err.to_string())?;
    Ok(u32::from_le_bytes(buf))
}

fn read_i32<R: Read>(reader: &mut R) -> Result<i32, String> {
    let mut buf = [0u8; 4];
    reader.read_exact(&mut buf).map_err(|err| err.to_string())?;
    Ok(i32::from_le_bytes(buf))
}

fn read_str<R: Read>(reader: &mut R) -> Result<String, String> {
    let len = read_u16(reader)? as usize;
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf).map_err(|err| err.to_string())?;
    String::from_utf8(buf).map_err(|_| "model file: invalid UTF-8".to_string())
}

/// Reads just the header of a `.tzf` file and returns its language codes,
/// without loading any tensors. Supports TZF1..TZF7.
fn read_tzf_languages(path: &Path) -> Result<Vec<String>, String> {
    let file = File::open(path).map_err(|err| format!("{}: {err}", path.display()))?;
    let mut reader = BufReader::with_capacity(16 * 1024, file);
    let mut magic = [0u8; 4];
    reader
        .read_exact(&mut magic)
        .map_err(|err| format!("{}: {err}", path.display()))?;
    let v3 = match &magic {
        b"TZF1" | b"TZF2" => false,
        b"TZF3" | b"TZF4" | b"TZF5" | b"TZF6" | b"TZF7" => true,
        _ => return Err(format!("{}: not a TinyASR model file", path.display())),
    };

    let cfg_len = read_u32(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
    let mut cfg = BTreeMap::new();
    for _ in 0..cfg_len {
        let key = read_str(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
        let value = read_i32(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
        cfg.insert(key, value);
    }
    let mut text = BTreeMap::new();
    if v3 {
        let text_len = read_u32(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
        for _ in 0..text_len {
            let key = read_str(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
            let value = read_str(&mut reader).map_err(|err| format!("{}: {err}", path.display()))?;
            text.insert(key, value);
        }
    }

    let n_langs = cfg.get("n_langs").copied().unwrap_or(0);
    if n_langs <= 0 || n_langs > 256 {
        return Err(format!("{}: missing or invalid n_langs", path.display()));
    }
    if v3 {
        let mut langs = Vec::with_capacity(n_langs as usize);
        for k in 0..n_langs {
            let code = text
                .get(&format!("lang.{k}"))
                .filter(|code| !code.is_empty())
                .ok_or_else(|| format!("{}: missing language {k}", path.display()))?;
            langs.push(code.clone());
        }
        return Ok(langs);
    }

    // TZF1/TZF2 legacy language tables (same rules as tinyasr/src/model.rs).
    let legacy_v2 = ["en", "ru", "uk", "es", "it", "pt", "uz", "fa", "km"];
    if cfg.contains_key("lang.0") {
        (0..n_langs)
            .map(|k| {
                let idx = *cfg
                    .get(&format!("lang.{k}"))
                    .ok_or_else(|| format!("{}: missing language {k}", path.display()))?;
                legacy_v2
                    .get(idx as usize)
                    .map(|code| (*code).to_string())
                    .ok_or_else(|| format!("{}: invalid language index {idx}", path.display()))
            })
            .collect()
    } else {
        match n_langs {
            3 => Ok(vec!["en".into(), "ru".into(), "uk".into()]),
            4 => Ok(vec!["en".into(), "es".into(), "it".into(), "pt".into()]),
            _ => Err(format!("{}: unknown legacy language set", path.display())),
        }
    }
}

fn scan_packs(models_dir: &Path) -> Result<Vec<Pack>, String> {
    let entries = fs::read_dir(models_dir)
        .map_err(|err| format!("cannot read models directory {}: {err}", models_dir.display()))?;
    let mut packs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("tzf") {
            continue;
        }
        let file = match path.file_name().and_then(|name| name.to_str()) {
            Some(name) => name.to_string(),
            None => continue,
        };
        let name = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or(&file)
            .to_string();
        match read_tzf_languages(&path) {
            Ok(languages) if !languages.is_empty() => packs.push(Pack { name, file, languages }),
            Ok(_) => eprintln!("warning: {} lists no languages, skipped", path.display()),
            Err(err) => eprintln!("warning: {err}, skipped"),
        }
    }
    packs.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(packs)
}

fn norm_lang(code: &str) -> String {
    code.trim().to_lowercase().replace('_', "-")
}

/// Finds the model pack and the canonical language code to pass to TinyASR.
/// Exact code wins; otherwise a plain base code picks the model's first variant.
fn find_language<'a>(packs: &'a [Pack], wanted: &str) -> Option<(&'a Pack, String)> {
    let wanted = norm_lang(wanted);
    if wanted.is_empty() {
        return None;
    }
    for pack in packs {
        for code in &pack.languages {
            if norm_lang(code) == wanted {
                return Some((pack, code.clone()));
            }
        }
    }
    let base = wanted.split('-').next().unwrap_or(&wanted);
    for pack in packs {
        for code in &pack.languages {
            if norm_lang(code).split('-').next() == Some(base) {
                return Some((pack, code.clone()));
            }
        }
    }
    None
}

fn cmd_languages(args: &[String]) -> Result<(), String> {
    let models_dir = PathBuf::from(require_option(args, "--models-dir")?);
    let packs = scan_packs(&models_dir)?;
    let mut seen = HashSet::new();
    let mut languages: Vec<String> = Vec::new();
    let pack_json: Vec<_> = packs
        .iter()
        .map(|pack| {
            for code in &pack.languages {
                if seen.insert(norm_lang(code)) {
                    languages.push(code.clone());
                }
            }
            json!({
                "name": pack.name,
                "file": pack.file,
                "languages": pack.languages,
            })
        })
        .collect();
    if flag(args, "--json") {
        println!(
            "{}",
            json!({
                "modelsDir": models_dir.display().to_string(),
                "packs": pack_json,
                "languages": languages,
            })
        );
    } else {
        for pack in &packs {
            println!("{}\t{}", pack.name, pack.languages.join(","));
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Audio input

fn read_wav(path: &Path) -> Result<(Vec<f32>, u32), String> {
    let mut reader =
        hound::WavReader::open(path).map_err(|err| format!("WAV: {err}"))?;
    let spec = reader.spec();
    let channels = spec.channels.max(1) as usize;
    let scale = if spec.sample_format == hound::SampleFormat::Int {
        1.0f32 / ((1u64 << (spec.bits_per_sample.saturating_sub(1))).max(1) as f32)
    } else {
        1.0f32
    };
    let mono: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => {
            let samples: Vec<f32> = reader
                .samples::<f32>()
                .collect::<Result<_, _>>()
                .map_err(|err| format!("WAV: {err}"))?;
            samples
                .chunks(channels)
                .map(|frame| frame.iter().copied().sum::<f32>() / channels as f32)
                .collect()
        }
        hound::SampleFormat::Int => {
            let samples: Vec<i32> = reader
                .samples::<i32>()
                .collect::<Result<_, _>>()
                .map_err(|err| format!("WAV: {err}"))?;
            samples
                .chunks(channels)
                .map(|frame| {
                    frame.iter().map(|sample| *sample as f32 * scale).sum::<f32>()
                        / channels as f32
                })
                .collect()
        }
    };
    Ok((mono, spec.sample_rate))
}

fn read_with_ffmpeg(path: &Path) -> Result<Vec<f32>, String> {
    let ffmpeg = std::env::var("TINYASR_FFMPEG").unwrap_or_else(|_| "ffmpeg".to_string());
    let output = Command::new(&ffmpeg)
        .args(["-v", "error", "-nostdin", "-i"])
        .arg(path)
        .args([
            "-f", "f32le", "-ac", "1", "-ar", &SAMPLE_RATE.to_string(), "-",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|err| {
            format!(
                "cannot run `{ffmpeg}` to decode {}: {err}. Install ffmpeg or pass a WAV file.",
                path.display()
            )
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "`{ffmpeg}` could not decode {}: {}",
            path.display(),
            stderr.trim()
        ));
    }
    let pcm: Vec<f32> = output
        .stdout
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
        .collect();
    if pcm.is_empty() {
        return Err(format!("{}: decoded audio is empty", path.display()));
    }
    Ok(pcm)
}

/// Decodes any input accepted by ffmpeg to 16 kHz mono f32. WAV files also
/// decode without ffmpeg.
fn load_audio_16k(path: &Path) -> Result<Vec<f32>, String> {
    let mut header = [0u8; 4];
    let mut is_riff = false;
    if let Ok(mut file) = File::open(path) {
        if file.read_exact(&mut header).is_ok() {
            is_riff = &header == b"RIFF";
        }
    }
    if is_riff {
        if let Ok((pcm, rate)) = read_wav(path) {
            if pcm.is_empty() {
                return Err(format!("{}: WAV has no samples", path.display()));
            }
            if rate == SAMPLE_RATE {
                return Ok(pcm);
            }
            let resampled = tinyasr::lid::resample(&pcm, rate, SAMPLE_RATE);
            if resampled.is_empty() {
                return Err(format!(
                    "{}: sample rate {rate} Hz is outside the supported 1000-768000 Hz range",
                    path.display()
                ));
            }
            return Ok(resampled);
        }
    }
    read_with_ffmpeg(path)
}

// ---------------------------------------------------------------------------
// Transcription

fn join_text(words: &[tinyasr::Word]) -> String {
    let mut out = String::new();
    for (idx, word) in words.iter().enumerate() {
        if word.text == "\n" || word.text == "\n\n" {
            out.push_str(&word.text);
            continue;
        }
        if idx > 0 && !word.join && !out.is_empty() && !out.ends_with('\n') {
            out.push(' ');
        }
        out.push_str(&word.text);
    }
    out
}

fn validate_core(models_dir: &Path, need_lid: bool) -> Result<(PathBuf, Option<PathBuf>), String> {
    let vad = models_dir.join(CORE_VAD);
    if !vad.is_file() {
        return Err(format!(
            "missing {} in {} — run `bb tinyasr models fetch`",
            CORE_VAD,
            models_dir.display()
        ));
    }
    if need_lid {
        let lid = models_dir.join(CORE_LID);
        if !lid.is_file() {
            return Err(format!(
                "missing {} in {} (needed for auto language detection) — run `bb tinyasr models fetch`",
                CORE_LID,
                models_dir.display()
            ));
        }
    }
    let para = models_dir.join(CORE_PARA);
    Ok((vad, para.is_file().then_some(para)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(text: &str, join: bool) -> tinyasr::Word {
        tinyasr::Word { text: text.to_string(), start: 0.0, end: 0.0, join }
    }

    #[test]
    fn finds_exact_language_then_first_variant() {
        let packs = vec![
            Pack { name: "en-es-it-pt".into(), file: "en-es-it-pt.tzf".into(), languages: vec!["en".into(), "es".into(), "it".into(), "pt".into()] },
            Pack { name: "uz".into(), file: "uz.tzf".into(), languages: vec!["uz-Latn".into(), "uz-Cyrl".into()] },
        ];
        let (pack, code) = find_language(&packs, "IT").expect("exact match");
        assert_eq!((pack.name.as_str(), code.as_str()), ("en-es-it-pt", "it"));
        let (pack, code) = find_language(&packs, "uz").expect("base match");
        assert_eq!((pack.name.as_str(), code.as_str()), ("uz", "uz-Latn"));
        let (_, code) = find_language(&packs, "uz_cyrl").expect("normalized exact match");
        assert_eq!(code, "uz-Cyrl");
        assert!(find_language(&packs, "xx").is_none());
    }

    #[test]
    fn joins_words_honouring_join_flags_and_paragraph_breaks() {
        let words = vec![
            word("Привет,", false),
            word("мир!", false),
            word("\n", true),
            word("Как", true),
            word("дела?", false),
        ];
        assert_eq!(join_text(&words), "Привет, мир!\nКак дела?");
    }
}

fn cmd_transcribe(args: &[String]) -> Result<(), String> {
    let input = PathBuf::from(require_option(args, "--input")?);
    let models_dir = PathBuf::from(require_option(args, "--models-dir")?);
    let language = option(args, "--language").unwrap_or_else(|| "auto".to_string());
    let threads = number_option(args, "--threads", 4, 1, 64)?;
    let beam = number_option(args, "--beam", tinyasr::DEFAULT_BEAM, 1, 16)?;
    let hint = option(args, "--hint").filter(|value| !value.trim().is_empty());
    let json_output = flag(args, "--json");

    let total_started = Instant::now();
    let packs = scan_packs(&models_dir)?;
    if packs.is_empty() {
        return Err(format!(
            "no .tzf language models found in {} — run `bb tinyasr models fetch`",
            models_dir.display()
        ));
    }

    let audio = load_audio_16k(&input)?;
    let duration_s = audio.len() as f64 / SAMPLE_RATE as f64;
    if duration_s < 0.05 {
        return Err("audio is too short to transcribe".to_string());
    }

    let auto = language.eq_ignore_ascii_case("auto");
    let (vad_path, para_path) = validate_core(&models_dir, auto)?;
    let vad_bytes = fs::read(&vad_path).map_err(|err| format!("cannot read VAD: {err}"))?;

    let (pack, target_lang, lid_probability) = if auto {
        let lid_path = models_dir.join(CORE_LID);
        let lid_bytes = fs::read(&lid_path).map_err(|err| format!("cannot read tinylid: {err}"))?;
        let mut lid =
            tinyasr::lid::Model::from_bytes(&lid_bytes).map_err(|err| format!("tinylid: {err}"))?;
        lid.set_vad(&vad_bytes)
            .map_err(|err| format!("tinylid VAD: {err}"))?;
        lid.set_threads(threads);
        let mut candidates: Vec<&str> = Vec::new();
        let mut seen = HashSet::new();
        for p in &packs {
            for code in &p.languages {
                if seen.insert(norm_lang(code)) {
                    candidates.push(code.as_str());
                }
            }
        }
        let (detected, probability) = lid
            .detect(&audio, &candidates)
            .ok_or_else(|| "no speech detected in the recording".to_string())?;
        let (pack, canonical) = find_language(&packs, &detected)
            .ok_or_else(|| format!("tinylid detected `{detected}`, but no installed model has it"))?;
        (pack.name.clone(), canonical, Some(probability))
    } else {
        let (pack, canonical) = find_language(&packs, &language).ok_or_else(|| {
            let installed: Vec<String> = packs
                .iter()
                .flat_map(|p| p.languages.iter().cloned())
                .collect();
            format!(
                "language `{language}` is not in any installed model ({})",
                installed.join(", ")
            )
        })?;
        (pack.name.clone(), canonical, None)
    };

    let pack_ref = packs
        .iter()
        .find(|p| p.name == pack)
        .ok_or_else(|| format!("internal error: model pack `{pack}` vanished"))?;
    let asr_path = models_dir.join(&pack_ref.file);

    let load_started = Instant::now();
    let mut models = tinyasr::Models::load_file(&asr_path, &vad_path)
        .map_err(|err| format!("cannot load {}: {err}", asr_path.display()))?;
    models.set_threads(threads);
    if let Some(para) = para_path {
        models
            .set_para_file(Some(para.as_path()))
            .map_err(|err| format!("cannot load tinypar: {err}"))?;
    }
    let load_ms = load_started.elapsed().as_secs_f64() * 1000.0;

    let decode_started = Instant::now();
    let mut transcription = tinyasr::Transcription::new(&models, &target_lang, beam)?;
    if let Some(text) = &hint {
        let phrases: Vec<&str> = text
            .split(|c: char| {
                c.is_whitespace() || matches!(c, ',' | ';' | '|' | '\n' | '\r' | '\t')
            })
            .map(str::trim)
            .filter(|word| !word.is_empty())
            .take(64)
            .collect();
        if !phrases.is_empty() {
            transcription.set_context_phrases(&phrases, 0.0);
        }
    }

    let mut words: Vec<tinyasr::Word> = Vec::new();
    for chunk in audio.chunks(16_000) {
        transcription.push(chunk);
        while let Some(batch) = transcription.next() {
            words.extend(batch);
        }
    }
    transcription.finish();
    while let Some(batch) = transcription.next() {
        words.extend(batch);
    }
    let decode_ms = decode_started.elapsed().as_secs_f64() * 1000.0;
    let elapsed_ms = total_started.elapsed().as_secs_f64() * 1000.0;
    let text = join_text(&words);

    if json_output {
        let word_json: Vec<_> = words
            .iter()
            .map(|word| {
                json!({
                    "text": word.text,
                    "start": word.start,
                    "end": word.end,
                    "join": word.join,
                })
            })
            .collect();
        let result = json!({
            "text": text,
            "language": target_lang,
            "requestedLanguage": language,
            "languageProbability": lid_probability,
            "pack": pack,
            "durationSeconds": duration_s,
            "elapsedMs": elapsed_ms,
            "loadMs": load_ms,
            "decodeMs": decode_ms,
            "realtimeFactor": if elapsed_ms > 0.0 { duration_s * 1000.0 / elapsed_ms } else { 0.0 },
            "words": word_json,
        });
        println!("{result}");
    } else {
        println!("{text}");
    }
    Ok(())
}
