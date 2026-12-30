# License overview

- **Plugin and repository:** Apache License 2.0 — [`LICENSE`](../LICENSE).
  This is byte-identical to TinyASR's upstream GitHub `LICENSE`
  (SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`),
  so the plugin and TinyASR use the same permissive license.
- **Vendored TinyASR source:** [`native/vendor/tinyasr/LICENSE`](../native/vendor/tinyasr/LICENSE)
  (Apache-2.0, unmodified upstream commit `c2e03f2`).
- **TinyASR models (downloaded, not committed):** Apache-2.0 at Hugging Face
  revision `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`. The model downloader saves
  the upstream license as `TinyASR-LICENSE.txt` and attribution as
  `ATTRIBUTION.md` in the models directory.
- **Silero VAD:** MIT — [`licenses/Silero-VAD-LICENSE`](Silero-VAD-LICENSE)
  (applies to `silero_vad.onnx`, redistributed by TinyASR).
- **Training data attribution:** YODAS v3 (ESPnet, CC BY 3.0) and the Uzbek
  model collaboration with kotib.ai — details in
  [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
- **Third-party source/binary dependencies:** [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)
  and [`NOTICE`](../NOTICE).

No GPL, LGPL, or AGPL code is vendored, linked, or bundled. TinyASR's initial
release was GPL-3.0, but it was relicensed to Apache-2.0 on 2026-12-29; both
revisions pinned here are after that change, and the downloader verifies the
Hugging Face metadata says `apache-2.0` before fetching. Full evidence:
[`TINYASR-LICENSE-AUDIT.md`](TINYASR-LICENSE-AUDIT.md).

The optional `ffmpeg` executable is not redistributed; it is invoked as an
external process only when already installed on the host.
