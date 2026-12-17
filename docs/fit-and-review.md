# Fish Audio 32 GiB fit and review gates

Status: 2026-12-17. Community result, not independently reproduced. Parley code pin: [`7f414db921f3ced982a7c18b8ba654683005a7ee`](https://github.com/abhinand5/parley-voice-agent/commit/7f414db921f3ced982a7c18b8ba654683005a7ee). The source commit is newer than the [v0.1.0 demo release](https://github.com/abhinand5/parley-voice-agent/releases/tag/v0.1.0).

| Component in the community recipe | Format | Disk | Reported live VRAM |
| --- | --- | ---: | ---: |
| Realtime1-Mini Thinker (35B total, ~3B active) | EXL3 4 bpw experts with selected 8 bpw layers, BF16 audio encoder | 19.6 GiB | ~20.5 GiB with 64K cache |
| Semantic turn detector (4.6B) | W4A16 INT4 with a sparse vocabulary and a fused Triton kernel | 2.9 GiB | ~4.4 GiB |
| S2-Pro TTS (4.6B) | audio.cpp Q4_K Slow-AR, BF16 Fast-AR and codec | 4.7 GiB | ~5.3 GiB |

The [r/ROCm report](https://www.reddit.com/r/ROCm/comments/1ymfrly/got_fish_realtime1mini_fullduplex_s2pro_running/) reports **30.2/31.8 GiB** on R9700. [Upstream README](https://github.com/abhinand5/parley-voice-agent) gives a **30.2–31.0 GiB** range and about **110 tokens/s** Thinker throughput in a live R9700 call; those are maintainer figures. On the 5090 the author reports warm S2-Pro first audio at **46–65 ms** and a **0.30** real-time factor, plus 107/107 decoded ATD turn decisions on one clip. These are component tests, not a 5090 cold-start or full-duplex end-to-end repeat. The AMD result does not carry over to a 24 GB RX 7900 XTX or to a pair of smaller cards. The original [BF16 checkpoint tensor index](https://huggingface.co/fishaudio/realtime1-mini-thinker/raw/main/model.safetensors.index.json) totals 72,338,863,104 bytes (~67.37 GiB); this release changes the practical answer through quantization rather than shrinking that checkpoint.

## Provenance, not an install list

The [author's model collection](https://huggingface.co/collections/abhinand/fish-audio-realtime1-mini-32gb-full-duplex-6b21175e6ed2a6141d6a768a) links the three community packs. Revisions below are repository revisions, not artifact checksums or a safety sign-off.

| Pack | Observed revision | License stated by publisher |
| --- | --- | --- |
| [Thinker EXL3](https://huggingface.co/abhinand/Fish-Realtime1-Mini-Thinker-EXL3-4bpw-HQ8) | `5c089a86568c41ac8f713df2409d3c253daba6d0` | Fish Audio Community License 1.1 |
| [ATD INT4-Sparse](https://huggingface.co/abhinand/Fish-Realtime1-Mini-ATD-INT4-Sparse) | `c99a07e0ea74faa3423b9abdcecc6215e1dd8b12` | Fish Audio Community License 1.1 |
| [S2-Pro Q4_K](https://huggingface.co/abhinand/Fish-Audio-S2-Pro-Q4_K-GGUF-audiocpp) | `6efebbe6fde7cb7918e4413166454c99642c886f` | Fish Audio Research License |

The upstream Parley source is MIT. The model weights and `audio.cpp` have separate terms. This fork redistributes no weights, model-hosted Python, voice samples, binaries or release media.

## Before a hardware run

1. Review pinned model code, replace the permissive ATD checkpoint loading with an audited tensor-only path, and verify file hashes and license scope before use. The current ATD pack includes `.pt` and Python files; the collection link is provenance rather than a trust recommendation.
2. Pin runtime dependencies and qualify a non-root, isolated GPU launch without ambient host access. Upstream uses host network/IPC and the AMD launcher relaxes container syscall isolation. Neither launcher is in this fork.
3. On a 32 GiB 5090 or R9700 with other GPU jobs stopped, capture per-stage VRAM and peak headroom at idle, 32K and 64K, then check several live talk/listen/barge-in turns and audio timing. A fit result should name the GPU, driver, context, concurrent load, resident components and whether any weights were offloaded. No GPU validation is implied yet.
