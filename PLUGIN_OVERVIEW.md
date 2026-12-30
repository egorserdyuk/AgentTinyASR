Turn BB's composer microphone into private, offline dictation that runs on your own machine. TinyASR Local registers a local voice service for BB and transcribes recordings with [TinyASR](https://github.com/dkaraush/tinyasr) from TelegramMessenger in a native Rust binary, so audio never goes to a cloud service.

## What you get

- **Composer microphone integration.** Select TinyASR Local as BB's voice service and use the microphone in any thread composer.
- **The whole language collection.** All 38 TinyASR language packs (94 language, script and dialect codes) plus Silero VAD, tinylid spoken-language detection, and tinypar paragraph formatting, downloaded from a pinned Apache-2.0 revision and verified by SHA-256.
- **TinyASR Local sidebar page.** Shows readiness, model download progress, the voice-service switch, and the language catalog.
- **Agent and script access.** `bb tinyasr status`, `languages`, `models fetch`, `transcribe`, and `setup`, with language, thread-count, and beam-width settings.

## How it works

The plugin runs a release Rust binary built from the vendored TinyASR library on the machine where BB is installed. It decodes WAV directly and compressed audio through `ffmpeg`, detects the spoken language with tinylid, and runs TinyASR's multi-threaded full-context decoder with automatic paragraph formatting. Models are loaded per transcription; no model stays in memory while the plugin is idle.

## Requirements and costs

- **Rust toolchain (`cargo`)** on the BB machine for the native build. Run `bb tinyasr setup` (or `npm run setup` in the plugin directory) once to build the binary and download models.
- **One-time ~1.5 GiB model download** from [Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR) at setup time. Models are not bundled in the plugin. Network access to `huggingface.co` is required for that download.
- **`ffmpeg` on `PATH` on the BB server** for compressed recordings, including the WebM/Opus audio the composer microphone normally records. WAV files transcribe without `ffmpeg`.
- **No account, API key, or cloud transcription.** Audio stays on the BB machine.

## License

The plugin, TinyASR source, and TinyASR models are Apache-2.0; Silero VAD is MIT. See [the repository](https://github.com/egorserdyuk/AgentTinyASR) for source, notices, and the license audit.
