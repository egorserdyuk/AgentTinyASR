# bb-plugin-tinyasr-local

Local, offline speech-to-text for [bb](https://getbb.app) using
[TinyASR](https://github.com/dkaraush/tinyasr) from TelegramMessenger.

The plugin registers a BB voice AI service (`tinyasr`) that transcribes the
composer microphone recording with a native Rust binary on the machine where BB
runs. It ships the TinyASR Rust source vendored in-tree, downloads all 38
language packs (94 language, script and dialect codes) from Hugging Face, and
runs language identification (`tinylid`), VAD, and paragraph formatting locally.

## Features

- Composer microphone integration through BB's voice AI service (`bb settings
  ai-services`), with no audio leaving the BB machine.
- Native Rust inference: `native/tinyasr-native` links TinyASR directly and
  uses its SIMD kernels and multi-threaded full-context decoding.
- All available TinyASR language packs (38 packs, 94 language/script codes) plus
  `silero_vad.onnx`, `tinylid.bin`, and `tinypar.tpar`, downloaded from a
  pinned Apache-2.0 revision and verified by SHA-256.
- Automatic spoken language detection (`language = auto`) or a fixed language
  code in settings.
- BB sidebar page with readiness, download progress, voice-service switch, and
  the language catalog; CLI commands for agents and scripts.

## Requirements

- bb ≥ 0.52 with plugin SDK ≥ 0.6.343 (V1 SDK).
- Rust toolchain (`cargo`, tested with 1.101) to build the native binary.
- `ffmpeg` on `PATH` on the BB server for compressed audio (WebM/Opus from the
  composer microphone, M4A, OGG, MP3). WAV files decode without ffmpeg.
- Network access to `huggingface.co` once, to download the model collection
  (~1.3 GiB compressed).

## Install

```bash
npm install
npm run setup          # cargo build --release + download all models
bb plugin install . --yes
bb plugin build
bb settings ai-services set voice tinyasr --plugin tinyasr-local
```

`npm run setup` runs `scripts/setup.sh`, which builds
`native/target/release/tinyasr-native` and downloads models into BB's plugin
data directory (`~/.bb/plugins/tinyasr-local/files/models` on macOS/Linux; override
with `BB_TINYASR_MODELS_DIR`). If you prefer the plugin's own commands:

```bash
bb tinyasr setup                 # build if needed + download all models
bb tinyasr status
bb tinyasr languages --all
bb voice transcribe sample.webm  # uses the selected voice service
```

After installation, open **TinyASR Local** in the sidebar to see status, press
**Use TinyASR for voice input**, and use the microphone in any composer.
For an agent-oriented guide, see [`skills/tinyasr/SKILL.md`](skills/tinyasr/SKILL.md).

## CLI

| Command | Purpose |
| --- | --- |
| `bb tinyasr status [--json]` | Readiness, binary path, installed models, current settings. |
| `bb tinyasr languages [--all] [--json]` | Installed or all language packs / codes. |
| `bb tinyasr models fetch [--force] [--json]` | Download/verify all models from the pinned Hugging Face revision. |
| `bb tinyasr transcribe <file> [--language auto\|CODE] [--hint TEXT] [--json]` | Transcribe an audio file locally. |
| `bb tinyasr setup [--json]` | Build the native binary if missing and download all models. |

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| `language` | `auto` | `auto` uses tinylid; or choose one of the 94 language/script codes. |
| `threads` | `4` | TinyASR worker threads (1–32). |
| `beam` | `4` | Full-context beam width (1–8; 1 = greedy/fastest). |

Edit in **Settings → Installed plugins → TinyASR Local** or with
`bb plugin config tinyasr-local set <key> <value>`.

## How it works

```
BB composer mic ──audio File──▶ server.ts (AI service `tinyasr`)
                                   │ writes temp file
                                   ▼
                     native/tinyasr-native (Rust, release)
                       ├─ ffmpeg / hound → 16 kHz mono f32
                       ├─ tinylid.detect (auto language)
                       ├─ TinyASR Models::load_file + set_threads
                       └─ Transcription (full-context, beam, tinypar)
                                   │ JSON: text, language, timings, words
                                   ▼
                              transcript → BB composer
```

- `server.ts` — settings, voice AI service, RPC (`status`, `languages`,
  `models_fetch`, `setup`), CLI command, model manager.
- `app.tsx` — sidebar page (status, download, voice-service switch, language
  catalog).
- `native/` — Rust crate `tinyasr-native` with vendored `native/vendor/tinyasr`
  (upstream commit `c2e03f2`, Apache-2.0).
- `lib/model-fetch.mjs` — pinned Hugging Face downloader (38 `.tzf` packs +
  core files), SHA-256/size verified, gzip-decompressed atomically, cataloged
  in `models-catalog.json`.
- `languages.ts` — generated catalog of packs and language labels from the
  actual downloaded model headers.
- `scripts/setup.sh`, `scripts/fetch-models.mjs` — standalone setup helpers.

The native binary resolves `native/target/release/tinyasr-native` relative to
the plugin root (or `BB_TINYASR_NATIVE`). On first use after a manual build it
is invoked per transcription; model loading is fast (a few hundred ms) and
inference is typically many times faster than real time on Apple Silicon.

## Benchmarks

[`benchmark.md`](benchmark.md) is a generated benchmark report (Markdown),
with raw per-run data in [`benchmarks/latest.json`](benchmarks/latest.json) and
a reproducible harness in [`scripts/benchmark.mjs`](scripts/benchmark.mjs)
(`npm run benchmark` on macOS with `say`, `ffmpeg`, the built binary, and
models). It measures:

- inference speed, load/decode split, realtime factor, CPU time, and peak RSS
  for 5 s / 30 s WAV and 5 s WebM, across thread and beam settings, plus
  upstream TinyASR reference speeds from its repository;
- spoken language identification accuracy on synthetic macOS `say` clips:
  17 longer sentences and 33 short voice-example prompts, with exact/base
  accuracy, confusions, confidence, and latency.

Latest Apple M4 run: 30 s Russian audio in ~0.33 s fixed-language / ~0.43 s
with auto language (94× / 71× realtime), ~180–240 MiB peak RSS; 17/17 longer
sentences identified exactly, 24/33 short prompts exact (26/33 base). See
[`benchmark.md`](benchmark.md) for method, tables, and limitations.

## Licensing

This plugin is licensed under the **Apache License 2.0** — the same license
as TinyASR. The root [`LICENSE`](LICENSE) is byte-identical to TinyASR's
upstream GitHub `LICENSE`; see also [`NOTICE`](NOTICE),
[`licenses/`](licenses/README.md), and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the full license audit.

- TinyASR source (commit `c2e03f2`, unmodified) is vendored under
  `native/vendor/tinyasr` with its own `LICENSE`.
- TinyASR models, tinylid, tinypar, and Silero VAD are downloaded from the
  pinned Apache-2.0 Hugging Face revision (`0b8ad96c…`); the downloader writes
  `TinyASR-LICENSE.txt` and `ATTRIBUTION.md` next to them.
- Silero VAD is MIT (`licenses/Silero-VAD-LICENSE`); training-data attribution
  (YODAS v3, CC BY 3.0; kotib.ai) and all Rust/npm dependency licenses are
  listed in `THIRD_PARTY_NOTICES.md`.
- No GPL/LGPL/AGPL code is vendored, linked, or bundled. TinyASR's initial
  release was GPL-3.0, but it was relicensed to Apache-2.0 on 2026-12-29; both
  revisions pinned here are after that change, the model downloader refuses
  revisions whose Hugging Face metadata is not `apache-2.0`, and full evidence
  is in [`licenses/TINYASR-LICENSE-AUDIT.md`](licenses/TINYASR-LICENSE-AUDIT.md).
- Models are not committed to Git. `ffmpeg` is optional, external, and not
  redistributed.

## Limitations

- Compressed recordings need `ffmpeg` on the BB server (WebM/Opus is what the
  BB composer microphone normally records).
- Each transcription spawns the native binary and loads the selected model;
  voice input relies on BB's voice timeout (70 s).
- The plugin downloads models at setup; a fresh clone has no model files and
  reports "Setup needed" until `npm run setup` or `bb tinyasr models fetch`.
- `threads` above the number of performance cores can be slower; 4 is a good
  Apple Silicon default.
- No live streaming preview; transcription runs on the finished recording
  (TinyASR's full-context pass).
