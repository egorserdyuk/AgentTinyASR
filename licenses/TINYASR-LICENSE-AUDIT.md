# TinyASR license audit

Audit date: 2026-12-30. Sources were checked directly (Hugging Face API/raw
files and GitHub API/raw files), not through search snippets or blog posts.

## Conclusion

- **Pinned TinyASR source commit `c2e03f2` is Apache-2.0.**
- **Pinned Hugging Face model revision `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`
  is Apache-2.0** (metadata, LICENSE file, and README all agree).
- **The plugin, vendored source, and downloaded models therefore use the same
  Apache-2.0 license.** No GPL-3.0 code or model files are vendored or shipped.
- Older TinyASR snapshots **were** GPL-3.0 and must not be used; the downloader
  now refuses any revision whose Hugging Face metadata does not say
  `apache-2.0`.

## License history (why old articles say GPL-3.0)

| Date (UTC) | Source event | License after event |
| --- | --- | --- |
| 2026-12-17 14:54 | Hugging Face initial release (`444b8ff30da9…`) / GitHub initial release | **GPL-3.0** |
| 2026-12-28 22:47 | Hugging Face `LICENSE-EXCEPTION.md` added (`f17c83f53337`) | GPL-3.0 + app-store exception |
| 2026-12-29 12:33 | GitHub commit `ded454fb883c` "License update from GPL-v3 to Apache 2.0" | Apache-2.0 |
| 2026-12-29 12:39–12:40 | Hugging Face `06594b0e7239` deletes `LICENSE-EXCEPTION.md`; `044d057f3a5b` "Update LICENSE" | Apache-2.0 |
| 2026-12-29 14:22 | Hugging Face `0b8ad96c026b…` ("Update README.md"); GitHub `c2e03f26…` | Apache-2.0 — **our pinned revisions** |

I verified the old revision `444b8ff30da9237f4b0e9532bf483d158dde40cb` via the
Hugging Face API: its `cardData.license` is `gpl-3.0`. Old clones, old HF
revisions, some search-index snippets, and third-party articles written before
2026-12-29 12:40 UTC still describe GPL-3.0; those are not the revision this
repository pins.

## Evidence for the pinned revisions

| Check | Result |
| --- | --- |
| HF API `models/TelegramMessenger/TinyASR` | `sha: 0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`, `cardData.license: apache-2.0`, tag `license:apache-2.0` |
| HF API revision `0b8ad96c…` | `cardData.license: apache-2.0` |
| HF raw `LICENSE` at `0b8ad96c…` and `main` | Apache License, Version 2.0 (11,357 bytes, SHA-256 `58d1e17f…`; identical except for final newline to GitHub's copy) |
| HF raw `README.md` at `0b8ad96c…` | front matter `license: apache-2.0`; License section: "tinyasr, including the quantized models in `models/` and float32 checkpoints in `checkpoints/`, is licensed under the Apache License 2.0" |
| HF commit list | `Update LICENSE` (`044d057f3a5b`, 2026-12-29 12:40 UTC), `Delete LICENSE-EXCEPTION.md` (`06594b0e7239`), then README updates ending at `0b8ad96c` |
| GitHub commit list for `LICENSE` | `ded454fb883c` "License update from GPL-v3 to Apache 2.0" (2026-12-29 12:33 UTC) |
| GitHub `LICENSE` at `c2e03f2` | Apache License 2.0, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| Root `LICENSE` of this repo | byte-identical to GitHub TinyASR `LICENSE` (`cfc7749b…`) |
| `native/vendor/tinyasr` | all 25 upstream files match `c2e03f2` byte-for-byte; own `LICENSE` included |
| Downloaded model directory (local) | created 2026-12-30 from `0b8ad96c…`; contains `TinyASR-LICENSE.txt` (Apache 2.0, with trailing newline: SHA-256 `cfc7749b…`) and `ATTRIBUTION.md` |

## Enforcement in code

`lib/model-fetch.mjs` (`scripts/fetch-models.mjs`, `npm run fetch-models`, and
the plugin's **Download all models** button all use it):

1. `assertModelLicense()` queries the pinned Hugging Face revision and throws
   before downloading anything unless `cardData.license === "apache-2.0"`.
2. Every downloaded `.gz` blob is checked against its Hugging Face size and
   SHA-256 before decompression and atomic rename.
3. `writeModelNotices()` fetches the upstream `LICENSE` from the pinned
   revision, verifies it contains "Apache License" / "Version 2.0", and writes
   `TinyASR-LICENSE.txt` plus `ATTRIBUTION.md` next to the model files on every
   fetch (including no-op runs).

## What is not Apache-2.0 (and is compatible)

- **Silero VAD** (`silero_vad.onnx` inside TinyASR): MIT, Copyright (c)
  2020-present Silero Team — full text in
  [`licenses/Silero-VAD-LICENSE`](Silero-VAD-LICENSE).
- **Training data attribution**: YODAS v3 (ESPnet, CC BY 3.0) and kotib.ai for
  the Uzbek model — attribution in [`NOTICE`](../NOTICE) and
  [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
- **Dependencies**: Rust crates and npm packages are MIT / Apache-2.0 /
  Unlicense per [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
- **ffmpeg** is optional, not redistributed or linked, and invoked only if the
  user already installed it.

No GPL, LGPL, or AGPL code, model weights, or binaries are vendored, linked, or
bundled by this repository or plugin.
