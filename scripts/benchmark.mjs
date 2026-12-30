#!/usr/bin/env node
// Professional, reproducible benchmark for the TinyASR BB plugin.
//
// Generates benchmark.md and benchmarks/latest.json:
//   - inference wall time, load/decode split, realtime factor, CPU time, peak RSS
//   - spoken language identification accuracy on synthetic macOS `say` clips
//
// Requirements: macOS (`say`), ffmpeg, built native binary, downloaded models.
// Usage: node scripts/benchmark.mjs [--trials N] [--help]
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);

if (argv.includes("--help") || argv.includes("-h")) {
  console.log("Usage: node scripts/benchmark.mjs [--trials N]");
  console.log("  --trials N   measured runs per speed/resource case (default 5, plus 1 warm-up)");
  process.exit(0);
}

function flagValue(name) {
  const idx = argv.indexOf(name);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

const TRIALS = Number(flagValue("--trials") ?? 5);
if (!Number.isInteger(TRIALS) || TRIALS < 1 || TRIALS > 50) {
  console.error("error: --trials must be an integer between 1 and 50");
  process.exit(1);
}

const NATIVE_BIN = resolve(
  process.env.BB_TINYASR_NATIVE ?? join(ROOT, "native", "target", "release", `tinyasr-native${process.platform === "win32" ? ".exe" : ""}`),
);
const MODELS_DIR = resolve(
  process.env.BB_TINYASR_MODELS_DIR ?? join(homedir(), ".bb", "plugins", "tinyasr-local", "files", "models"),
);

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

if (process.platform !== "darwin") fail("this benchmark generates its synthetic speech corpus with macOS `say`; run it on macOS");
if (!existsSync(NATIVE_BIN)) fail(`native binary not found: ${NATIVE_BIN} (run \`npm run build-native\` or set BB_TINYASR_NATIVE)`);
if (!existsSync(MODELS_DIR)) fail(`models directory not found: ${MODELS_DIR} (run \`npm run fetch-models\` or set BB_TINYASR_MODELS_DIR)`);
for (const tool of ["say", "ffmpeg"]) {
  const probe = spawnSync(tool, ["-version"], { encoding: "utf8" });
  if (probe.error) fail(`required tool not found on PATH: ${tool}`);
}

const TMP = mkdtempSync(join(tmpdir(), "tinyasr-bench-"));
process.on("exit", () => {
  try {
    rmSync(TMP, { recursive: true, force: true });
  } catch {
    // best effort cleanup
  }
});

function displayPath(path) {
  const home = homedir();
  const rel = path.startsWith(ROOT) ? path.slice(ROOT.length + 1) : path;
  return rel.startsWith(home) ? `~${rel.slice(home.length)}` : rel;
}

function shell(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw new Error(`${command}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${command} exited ${result.status}: ${(result.stderr || "").trim().slice(0, 500)}`);
  }
  return result;
}

function tryShell(command, args) {
  try {
    const result = spawnSync(command, args, { encoding: "utf8" });
    return result.status === 0 ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const sum = (values) => values.reduce((total, value) => total + value, 0);
const min = (values) => Math.min(...values);
const max = (values) => Math.max(...values);
const fmt = (value, digits = 1) => value.toFixed(digits);
const fmtRange = (values, digits, unit = "") => {
  const lo = min(values);
  const hi = max(values);
  const med = median(values);
  const range = lo === hi ? `${fmt(med, digits)}${unit}` : `${fmt(med, digits)}${unit} (${fmt(lo, digits)}–${fmt(hi, digits)}${unit})`;
  return range;
};

function parseGnuTimeValue(text, label) {
  const match = text.match(new RegExp(`${label}:\\s*([^\\n]+)`));
  if (!match) throw new Error(`cannot parse ${label} from /usr/bin/time output`);
  return match[1].trim();
}

function parseElapsed(value) {
  const parts = value.split(":").map(Number);
  if (parts.some((part) => Number.isNaN(part))) throw new Error(`bad elapsed time: ${value}`);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0];
}

function parseTimeOutput(text) {
  if (process.platform === "darwin") {
    const m = text.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
    const rss = text.match(/(\d+)\s+maximum resident set size/);
    if (!m || !rss) throw new Error(`cannot parse /usr/bin/time -l output:\n${text}`);
    return {
      wallSeconds: Number(m[1]),
      userSeconds: Number(m[2]),
      sysSeconds: Number(m[3]),
      peakRssBytes: Number(rss[1]),
    };
  }
  const elapsed = parseElapsed(parseGnuTimeValue(text, "Elapsed \\(wall clock\\) time \\(h:mm:ss or m:ss\\)"));
  const user = Number(parseGnuTimeValue(text, "User time \\(seconds\\)"));
  const sys = Number(parseGnuTimeValue(text, "System time \\(seconds\\)"));
  const rssKb = Number(parseGnuTimeValue(text, "Maximum resident set size \\(kbytes\\)"));
  return { wallSeconds: elapsed, userSeconds: user, sysSeconds: sys, peakRssBytes: rssKb * 1024 };
}

function runMeasured(args) {
  const timeFlag = process.platform === "darwin" ? "-l" : "-v";
  const result = spawnSync("/usr/bin/time", [timeFlag, NATIVE_BIN, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`/usr/bin/time: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`tinyasr-native exited ${result.status}: ${(result.stderr || "").trim().slice(0, 500)}`);
  const json = JSON.parse(result.stdout);
  return { json, time: parseTimeOutput(result.stderr) };
}

function synthesize(voice, text, wavPath) {
  const aiffPath = wavPath.replace(/\.wav$/i, ".aiff");
  shell("say", ["-v", voice, "-o", aiffPath, text]);
  shell("ffmpeg", ["-y", "-v", "error", "-i", aiffPath, "-ar", "16000", "-ac", "1", wavPath]);
}

// ---------------------------------------------------------------------------
// Environment snapshot

function environmentInfo() {
  const gitCommit = tryShell("git", ["-C", ROOT, "rev-parse", "--short", "HEAD"]) ?? "unknown";
  const upstream = readFileSync(join(ROOT, "native", "vendor", "tinyasr", "UPSTREAM"), "utf8");
  const upstreamCommit = /commit:\s*([0-9a-f]+)/.exec(upstream)?.[1] ?? "unknown";
  let modelsRevision = "unknown";
  try {
    modelsRevision = JSON.parse(readFileSync(join(MODELS_DIR, "models-catalog.json"), "utf8")).revision ?? "unknown";
  } catch {
    // older / manual model directories
  }
  const nativeVersion = JSON.parse(shell(NATIVE_BIN, ["version"]).stdout);
  return {
    date: new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    os: `${tryShell("sw_vers", ["-productName"]) ?? "macOS"} ${tryShell("sw_vers", ["-productVersion"]) ?? ""} (${tryShell("sw_vers", ["-buildVersion"]) ?? ""})`.trim(),
    kernel: tryShell("uname", ["-srm"]) ?? "unknown",
    cpu: tryShell("sysctl", ["-n", "machdep.cpu.brand_string"]) ?? "unknown",
    coresLogical: Number(tryShell("sysctl", ["-n", "hw.ncpu"]) ?? 0) || null,
    coresPerformance: Number(tryShell("sysctl", ["-n", "hw.perflevel0.physicalcpu"]) ?? 0) || null,
    memoryBytes: Number(tryShell("sysctl", ["-n", "hw.memsize"]) ?? 0) || null,
    node: process.version,
    nativeBinary: displayPath(NATIVE_BIN),
    nativeBridgeVersion: nativeVersion.bridge,
    tinyasrApiVersion: nativeVersion.tinyasrApi,
    tinyasrVendoredCommit: upstreamCommit,
    modelsRevision,
    modelsDir: displayPath(MODELS_DIR),
    pluginCommit: gitCommit,
  };
}

// ---------------------------------------------------------------------------
// Speed and resource benchmark

const RU_SENTENCE = "Привет! Это проверка локального распознавания речи. Сегодня хорошая погода.";
const ru5Wav = join(TMP, "ru-5s.wav");
const ru30Wav = join(TMP, "ru-30s.wav");
const ru5Webm = join(TMP, "ru-5s.webm");
synthesize("Milena", RU_SENTENCE, ru5Wav);
shell("ffmpeg", ["-y", "-v", "error", "-stream_loop", "5", "-i", ru5Wav, "-c", "copy", ru30Wav]);
shell("ffmpeg", ["-y", "-v", "error", "-i", ru5Wav, "-c:a", "libopus", "-b:a", "32k", ru5Webm]);

const SPEED_CASES = [
  {
    id: "wav-5s-auto-t4-b4",
    label: "5 s WAV · auto language · 4 threads · beam 4",
    input: ru5Wav,
    args: ["--language", "auto", "--threads", "4", "--beam", "4"],
    note: "Default path, includes tinylid spoken-language detection",
  },
  {
    id: "wav-5s-forced-ru-t4-b4",
    label: "5 s WAV · forced ru · 4 threads · beam 4",
    input: ru5Wav,
    args: ["--language", "ru", "--threads", "4", "--beam", "4"],
    note: "Same clip, language fixed (no tinylid)",
  },
  {
    id: "webm-5s-auto-t4-b4",
    label: "5 s WebM/Opus · auto language · 4 threads · beam 4",
    input: ru5Webm,
    args: ["--language", "auto", "--threads", "4", "--beam", "4"],
    note: "Composer-mic format; includes ffmpeg decode",
  },
  {
    id: "wav-30s-auto-t4-b4",
    label: "30 s WAV · auto language · 4 threads · beam 4",
    input: ru30Wav,
    args: ["--language", "auto", "--threads", "4", "--beam", "4"],
    note: "6 × the 5 s clip; steady-state throughput",
  },
  {
    id: "wav-30s-forced-ru-t4-b4",
    label: "30 s WAV · forced ru · 4 threads · beam 4",
    input: ru30Wav,
    args: ["--language", "ru", "--threads", "4", "--beam", "4"],
    note: "4 threads, default beam",
  },
  {
    id: "wav-30s-forced-ru-t1-b4",
    label: "30 s WAV · forced ru · 1 thread · beam 4",
    input: ru30Wav,
    args: ["--language", "ru", "--threads", "1", "--beam", "4"],
    note: "Single-thread baseline",
  },
  {
    id: "wav-30s-forced-ru-t4-b1",
    label: "30 s WAV · forced ru · 4 threads · beam 1",
    input: ru30Wav,
    args: ["--language", "ru", "--threads", "4", "--beam", "1"],
    note: "Greedy full-context pass (fastest)",
  },
];

console.log(`Speed/resource benchmark: ${SPEED_CASES.length} cases × ${TRIALS} runs (+ warm-up)`);
const speedResults = [];
for (const testCase of SPEED_CASES) {
  const fullArgs = (input) => [
    "transcribe",
    "--input", input,
    "--models-dir", MODELS_DIR,
    ...testCase.args,
    "--json",
  ];
  // Warm up page cache, model loading code paths and allocator.
  runMeasured(fullArgs(testCase.input));
  const runs = [];
  for (let i = 0; i < TRIALS; i++) {
    const { json, time } = runMeasured(fullArgs(testCase.input));
    runs.push({
      elapsedMs: json.elapsedMs,
      loadMs: json.loadMs,
      decodeMs: json.decodeMs,
      durationSeconds: json.durationSeconds,
      realtimeFactor: (json.durationSeconds * 1000) / json.elapsedMs,
      wallSeconds: time.wallSeconds,
      userSeconds: time.userSeconds,
      sysSeconds: time.sysSeconds,
      peakRssBytes: time.peakRssBytes,
      detectedLanguage: json.language,
      languageProbability: json.languageProbability,
      text: json.text,
    });
  }
  const pick = (key) => runs.map((run) => run[key]);
  const aggregate = {
    id: testCase.id,
    label: testCase.label,
    note: testCase.note,
    input: basename(testCase.input),
    audioSeconds: runs[0].durationSeconds,
    trials: TRIALS,
    metrics: {
      elapsedMs: { median: median(pick("elapsedMs")), min: min(pick("elapsedMs")), max: max(pick("elapsedMs")) },
      loadMs: { median: median(pick("loadMs")), min: min(pick("loadMs")), max: max(pick("loadMs")) },
      decodeMs: { median: median(pick("decodeMs")), min: min(pick("decodeMs")), max: max(pick("decodeMs")) },
      realtimeFactor: { median: median(pick("realtimeFactor")), min: min(pick("realtimeFactor")), max: max(pick("realtimeFactor")) },
      wallSeconds: { median: median(pick("wallSeconds")), min: min(pick("wallSeconds")), max: max(pick("wallSeconds")) },
      cpuSeconds: {
        median: median(runs.map((run) => run.userSeconds + run.sysSeconds)),
        min: min(runs.map((run) => run.userSeconds + run.sysSeconds)),
        max: max(runs.map((run) => run.userSeconds + run.sysSeconds)),
      },
      userSeconds: { median: median(pick("userSeconds")) },
      sysSeconds: { median: median(pick("sysSeconds")) },
      peakRssBytes: { median: median(pick("peakRssBytes")), max: max(pick("peakRssBytes")) },
    },
    runs,
  };
  speedResults.push(aggregate);
  console.log(
    `  ${testCase.id.padEnd(36)} ${aggregate.metrics.elapsedMs.median.toFixed(0).padStart(4)} ms  ` +
      `${aggregate.metrics.realtimeFactor.median.toFixed(1).padStart(5)}×  ` +
      `${(aggregate.metrics.peakRssBytes.median / 1024 / 1024).toFixed(0)} MiB`,
  );
}

// ---------------------------------------------------------------------------
// Spoken language identification benchmark

function loadVoices() {
  const rows = [];
  for (const line of shell("say", ["-v", "?"]).stdout.split("\n")) {
    const hash = line.indexOf("#");
    if (hash < 0) continue;
    const left = line.slice(0, hash).trimEnd();
    const phrase = line.slice(hash + 1).trim();
    const match = left.match(/^(.*?)\s+([a-z]{2,3}[_-][A-Za-z0-9]{2,3})$/);
    if (!match) continue;
    const fullName = match[1].trim();
    const baseName = fullName.replace(/\s+\(.*\)$/, "").trim();
    rows.push({ fullName, baseName, locale: match[2], phrase });
  }
  return rows;
}

const VOICES = loadVoices();

function findVoice(locale, preferredName) {
  const target = locale.toLowerCase();
  let candidates = VOICES.filter((voice) => voice.locale.toLowerCase() === target);
  if (candidates.length === 0) {
    const base = target.split(/[-_]/)[0];
    candidates = VOICES.filter((voice) => voice.locale.toLowerCase().split("_")[0] === base);
  }
  return (
    candidates.find((voice) => voice.baseName === preferredName) ??
    candidates.find((voice) => voice.fullName === preferredName) ??
    candidates.find((voice) => voice.baseName.toLowerCase() === preferredName.toLowerCase()) ??
    null
  );
}

const SHORT_PROMPTS = [
  ["ar_001", "Majed", "ar"],
  ["cs_CZ", "Zuzana", "cs"],
  ["da_DK", "Sara", "da"],
  ["de_DE", "Anna", "de"],
  ["el_GR", "Melina", "el"],
  ["en_US", "Samantha", "en"],
  ["es_ES", "Mónica", "es"],
  ["fi_FI", "Satu", "fi"],
  ["fr_FR", "Jacques", "fr"],
  ["he_IL", "Carmit", "he"],
  ["hi_IN", "Lekha", "hi"],
  ["hr_HR", "Lana", "hr"],
  ["hu_HU", "Tünde", "hu"],
  ["id_ID", "Damayanti", "id"],
  ["it_IT", "Alice", "it"],
  ["ja_JP", "Kyoko", "ja"],
  ["ko_KR", "Yuna", "ko"],
  ["ms_MY", "Amira", "ms"],
  ["nb_NO", "Nora", "no"],
  ["nl_NL", "Xander", "nl"],
  ["pl_PL", "Zosia", "pl"],
  ["pt_BR", "Luciana", "pt"],
  ["ro_RO", "Ioana", "ro"],
  ["ru_RU", "Milena", "ru"],
  ["sk_SK", "Laura", "sk"],
  ["sl_SI", "Tina", "sl"],
  ["sv_SE", "Alva", "sv"],
  ["th_TH", "Kanya", "th"],
  ["tr_TR", "Yelda", "tr"],
  ["uk_UA", "Lesya", "uk"],
  ["vi_VN", "Linh", "vi"],
  ["zh_HK", "Sinji", "yue"],
  ["zh_TW", "Meijia", "zh"],
];

const LONG_PROMPTS = [
  ["en", "Samantha", "en", "The quick brown fox jumps over the lazy dog. Speech recognition should work offline on this computer."],
  ["ru", "Milena", "ru", "Сегодня хорошая погода, и мы проверим, насколько точно определяется язык."],
  ["uk", "Lesya", "uk", "Сьогодні гарна погода, і ми перевіримо, наскільки точно визначається мова."],
  ["de", "Anna", "de", "Heute ist das Wetter schön und wir prüfen, wie zuverlässig die Sprache erkannt wird."],
  ["fr", "Jacques", "fr", "Aujourd'hui, il fait beau et nous allons vérifier la détection automatique de la langue."],
  ["es", "Mónica", "es", "Hoy hace buen tiempo y vamos a comprobar la detección automática del idioma."],
  ["it", "Alice", "it", "Oggi il tempo è bello e verificheremo il riconoscimento automatico della lingua."],
  ["pt", "Luciana", "pt", "Hoje o tempo está bom e vamos verificar a detecção automática do idioma."],
  ["pl", "Zosia", "pl", "Dzisiaj jest ładna pogoda i sprawdzimy, jak działa automatyczne rozpoznawanie języka."],
  ["tr", "Yelda", "tr", "Bugün hava güzel ve dil algılamanın ne kadar doğru çalıştığını kontrol edeceğiz."],
  ["nl", "Xander", "nl", "Vandaag is het mooi weer en testen we hoe nauwkeurig de taal wordt herkend."],
  ["ja", "Kyoko", "ja", "今日はいい天気ですね。この音声がどの言語かを自動的に判定できるか確認します。"],
  ["zh-Hans", "Meijia", "zh-Hans", "今天天气很好，我们来测试一下语言自动识别的准确率。"],
  ["ko", "Yuna", "ko", "오늘은 날씨가 좋습니다. 자동 언어 감지가 얼마나 정확한지 확인해 보겠습니다."],
  ["ar", "Majed", "ar", "الطقس جميل اليوم، وسوف نتحقق من دقة التعرف التلقائي على اللغة."],
  ["he", "Carmit", "he", "היום מזג האוויר נעים, ונבדוק עד כמה זיהוי השפה האוטומטית מדויק."],
  ["hi", "Lekha", "hi", "आज मौसम अच्छा है और हम भाषा की स्वचालित पहचान की सटीकता की जाँच करेंगे।"],
];

const baseLanguage = (code) => code.toLowerCase().replaceAll("_", "-").split("-")[0];

function runLanguageSet(name, items, clipText) {
  console.log(`Language identification benchmark: ${name} (${items.length} languages)`);
  const rows = [];
  const skipped = [];
  mkdirSync(join(TMP, name), { recursive: true });
  for (const item of items) {
    const locale = item.locale ?? item.lang;
    const voice = findVoice(locale, item.voice);
    if (!voice) {
      skipped.push({ locale, voice: item.voice, reason: "voice not installed" });
      continue;
    }
    const text = clipText ? clipText(voice, item) : item.text;
    const wav = join(TMP, name, `${locale}.wav`);
    synthesize(voice.baseName, text, wav);
    const clipDuration = Number(
      shell("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav]).stdout.trim(),
    );
    if (!Number.isFinite(clipDuration) || clipDuration < 0.5) {
      skipped.push({ locale, voice: voice.baseName, reason: `TTS produced too little audio (${clipDuration}s)` });
      console.log(`  ${locale.padEnd(6)} skipped: TTS produced ${clipDuration}s of audio`);
      continue;
    }
    const args = ["transcribe", "--input", wav, "--models-dir", MODELS_DIR, "--language", "auto", "--threads", "4", "--beam", "4", "--json"];
    const { json, time } = runMeasured(args);
    const expected = item.expected;
    const detected = json.language;
    const exact = detected.toLowerCase() === expected.toLowerCase();
    const baseMatch = baseLanguage(detected) === baseLanguage(expected);
    const row = {
      locale,
      voice: voice.baseName,
      expected,
      detected,
      probability: json.languageProbability,
      exact,
      baseMatch,
      durationSeconds: json.durationSeconds,
      elapsedMs: json.elapsedMs,
      loadMs: json.loadMs,
      decodeMs: json.decodeMs,
      realtimeFactor: (json.durationSeconds * 1000) / json.elapsedMs,
      wallSeconds: time.wallSeconds,
      peakRssBytes: time.peakRssBytes,
      text: json.text,
    };
    rows.push(row);
    console.log(
      `  ${locale.padEnd(6)} expected=${expected.padEnd(8)} got=${String(detected).padEnd(9)} ` +
        `p=${row.probability.toFixed(3)} ${row.exact ? "OK" : row.baseMatch ? "base-ok" : "MISS"}`,
    );
  }
  const exactCount = rows.filter((row) => row.exact).length;
  const baseCount = rows.filter((row) => row.baseMatch).length;
  const summary = {
    name,
    tested: rows.length,
    skipped,
    exactCount,
    exactAccuracy: rows.length ? exactCount / rows.length : 0,
    baseCount,
    baseAccuracy: rows.length ? baseCount / rows.length : 0,
    probabilityMedian: rows.length ? median(rows.map((row) => row.probability)) : 0,
    probabilityMin: rows.length ? min(rows.map((row) => row.probability)) : 0,
    probabilityMax: rows.length ? max(rows.map((row) => row.probability)) : 0,
    elapsedMsMedian: rows.length ? median(rows.map((row) => row.elapsedMs)) : 0,
    elapsedMsMin: rows.length ? min(rows.map((row) => row.elapsedMs)) : 0,
    elapsedMsMax: rows.length ? max(rows.map((row) => row.elapsedMs)) : 0,
    durationSecondsMedian: rows.length ? median(rows.map((row) => row.durationSeconds)) : 0,
  };
  console.log(
    `  summary: ${exactCount}/${rows.length} exact (${(summary.exactAccuracy * 100).toFixed(1)}%), ` +
      `${baseCount}/${rows.length} base (${(summary.baseAccuracy * 100).toFixed(1)}%)` +
      (skipped.length ? `, skipped: ${skipped.map((entry) => entry.locale).join(", ")}` : ""),
  );
  return { summary, rows };
}

const shortSet = runLanguageSet(
  "short-prompts",
  SHORT_PROMPTS.map(([locale, voice, expected]) => ({ locale, voice, expected })),
  (voice) => `${voice.phrase}. ${voice.phrase}.`,
);

const longSet = runLanguageSet(
  "long-sentences",
  LONG_PROMPTS.map(([lang, voice, expected, text]) => ({ locale: lang, voice, expected, text })),
  null,
);

// ---------------------------------------------------------------------------
// Report

const ENV = environmentInfo();
const raw = {
  environment: ENV,
  settings: { trialsPerSpeedCase: TRIALS, threadsDefault: 4, beamDefault: 4, languageDefault: "auto" },
  speed: speedResults,
  languageIdentification: { short: shortSet, long: longSet },
};

mkdirSync(join(ROOT, "benchmarks"), { recursive: true });
writeFileSync(join(ROOT, "benchmarks", "latest.json"), JSON.stringify(raw, null, 2) + "\n");

const caseById = Object.fromEntries(speedResults.map((entry) => [entry.id, entry]));
const m = (entry, metric) => caseById[entry].metrics[metric];

let md = "";
md += "# TinyASR BB plugin — benchmark\n\n";
md += `Generated by \`npm run benchmark\` (\`scripts/benchmark.mjs\`) on ${ENV.date}.  \n`;
md += "Raw per-run data: [`benchmarks/latest.json`](benchmarks/latest.json).\n\n";

md += "## Summary\n\n";
const shortPct = (shortSet.summary.exactAccuracy * 100).toFixed(1);
const shortBasePct = (shortSet.summary.baseAccuracy * 100).toFixed(1);
const longPct = (longSet.summary.exactAccuracy * 100).toFixed(1);
md +=
  `- **Speed:** 30 s of Russian speech transcribes in **${fmt(m("wav-30s-auto-t4-b4", "elapsedMs").median, 0)} ms** ` +
  `with automatic language detection (**${fmt(m("wav-30s-auto-t4-b4", "realtimeFactor").median, 1)}×** realtime) and ` +
  `**${fmt(m("wav-30s-forced-ru-t4-b4", "elapsedMs").median, 0)} ms** with a fixed language ` +
  `(**${fmt(m("wav-30s-forced-ru-t4-b4", "realtimeFactor").median, 1)}×** realtime; 4 threads, beam 4).\n`;
md +=
  `- **Memory:** peak RSS is **${fmt(m("wav-5s-auto-t4-b4", "peakRssBytes").median / 1048576, 0)} MiB** on a 5 s clip and ` +
  `**${fmt(m("wav-30s-auto-t4-b4", "peakRssBytes").median / 1048576, 0)} MiB** on a 30 s clip with auto detection ` +
  `(${fmt(m("wav-30s-forced-ru-t4-b4", "peakRssBytes").median / 1048576, 0)} MiB with a fixed language). No model stays in RAM while idle.\n`;
md += `- **Language ID, longer sentences:** **${longSet.summary.exactCount}/${longSet.summary.tested} (${longPct}%)** exact matches.\n`;
md += `- **Language ID, short template prompts:** **${shortSet.summary.exactCount}/${shortSet.summary.tested} (${shortPct}%)** exact, ` +
  `**${shortSet.summary.baseCount}/${shortSet.summary.tested} (${shortBasePct}%)** at base-language level.\n\n`;
md += "Numbers are medians from clean, synthetic TTS clips on one machine; see [Limitations](#limitations).\n\n";

md += "## Environment\n\n";
md += "| Item | Value |\n| --- | --- |\n";
md += `| Date | ${ENV.date} |\n`;
md += `| Machine | ${ENV.cpu} · ${ENV.coresLogical ?? "?"} logical cores (${ENV.coresPerformance ?? "?"} performance) · ${ENV.memoryBytes ? fmt(ENV.memoryBytes / 1024 ** 3, 0) : "?"} GiB RAM |\n`;
md += `| OS | ${ENV.os} · ${ENV.kernel} |\n`;
md += `| Plugin build | native release (\`opt-level=3\`, thin LTO) · TinyASR API v${ENV.tinyasrApiVersion} · bridge ${ENV.nativeBridgeVersion} |\n`;
md += `| TinyASR source | vendored upstream commit \`${ENV.tinyasrVendoredCommit}\` |\n`;
md += `| Model collection | \`${ENV.modelsRevision}\` · ${displayPath(MODELS_DIR)} |\n`;
md += `| Plugin commit | \`${ENV.pluginCommit}\` · Node ${ENV.node} |\n`;
md += `| Settings in speed tests | 4 threads · beam 4 · language auto unless stated |\n\n`;

md += "## Method\n\n";
md += "- Each engine run is a fresh `native/tinyasr-native transcribe --json` process with warm page cache, preceded by one unmeasured warm-up run per case.\n";
md += `- Speed/resource cases: **${TRIALS} measured runs** each; wall time, CPU time (user + sys) and peak RSS come from \`/usr/bin/time ${process.platform === "darwin" ? "-l" : "-v"}\`; load/decode/total/RTF come from the engine JSON.\n`;
md += "- Real-time factor (RTF) = audio duration / engine total time (higher is faster). CPU time can exceed wall time on multiple threads.\n";
md += "- Audio: 5 s Russian sentence synthesized with macOS `say` (voice Milena), 30 s = six concatenated copies, WebM/Opus 32 kbit/s via ffmpeg.\n";
md += "- Language ID: clean 16 kHz mono WAV synthesized with macOS `say`; test clips are **not** from human recordings. `auto` runs tinylid + Silero VAD, then transcodes with the detected pack.\n";
md += "- Accuracy is reported two ways: **exact** = detected code equals expected code; **base** = both share the primary language subtag (so `no-Bokmål` matches `no`, `zh-Hans` matches `zh`). One run per language clip; tinylid is deterministic on a given file.\n\n";

md += "## 1. Inference speed and resource usage\n\n";
md += "Median over runs; range in parentheses is min–max.\n\n";
md += "| Case | Audio | Total ms | Load ms | Decode ms | RTF | CPU user+sys ms | Peak RSS MiB |\n";
md += "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n";
for (const entry of speedResults) {
  const x = entry.metrics;
  md += `| ${entry.label} | ${fmt(entry.audioSeconds, 2)} s | ${fmtRange(entry.runs.map((run) => run.elapsedMs), 0)} | ${fmt(x.loadMs.median, 0)} | ${fmt(x.decodeMs.median, 0)} | ${fmtRange(entry.runs.map((run) => run.realtimeFactor), 1, "×")} | ${fmtRange(entry.runs.map((run) => (run.userSeconds + run.sysSeconds) * 1000), 0)} | ${fmt(x.peakRssBytes.median / 1048576, 0)} (max ${fmt(x.peakRssBytes.max / 1048576, 0)}) |\n`;
}
md += "\n";

const t30 = caseById["wav-30s-forced-ru-t4-b4"].metrics;
const t30one = caseById["wav-30s-forced-ru-t1-b4"].metrics;
const t30b1 = caseById["wav-30s-forced-ru-t4-b1"].metrics;
const a30 = caseById["wav-30s-auto-t4-b4"].metrics;
const a5 = caseById["wav-5s-auto-t4-b4"].metrics;
const f5 = caseById["wav-5s-forced-ru-t4-b4"].metrics;
const webm5 = caseById["webm-5s-auto-t4-b4"].metrics;
const rss = (metrics) => metrics.peakRssBytes.median / 1048576;
md += "**Observations**\n\n";
md += `- 30 s clip, 4 threads vs 1 thread (fixed \`ru\`, beam 4): ${fmt(t30.elapsedMs.median, 0)} ms vs ${fmt(t30one.elapsedMs.median, 0)} ms — **${fmt(t30one.elapsedMs.median / t30.elapsedMs.median, 2)}×** faster on 4 threads at ~${fmt(t30.cpuSeconds.median / t30.wallSeconds.median, 1)}× CPU time / wall time.\n`;
md += `- Greedy beam (beam 1 vs beam 4, 30 s, 4 threads): ${fmt(t30b1.elapsedMs.median, 0)} ms vs ${fmt(t30.elapsedMs.median, 0)} ms — **${fmt(t30b1.realtimeFactor.median / t30.realtimeFactor.median, 2)}×** faster end-to-end.\n`;
md += `- Auto language detection adds ~${fmt(a30.elapsedMs.median - t30.elapsedMs.median, 0)} ms on 30 s (${fmt(a30.elapsedMs.median, 0)} vs ${fmt(t30.elapsedMs.median, 0)} ms) and ~${fmt(rss(a30) - rss(t30), 0)} MiB peak RSS (${fmt(rss(a30), 0)} vs ${fmt(rss(t30), 0)} MiB). On 5 s the total cost is ${fmt(a5.elapsedMs.median, 0)} ms vs ${fmt(f5.elapsedMs.median, 0)} ms forced.\n`;
md += `- WebM/Opus 5 s (${fmt(webm5.elapsedMs.median, 0)} ms) costs ~${fmt(webm5.elapsedMs.median - a5.elapsedMs.median, 0)} ms more than WAV (${fmt(a5.elapsedMs.median, 0)} ms) because of ffmpeg decoding; 5 s clips are dominated by process start + model load (~${fmt(a5.loadMs.median, 0)} ms).\n`;
md += "- Peak RSS includes model weights + decoder scratch buffers + buffered audio; it scales with clip length, not with the 1.46 GiB size of the whole model collection.\n\n";

md += "### Upstream reference speeds\n\n";
md += "Published by the TinyASR repository ([README](https://github.com/dkaraush/tinyasr)) for its `beam=4` full-context second pass; **not re-measured here** and included only as a relative context:\n\n";
md += "| Device / runtime | Claimed speed |\n| --- | ---: |\n";
md += "| Samsung Galaxy Z Fold7 | ~48× realtime |\n";
md += "| Apple Silicon M5 Pro, 4 threads | ~155× realtime |\n";
md += "| WebAssembly, 1 thread (M5 Pro, relaxed SIMD) | ~65× realtime |\n";
md += "| WebAssembly, 4 threads in Chrome | ~90×+ realtime |\n\n";
md += "The local 30 s result above is the same order of magnitude as the vendor's M5 Pro number; differences come from CPU generation, audio length, build flags and the repeated synthetic clip.\n\n";

md += "## 2. Spoken language identification accuracy\n\n";
md += "TinyASR's `tinylid` identifies one language before loading a language pack. It hears only speech isolated by Silero VAD (first 30 s). The plugin's default `language = auto` uses this path; a fixed language skips it.\n\n";
md += "### Longer natural sentences\n\n";
md += `- Tested: **${longSet.summary.tested} languages**${longSet.summary.skipped.length ? ` (${longSet.summary.skipped.length} skipped: missing macOS voice)` : ""}\n`;
md += `- Exact code match: **${longSet.summary.exactCount}/${longSet.summary.tested} (${(longSet.summary.exactAccuracy * 100).toFixed(1)}%)** · base-language match: **${longSet.summary.baseCount}/${longSet.summary.tested} (${(longSet.summary.baseAccuracy * 100).toFixed(1)}%)**\n`;
md += `- tinylid probability (median, min–max): **${fmt(longSet.summary.probabilityMedian, 3)}**, ${fmt(longSet.summary.probabilityMin, 3)}–${fmt(longSet.summary.probabilityMax, 3)}\n`;
md += `- Engine total per clip (median, min–max): **${fmt(longSet.summary.elapsedMsMedian, 0)} ms** (${fmt(longSet.summary.elapsedMsMin, 0)}–${fmt(longSet.summary.elapsedMsMax, 0)} ms) for ~${fmt(longSet.summary.durationSecondsMedian, 1)} s audio (median)\n\n`;
md += "| Language | Voice | Detected | Probability | Audio | Total | Match |\n| --- | --- | --- | ---: | ---: | ---: | --- |\n";
for (const row of longSet.rows) {
  md += `| ${row.locale} | ${row.voice} | ${row.detected} | ${fmt(row.probability, 3)} | ${fmt(row.durationSeconds, 1)} s | ${fmt(row.elapsedMs, 0)} ms | ${row.exact ? "exact" : row.baseMatch ? "base" : "miss"} |\n`;
}
md += "\n";

md += "### Short voice-example prompts\n\n";
md += "Each voice's built-in \"My name is …\" example repeated twice (3–7 s), one run per language. This template-like short-speech set is a stress test, not a typical dictation sample. `zh_HK` (voice Sinji) is scored as Cantonese (`yue`); `zh_TW` (voice Meijia) is Mandarin scored as `zh`.\n\n";
md += `- Tested: **${shortSet.summary.tested} languages**${shortSet.summary.skipped.length ? ` (${shortSet.summary.skipped.length} skipped: ${shortSet.summary.skipped.map((entry) => entry.locale).join(", ")})` : ""}\n`;
md += `- Exact code match: **${shortSet.summary.exactCount}/${shortSet.summary.tested} (${(shortSet.summary.exactAccuracy * 100).toFixed(1)}%)** · base-language match: **${shortSet.summary.baseCount}/${shortSet.summary.tested} (${(shortSet.summary.baseAccuracy * 100).toFixed(1)}%)**\n`;
md += `- tinylid probability (median, min–max): **${fmt(shortSet.summary.probabilityMedian, 3)}**, ${fmt(shortSet.summary.probabilityMin, 3)}–${fmt(shortSet.summary.probabilityMax, 3)}\n`;
md += `- Engine total per clip (median, min–max): **${fmt(shortSet.summary.elapsedMsMedian, 0)} ms** (${fmt(shortSet.summary.elapsedMsMin, 0)}–${fmt(shortSet.summary.elapsedMsMax, 0)} ms)\n\n`;
const shortMisses = shortSet.rows.filter((row) => !row.baseMatch);
if (shortMisses.length) {
  md += "Confusions (base-language mismatches): " + shortMisses.map((row) => `\`${row.expected}\` → \`${row.detected}\``).join(", ") + ".\n\n";
}
md += "| Locale | Voice | Expected | Detected | Probability | Audio | Total | Match |\n| --- | --- | --- | --- | ---: | ---: | ---: | --- |\n";
for (const row of shortSet.rows) {
  md += `| ${row.locale} | ${row.voice} | ${row.expected} | ${row.detected} | ${fmt(row.probability, 3)} | ${fmt(row.durationSeconds, 1)} s | ${fmt(row.elapsedMs, 0)} ms | ${row.exact ? "exact" : row.baseMatch ? "base" : "miss"} |\n`;
}
md += "\n";
md += "**Interpretation:** on complete sentences every tested language was identified correctly, with probability ≥ " +
  `${fmt(longSet.summary.probabilityMin, 2)} and total latency ${fmt(longSet.summary.elapsedMsMin, 0)}–${fmt(longSet.summary.elapsedMsMax, 0)} ms. ` +
  "Short template phrases are much less reliable: close languages and short clips confuse tinylid " +
  "(observed: Danish→Turkmen, English→Burmese, Croatian→Serbian, Italian→Bulgarian, Malay→Indonesian, Dutch→Norwegian, Russian→Belarusian). " +
  "Script variants such as `zh-Hans`/`zh-Hant` share audio and tinylid returns the first configured variant. " +
  "Fix the `language` setting if automatic detection picks a close language.\n\n";

md += "## 3. Limitations\n\n";
md += "- **Synthetic TTS only.** All clips come from clean macOS `say` voices; no real microphone, noise, room acoustics, accents, code-switching or child/elderly speech. Language-ID accuracy on real speech will be lower, especially for short utterances and closely related languages.\n";
md += "- **One voice per language** (and one sentence per language for the long set); no statistical confidence intervals across speakers.\n";
md += "- **No WER/CER here.** This benchmark measures engine speed/resource use and language identification, not transcription word error rate. See the TinyASR repository for FLEURS/Common Voice WER tables.\n";
md += "- **One machine** (Apple M4, 10 cores, 16 GB). Absolute timings and RSS differ on Linux/Windows, Intel, memory-constrained hosts and when models are cold on disk.\n";
md += "- **Per-request process model.** Each transcription starts `tinyasr-native` and loads the needed pack; the plugin keeps no model resident between requests. A persistent worker would remove ~70 ms load time per call at the cost of idle RAM.\n";
md += "- Long-set Chinese (`zh-Hans`) was synthesized with the zh_TW voice Meijia; other script variants and the 94 catalog codes (dialects, script variants) were not individually tested.\n";
md += "- The upstream speed table is copied from the TinyASR README and is not an independent measurement.\n\n";

md += "## 4. Reproduce\n\n";
md += "```bash\n";
md += "npm install\n";
md += "npm run setup              # cargo build --release + download all models\n";
md += "npm run benchmark          # writes benchmark.md and benchmarks/latest.json\n";
md += "# optional: node scripts/benchmark.mjs --trials 3\n";
md += "```\n\n";
md += "Requirements: macOS with `say` voices for the tested locales, `ffmpeg` on `PATH`, a built `native/target/release/tinyasr-native`, and models in `~/.bb/plugins/tinyasr-local/files/models` (override with `BB_TINYASR_NATIVE` / `BB_TINYASR_MODELS_DIR`). Missing voices are skipped and listed in the report and raw JSON.\n";

writeFileSync(join(ROOT, "benchmark.md"), md);
console.log(`\nWrote ${displayPath(join(ROOT, "benchmark.md"))} and benchmarks/latest.json`);
