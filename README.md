# Parley Voice: local review fork

**Client and bridge preview. No GPU runtime is included or verified.** This is a small, tool-free adaptation of [Abhinand Balachandran's Parley Voice Agent](https://github.com/abhinand5/parley-voice-agent), pinned to [upstream `7f414db`](https://github.com/abhinand5/parley-voice-agent/commit/7f414db921f3ced982a7c18b8ba654683005a7ee). It is a source-derived snapshot, not a GitHub network fork, so the original executable setup is not present in this repo or its history. [MIT license and upstream attribution](LICENSE).

## What fits

[The Dec 16 r/ROCm report](https://www.reddit.com/r/ROCm/comments/1ymfrly/got_fish_realtime1mini_fullduplex_s2pro_running/) puts the three quantized Fish components at **30.2 of 31.8 GiB with 64K Thinker context** on a single AMD Radeon AI PRO R9700. That is the author's result, not a measurement from this fork. The release also reports component tests on a rented RTX 5090. It does not publish an equivalent full-stack 64K VRAM trace on that card. The [official BF16 Thinker](https://huggingface.co/fishaudio/realtime1-mini-thinker) alone still needs 67.37 GiB for weights. [Sources, pins and test gates](docs/fit-and-review.md).

## What's in this snapshot

- Browser microphone streaming and playback over a single local Fish Realtime websocket, with mute, barge-in playback stop and ephemeral text captions. Upstream's PCM resampler and capture worklet are retained with attribution.
- A dependency-free Node bridge. It binds only to `127.0.0.1:5180` and forwards only the same-origin realtime upgrade to `127.0.0.1:8795/v1/realtime`. No browser credentials are forwarded. There is no generic URL proxy, network relay to other hosts, remote install, or backend management.
- No agent tool dispatch or host Python/MCP; no persistent memory, credential forms, voice assets, model downloads, GPU code, launch scripts, Dockerfiles, or checkpoint loader. This removes those paths from the published tree rather than hiding them behind a toggle.

## Preview and checks

With Node.js 22+ installed, `npm test` runs only the dependency-free local fixtures. `node bridge.mjs` serves the preview at `http://127.0.0.1:5180`; no package install or model download is needed. **A call requires a separately vetted and running Fish-compatible backend on the same machine.** Do not expose or tunnel the bridge or backend. This is a single-user loopback design, not a security boundary against other same-machine processes. The preview cannot control what a separately run backend does with microphone audio.

Verified locally on Dec 17, 2026: TypeScript, three Node fixture tests, and a 390px browser smoke test with a synthetic microphone and backend (24 kHz PCM input, caption, synthetic audio output and scheduling, mute/end, no tool dispatch). Screenshots and synthetic latency are UI checks, not benchmarks. No Fish weights, container or real GPU were run.
