# Third-party notices and license audit

Audit date: 2026-12-30.

This repository and the plugin it builds are licensed under the **Apache
License 2.0** (see [LICENSE](LICENSE)) — the same license TinyASR uses. The
root `LICENSE` is byte-identical to the upstream TinyASR `LICENSE` on GitHub
(SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`).
No GPL/LGPL/AGPL code is vendored, linked, or bundled.

## TinyASR

- Project: <https://github.com/dkaraush/tinyasr>
- Models: <https://huggingface.co/TelegramMessenger/TinyASR>
- Copyright: TinyASR contributors / TelegramMessenger
- License: Apache License, Version 2.0
- Vendored source commit: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- Model revision: `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`
  (Hugging Face model card `license: apache-2.0`)

The unmodified upstream source is vendored under
[`native/vendor/tinyasr`](native/vendor/tinyasr) with its own `LICENSE`,
`README.md`, headers, and source files (all 25 files at commit `c2e03f2` match
upstream byte-for-byte). The plugin links it as the `tinyasr` Rust crate and
drives it through `native/src/main.rs`, the plugin's own Apache-2.0 bridge code.
The Hugging Face `LICENSE` file is the same Apache License 2.0 text (its only
difference from the GitHub file is a missing final newline).

**License history:** TinyASR's initial release (2026-12-17, Hugging Face
revision `444b8ff30da9…`) was GPL-3.0. It was relicensed to Apache-2.0 on
2026-12-29 (GitHub commit `ded454fb883c` at 12:33 UTC; Hugging Face commit
`044d057f3a5b` "Update LICENSE" at 12:40 UTC). Both revisions pinned here are
after that change; older revisions remain GPL-3.0 and are not used. The model
downloader refuses any revision whose Hugging Face metadata does not declare
`apache-2.0`. See
[`licenses/TINYASR-LICENSE-AUDIT.md`](licenses/TINYASR-LICENSE-AUDIT.md) for
the full evidence table.

`scripts/fetch-models.mjs` / the plugin's model downloader fetch the model
collection directly from that Hugging Face revision and write the upstream
license and attribution into the models directory on every run:

- `TinyASR-LICENSE.txt` — copy of the upstream Apache-2.0 `LICENSE` from the
  pinned Hugging Face revision,
- `ATTRIBUTION.md` — model revision, license, YODAS v3 and Silero VAD
  attribution.

The downloaded collection contains:

- 38 quantized INT4 Zipformer language packs (`*.tzf`) covering 94 language,
  script and dialect codes,
- `tinylid.bin` (spoken language identification, part of TinyASR),
- `tinypar.tpar` (paragraph formatting, part of TinyASR),
- `silero_vad.onnx` (Silero VAD v5/v6, distributed by TinyASR).

The model files themselves are not committed to this repository; they are
downloaded at setup time into BB's plugin data directory.

### Training data attribution

From the TinyASR README:

> Models were trained primarily on YODAS v3 (ESPnet, CC BY 3.0), a corpus of
> Creative Commons-licensed YouTube audio; see the dataset card for per-source
> attribution. Voice activity detection uses Silero VAD
> (<https://github.com/snakers4/silero-vad>, MIT).

- YODAS v3: <https://huggingface.co/datasets/espnet/yodas3> (ESPnet, CC BY 3.0)
- Uzbek model: trained in collaboration with <https://kotib.ai/>

## Silero VAD

- Project: <https://github.com/snakers4/silero-vad>
- Copyright: Silero Team
- License: MIT — full text in
  [`licenses/Silero-VAD-LICENSE`](licenses/Silero-VAD-LICENSE)
- Usage: voice activity detection (`silero_vad.onnx`, redistributed by TinyASR)

## Rust dependencies

Built from source via Cargo; exact resolved versions are recorded in
[`native/Cargo.lock`](native/Cargo.lock). All licenses are permissive and
Apache-2.0-compatible.

| Crate | Version | License |
| --- | --- | --- |
| `tinyasr` (vendored) | 0.1.0 | Apache-2.0 |
| `tinyasr-native` (this plugin) | 0.1.0 | Apache-2.0 |
| `serde`, `serde_core`, `serde_derive` | 1.0.230 | MIT OR Apache-2.0 |
| `serde_json` | 1.0.157 | MIT OR Apache-2.0 |
| `proc-macro2` | 1.0.113 | MIT OR Apache-2.0 |
| `quote` | 1.0.47 | MIT OR Apache-2.0 |
| `syn` | 3.0.12 | MIT OR Apache-2.0 |
| `unicode-ident` | 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 |
| `hound` | 3.5.1 | Apache-2.0 |
| `memchr` | 2.8.4 | Unlicense OR MIT |
| `itoa` | 1.0.19 | MIT OR Apache-2.0 |
| `zmij` | 1.0.23 | MIT |

## npm dependencies

Exact resolved versions are recorded in `package-lock.json`.

| Package | Version | License | Shipped in plugin bundle? |
| --- | --- | --- | --- |
| `zod` | 4.6.7 | MIT | Yes (bundled into `dist/server.js`) |
| `@get-bb/plugin-sdk` | 0.6.343 | MIT | No — external, provided by BB at runtime |
| `typescript` | 5.9.3 | Apache-2.0 | No — build/dev only |
| `@types/node`, `@types/react`, `@types/react-dom`, `@types/better-sqlite3` | — | MIT | No — type definitions only |
| `better-sqlite3` | 13.2.0 | MIT | No — dev/type resolution only |
| `hono` | 4.13.28 | MIT | No — dev/type resolution only |

`node_modules/` is git-ignored and not committed.

## Optional external tool

`ffmpeg` is not redistributed, bundled, or linked. When the user already has
`ffmpeg` installed on the BB host, the plugin invokes it as a separate process
to decode compressed recordings (WebM/Opus, M4A, OGG, MP3, …). WAV files decode
without it. The applicable ffmpeg license is the one of the user's own build.

## Files removed from the scaffold

The copied `bb plugin new` sample files (`components/ui/icon.tsx`,
`components.json`) were removed; the small icon wrapper is imported directly
from `@get-bb/plugin-sdk/app`, so no third-party template code remains.
