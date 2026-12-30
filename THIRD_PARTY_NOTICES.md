# Third-party notices

This repository and the plugin it builds are licensed under the Apache License 2.0
(see [LICENSE](LICENSE)). They include or download the following third-party works.

## TinyASR

- Project: <https://github.com/dkaraush/tinyasr>
- Models: <https://huggingface.co/TelegramMessenger/TinyASR>
- Copyright: TinyASR contributors / TelegramMessenger
- License: Apache License, Version 2.0
- Upstream source commit vendored in [`native/vendor/tinyasr`](native/vendor/tinyasr):
  `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- Model revision downloaded by the plugin:
  `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`

The vendored source is unmodified; its `LICENSE`, `README.md`, headers, and source
files are kept alongside the plugin. The plugin links against this source as the
`tinyasr` Rust crate and invokes it through `native/src/main.rs` (the plugin's own
bridge code, also Apache-2.0).

The downloaded model collection includes:

- 38 quantized INT4 Zipformer language packs (`models/*.tzf`) covering 94
  language, script and dialect codes,
- `tinylid.bin` (spoken language identification, part of TinyASR),
- `tinypar.tpar` (paragraph formatting, part of TinyASR),
- `silero_vad.onnx` (Silero VAD v5/v6, distributed by TinyASR).

### Training data attribution

> Models were trained primarily on YODAS v3 (ESPnet, CC BY 3.0), a corpus of
> Creative Commons-licensed YouTube audio; see the dataset card for per-source
> attribution. Voice activity detection uses Silero VAD
> (<https://github.com/snakers4/silero-vad>, MIT).

The Uzbek model was trained in collaboration with <https://kotib.ai/>.

## Silero VAD

- Project: <https://github.com/snakers4/silero-vad>
- License: MIT
- Usage: voice activity detection inside TinyASR (`silero_vad.onnx`).

## Rust dependencies

Built from source via Cargo; exact versions are recorded in `native/Cargo.lock`.

| Crate | License |
| --- | --- |
| `serde_json` / `serde` | MIT OR Apache-2.0 |
| `hound` | Apache-2.0 OR MIT |
| `zmij` | MIT |
| `memchr` | Unlicense OR MIT |
| `itoa` | MIT OR Apache-2.0 |

## Optional external tool

`ffmpeg` is not redistributed. When installed on the host, the native bridge invokes
it to decode compressed recordings (WebM/Opus, M4A, OGG, MP3, …). WAV files decode
without it.
