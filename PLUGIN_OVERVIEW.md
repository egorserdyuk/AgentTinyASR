# TinyASR — local speech input for BB

TinyASR turns BB's composer microphone into offline speech-to-text running on
the machine where BB is installed. It uses [TinyASR](https://github.com/dkaraush/tinyasr)
by TelegramMessenger — 38 quantized INT4 Zipformer language packs covering 94
language, script and dialect codes in a few dozen MiB each.

- **Local by design.** The plugin registers a BB voice AI service and runs a
  native Rust binary linked against the vendored TinyASR library. Audio is
  decoded, language-identified, and transcribed on your BB machine; nothing is
  uploaded to a cloud service.
- **The whole language collection.** One command downloads all 38 language
  packs plus Silero VAD, tinylid (spoken language ID), and tinypar (paragraph
  formatting), pinned to an Apache-2.0 Hugging Face revision and verified by
  SHA-256. Choose a language in settings or let `auto` detect it.
- **Fast where it matters.** TinyASR uses its Rust SIMD kernels and multi-threaded
  full-context decoding; the plugin exposes thread and beam-width controls.
- **Built into BB.** Press the composer microphone once TinyASR is selected as
  the voice service. The TinyASR sidebar page shows readiness, model download
  progress, and the language catalog; `bb tinyasr` exposes status, language
  lists, download, and file transcription to agents and scripts.

Limits: compressed recordings (including the composer's WebM/Opus audio)
require `ffmpeg` on the BB server; the first transcription after a rebuild
pays the native binary and model load cost. TinyASR and its models are
Apache-2.0; see README and NOTICE for attribution.
