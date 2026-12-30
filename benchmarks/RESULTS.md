# TinyASR plugin benchmarks (2026-12-30)

Small, synthetic benchmark of the native Rust engine and spoken-language
detection used by this plugin. Numbers are from one machine and a few
sound clips, not a full evaluation.

- Machine: Apple M4, 10 cores (4 performance + 6 efficiency), 16 GB RAM, macOS 27.3.1
- Build: `native/tinyasr-native` release (`opt-level=3`, thin LTO), TinyASR `c2e03f2`
- Settings: `threads=4`, `beam=4`, `language=auto` unless noted
- Input: 16 kHz mono WAV (WebM/Opus test includes ffmpeg decode)
- Runtime: warm page cache, fresh process per transcription (one process = one request)

## Speed and resource use

Measured with `/usr/bin/time -l` around `tinyasr-native transcribe --json`.
"Total" is the engine's own wall time from JSON (includes model load), "Decode"
is the full-context transcription only. RTF = audio duration / total wall time
(higher is faster).

| Case | Audio | Total | Load | Decode | RTF | CPU user+sys | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 s WAV, auto language | 5.07 s | 156 ms | 71 ms | 53 ms | 32.5× | 0.30 + 0.01 s | 91 MiB |
| 5 s WAV, forced `ru` | 5.07 s | 123 ms | 69 ms | 53 ms | 41.2× | 0.24 + 0.01 s | 89 MiB |
| 5 s WebM/Opus, auto | 5.07 s | 174 ms | 69 ms | 53 ms | 29.2× | 0.31 + 0.02 s | 91 MiB |
| 30 s WAV, auto language | 30.45 s | 408 ms | 70 ms | 236 ms | 74.7× | 1.14 + 0.03 s | 239 MiB |
| 30 s WAV, forced `ru`, 4 threads | 30.45 s | 316 ms | 72 ms | 241 ms | 96.4× | 0.89 + 0.04 s | 179 MiB |
| 30 s WAV, forced `ru`, 1 thread | 30.45 s | 595 ms | 70 ms | 522 ms | 51.2× | 0.58 + 0.01 s | 146 MiB |
| 30 s WAV, forced `ru`, `beam=1`, 4 threads | 30.45 s | 207 ms | 70 ms | 134 ms | 147.2× | 0.50 + 0.02 s | 176 MiB |

Takeaways:

- Short clips pay ~70 ms of process + model load; the 30 s clip shows the
  steady-state decode speed: roughly **75–96× real time** with default
  `beam=4` on 4 threads, and ~147× with greedy `beam=1`.
- CPU user time exceeds wall time on 4 threads (up to ~2.8 cores average).
  4 threads vs 1 thread on 30 s: 316 ms vs 595 ms (~1.9× faster).
- Auto language detection costs roughly 30–90 ms extra and raises peak RSS on
  the 30 s clip from 179 to 239 MiB. Short clips stay around 90 MiB; quiet
  plugin = no model in RAM (a process is spawned per transcription).
- WebM/Opus adds ffmpeg decode (~20 ms here); the RSS above is the engine, not
  the transient ffmpeg process.
- Peak memory scales with audio length (30 s buffered) and selected model pack,
  not with the whole 1.46 GiB collection.

### Upstream reference speeds (from the TinyASR repository, not re-measured)

The [TinyASR README](https://github.com/dkaraush/tinyasr) reports, for its
`beam=4` full-context second pass:

| Device / runtime | Claimed speed |
| --- | ---: |
| Samsung Galaxy Z Fold7 | ~48× realtime |
| Apple Silicon M5 Pro, 4 threads | ~155× realtime |
| WebAssembly, 1 thread (M5 Pro, relaxed SIMD) | ~65× realtime |
| WebAssembly, 4 threads in Chrome | ~90×+ realtime |

The local 30 s result (75–96× on M4, 4 threads) is in the same order of
magnitude. Differences come from CPU generation, clip length, allocation and
the synthetic double sentence in the 30 s clip.

## Spoken language identification accuracy

Language detection is done by TinyASR's `tinylid` (plus its built-in Silero
VAD) before choosing the model pack. Two synthetic tests were run with macOS
`say` voices: (1) a broad 33-language sweep using each voice's short built-in
example, repeated twice (mostly "Hello, my name is …"); (2) longer natural
sentences in 16 languages. All clips were clean TTS, no noise or accent.

### Longer sentences, 16 languages

16/16 exact matches (100%), probabilities 0.51–0.999, total engine time
132–235 ms per 3.6–7.4 s clip.

| Expected | Voice | Detected | Probability | Audio | Total | Match |
| --- | --- | --- | ---: | ---: | ---: | --- |
| en | Samantha | en | 0.505 | 5.9 s | 187 ms | yes |
| ru | Milena | ru | 0.859 | 5.1 s | 151 ms | yes |
| uk | Lesya | uk | 0.962 | 5.7 s | 167 ms | yes |
| de | Anna | de | 0.947 | 5.1 s | 210 ms | yes |
| fr | Jacques | fr | 0.957 | 4.6 s | 144 ms | yes |
| es | Mónica | es | 0.920 | 3.7 s | 132 ms | yes |
| it | Alice | it | 0.982 | 4.3 s | 138 ms | yes |
| pt | Luciana | pt | 0.965 | 5.1 s | 158 ms | yes |
| pl | Zosia | pl | 0.992 | 5.5 s | 201 ms | yes |
| tr | Yelda | tr | 0.999 | 5.4 s | 152 ms | yes |
| nl | Xander | nl | 0.953 | 3.6 s | 209 ms | yes |
| ja | Kyoko | ja | 0.955 | 7.4 s | 221 ms | yes |
| ko | Yuna | ko | 0.969 | 6.0 s | 235 ms | yes |
| ar | Majed | ar | 0.931 | 7.4 s | 220 ms | yes |
| he | Carmit | he | 0.882 | 4.9 s | 219 ms | yes |
| hi | Lekha | hi | 0.995 | 5.4 s | 158 ms | yes |

(The Chinese long-sentence TTS clip failed to synthesize properly on this
machine—`say -v Tingting` produced 12 ms of audio—so Chinese is covered by the
short sweep below, where it detected `zh-Hans` with 0.978/0.971.)

### Short phrases, 33 languages

Using each voice's built-in "My name is …" phrase twice (3.0–7.1 s clips):

- **Exact code match: 24/33 (72.7%)**
- **Base-language match: 27/33 (81.8%)** (accepts `no-Bokmål` for `no`,
  `zh-Hans` for `zh`; `zh-TW` voice also returns `zh-Hans` because tinylid can't
  hear the script variant and lists Simplified first)
- Misses: `hr→sr`, `it→bg`, `ms→id`, `nl→no-Bokmål`, `en→my`, `ru→be`
- All clips were short, template-like synthetic speech with names; this is the
  hard case for a language identifier. Longer speech was 16/16 in the table above.
- Per-language totals include `ar-EG` style dialect codes, but this sweep only
  tested base locales; dialect accuracy was not measured.

Reproduce a clip:

```bash
say -v Anna -o anna.aiff "Heute ist das Wetter schön und wir prüfen, wie zuverlässig die Sprache erkannt wird."
ffmpeg -y -i anna.aiff -ar 16000 -ac 1 anna.wav
./native/target/release/tinyasr-native transcribe \
  --input anna.wav --models-dir ~/.bb/plugins/tinyasr/files/models \
  --language auto --threads 4 --beam 4 --json
```
