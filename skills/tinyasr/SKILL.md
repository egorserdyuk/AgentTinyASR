---
name: tinyasr
description: Local speech recognition with TinyASR via the `bb tinyasr` CLI. Use when the user asks to transcribe an audio file on this machine, manage TinyASR language packs, check whether local voice input is ready, or switch BB's voice-input service to TinyASR.
---

# TinyASR

The TinyASR plugin registers a local voice-input service (`tinyasr`) and the
`bb tinyasr` CLI. Speech recognition runs in a native Rust binary built from
the vendored TinyASR library on the machine where BB runs; audio is never sent
to a cloud service. TinyASR (code and models) is Apache-2.0.

## Commands

| Command | Effect |
| --- | --- |
| `bb tinyasr status [--json]` | Readiness, binary path, installed packs/languages, settings. |
| `bb tinyasr languages [--all] [--json]` | List installed (or all available, with `--all`) language packs and language codes. |
| `bb tinyasr models fetch [--force] [--json]` | Download and verify all 38 language packs plus Silero VAD, tinylid, tinypar from Hugging Face. Existing verified files are skipped. |
| `bb tinyasr transcribe <file> [--language auto\|CODE] [--hint TEXT] [--json]` | Transcribe a local audio file with TinyASR. |
| `bb tinyasr setup [--json]` | Build the Rust binary if missing, then download all models. |

In agent threads, use `--json` for parsing. `transcribe` exits non-zero on
missing files, no speech, or a language the installed models lack.

## Voice input in the composer

1. Ensure TinyASR is ready (`bb tinyasr status`).
2. Select it for voice input:
   `bb settings ai-services set voice tinyasr --plugin tinyasr-local`.
3. The composer microphone now records and transcribes locally. The TinyASR
   sidebar page has the same switch plus model download progress.

The default language setting is `auto` (tinylid language identification). Set
a specific code with `bb plugin config tinyasr-local set language ru` (or in
Settings → Installed plugins → TinyASR Local) to skip detection or force a script
variant such as `uz-Cyrl`. Other settings: `threads` (1–32, default 4) and
`beam` (1–8, default 4; 1 is fastest).

## Limits and requirements

- Recognition needs a local build (`cargo build --release --manifest-path native/Cargo.toml`)
  and downloaded models. Run `npm run setup` in the plugin directory once, or
  `bb tinyasr setup`.
- Compressed recordings (WebM/Opus from the composer microphone, M4A, OGG, MP3)
  need `ffmpeg` on `PATH` on the BB server. WAV files (16 kHz or resampled)
  decode without `ffmpeg`.
- Model files live in `<plugin data dir>/files/models`; override for testing
  with `BB_TINYASR_MODELS_DIR`.
- Recording size is capped at 30 MB; a single utterance gets the 70-second
  server timeout BB applies to voice services.
- Use `status` before claiming voice input works after an update; `bb plugin
  logs tinyasr-local` shows load/runtime errors.
