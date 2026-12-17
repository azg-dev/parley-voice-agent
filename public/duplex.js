// Tool-free adaptation of Parley's full-duplex client. See LICENSE and README.
import { resample, toBase64 } from './pcm.js';
const RATE = 24000;
const CHUNK = 960;
const SILENCE = toBase64(new ArrayBuffer(CHUNK * 2));
const MAX_EVENT = 262144;
export class VoiceCall {
    hooks;
    out;
    input;
    mic;
    capture;
    ws;
    nodes = new Set();
    raw = [];
    pcm = [];
    next = 0;
    closed = false;
    ready = false;
    muted = false;
    committed;
    caption = '';
    timer;
    constructor(hooks) {
        this.hooks = hooks;
    }
    async start() {
        this.hooks.state('Connecting to local voice backend');
        this.out = new AudioContext();
        await this.out.resume();
        if (this.closed)
            return;
        const ws = this.ws = new WebSocket(`ws://${location.host}/proxy/realtime`);
        this.timer = setTimeout(() => this.fail('The local voice backend did not finish connecting.'), 10_000);
        ws.onerror = () => this.fail('Cannot reach the local Fish backend. No microphone audio was sent unless the call was already connected.');
        ws.onclose = () => this.fail('The local voice backend disconnected.');
        ws.onmessage = ({ data }) => {
            if (this.closed || typeof data !== 'string' || data.length > MAX_EVENT)
                return;
            try {
                this.event(JSON.parse(data));
            }
            catch {
                this.fail('The local voice backend returned an invalid audio event.');
            }
        };
    }
    send(data) {
        if (this.ws?.readyState !== WebSocket.OPEN || this.closed)
            return;
        if (this.ws.bufferedAmount > MAX_EVENT) {
            this.fail('The local connection is too slow for live audio.');
            return;
        }
        this.ws.send(JSON.stringify(data));
    }
    event(ev) {
        switch (ev.type) {
            case 'session.created':
                this.send({ type: 'session.update', session: {
                        type: 'realtime', instructions: 'Answer briefly. External tools are unavailable.', tools: [],
                        audio: { input: { format: { type: 'audio/pcm', rate: RATE } }, output: { format: { type: 'audio/pcm', rate: RATE } } },
                    } });
                break;
            case 'session.updated':
                if (this.ready)
                    break;
                this.ready = true;
                clearTimeout(this.timer);
                this.hooks.state('Waiting for microphone permission');
                void this.openMicrophone().catch(() => this.fail('Microphone unavailable or permission denied.'));
                break;
            case 'input_audio_buffer.speech_started':
                this.flush();
                this.hooks.state('Hearing you');
                break;
            case 'input_audio_buffer.committed':
                this.committed = performance.now();
                this.hooks.state('Thinking');
                break;
            case 'response.created':
                this.caption = '';
                this.hooks.caption('');
                break;
            case 'response.output_audio_transcript.delta':
                if (typeof ev.delta !== 'string')
                    break;
                this.caption = [this.caption.slice(-3800), ev.delta.trim().slice(0, 200)].filter(Boolean).join(' ');
                this.hooks.caption(this.caption);
                break;
            case 'response.output_audio.delta':
                if (typeof ev.delta !== 'string')
                    break;
                this.play(ev.delta);
                break;
            case 'response.done': {
                const response = ev.response;
                if (response?.status === 'cancelled' || response?.status === 'failed')
                    this.flush();
                if (!this.nodes.size)
                    this.hooks.state(this.muted ? 'Muted' : 'Listening');
                break;
            }
            case 'error':
                this.fail('The local voice backend returned an error.');
                break;
            // No dispatch path for model tool calls or any other server events.
        }
    }
    async openMicrophone() {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
        if (this.closed) {
            mic.getTracks().forEach(t => t.stop());
            return;
        }
        this.mic = mic;
        const ctx = this.input = new AudioContext();
        await ctx.audioWorklet.addModule('/capture.js');
        if (this.closed)
            return;
        const node = this.capture = new AudioWorkletNode(ctx, 'duplex-capture');
        const silent = ctx.createGain();
        silent.gain.value = 0;
        ctx.createMediaStreamSource(mic).connect(node).connect(silent).connect(ctx.destination);
        node.port.onmessage = ({ data }) => this.frame(data, ctx.sampleRate);
        await ctx.resume();
        if (!this.closed)
            this.hooks.state('Listening');
    }
    frame(data, sampleRate) {
        if (this.closed)
            return;
        this.raw.push(...data);
        const block = Math.round(sampleRate / 50);
        while (this.raw.length >= block) {
            this.pcm.push(...resample(Float32Array.from(this.raw.splice(0, block)), sampleRate, RATE));
        }
        while (this.pcm.length >= CHUNK) {
            const samples = this.pcm.splice(0, CHUNK);
            if (this.muted) {
                this.send({ type: 'input_audio_buffer.append', audio: SILENCE });
                continue;
            }
            const bytes = new ArrayBuffer(CHUNK * 2);
            const pcm16 = new DataView(bytes);
            samples.forEach((v, i) => pcm16.setInt16(i * 2, v < 0 ? Math.max(-1, v) * 32768 : Math.min(1, v) * 32767, true));
            this.send({ type: 'input_audio_buffer.append', audio: toBase64(bytes) });
        }
    }
    play(base64) {
        const ctx = this.out;
        if (!ctx || !base64 || base64.length > 192000 || this.next - ctx.currentTime > 20 || this.nodes.size >= 256)
            return;
        const bin = atob(base64);
        if (bin.length < 2 || bin.length % 2 !== 0)
            return;
        const out = ctx.createBuffer(1, bin.length / 2, RATE);
        const data = out.getChannelData(0);
        for (let i = 0; i < data.length; i++)
            data[i] = ((bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16) / 32768;
        const node = ctx.createBufferSource();
        node.buffer = out;
        node.connect(ctx.destination);
        this.nodes.add(node);
        node.onended = () => {
            this.nodes.delete(node);
            node.disconnect();
            if (!this.closed && !this.nodes.size)
                this.hooks.state(this.muted ? 'Muted' : 'Listening');
        };
        const when = Math.max(this.next, ctx.currentTime + 0.025);
        if (this.committed !== undefined) {
            this.hooks.latency(Math.max(0, Math.round(performance.now() - this.committed + (when - ctx.currentTime) * 1000)));
            this.committed = undefined;
        }
        node.start(when);
        this.next = when + out.duration;
        this.hooks.state('Speaking');
    }
    setMuted(muted) {
        this.muted = muted;
        // Drop any partial unmuted samples that were captured before the toggle.
        this.raw = [];
        this.pcm = [];
        this.hooks.state(muted ? 'Muted' : 'Listening');
    }
    flush() {
        for (const node of this.nodes) {
            node.onended = null;
            node.stop();
            node.disconnect();
        }
        this.nodes.clear();
        this.next = 0;
    }
    fail(text) {
        if (this.closed)
            return;
        this.close();
        this.hooks.error(text);
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        clearTimeout(this.timer);
        this.mic?.getTracks().forEach(t => t.stop());
        this.capture?.port.close();
        this.capture?.disconnect();
        this.flush();
        this.raw = [];
        this.pcm = [];
        if (this.input)
            void this.input.close().catch(() => { });
        if (this.out)
            void this.out.close().catch(() => { });
        this.ws?.close();
    }
}
