import { VoiceCall } from './duplex.js';
const by = id => document.getElementById(id);
const start = by('start'), mute = by('mute'), stop = by('stop');
const status = by('status'), caption = by('caption'), latency = by('latency');
let call, muted;
const idle = message => {
  call?.close();
  call = undefined;
  muted = false;
  mute.textContent = 'Mute';
  mute.setAttribute('aria-pressed', 'false');
  start.disabled = false;
  mute.disabled = stop.disabled = true;
  status.textContent = message;
};
start.addEventListener('click', async () => {
  if (call) return;
  start.disabled = true;
  stop.disabled = false;
  caption.textContent = 'No audio response yet.';
  latency.textContent = '';
  const current = call = new VoiceCall({
    state: text => { if (call === current) { status.textContent = text; if (text === 'Listening') mute.disabled = false; } },
    caption: text => { if (call === current) caption.textContent = text || 'Waiting for audio response.'; },
    error: text => { if (call === current) idle(text); },
    latency: n => { if (call === current) latency.textContent = `Commit to scheduled audio: ${n} ms`; },
  });
  try { await current.start(); }
  catch { if (call === current) idle('Microphone or audio initialization failed.'); }
});
mute.addEventListener('click', () => {
  if (!call) return;
  muted = !muted;
  call.setMuted(muted);
  mute.textContent = muted ? 'Unmute' : 'Mute';
  mute.setAttribute('aria-pressed', String(muted));
});
stop.addEventListener('click', () => {
  idle('Call ended');
  caption.textContent = 'No active call.';
});
window.addEventListener('pagehide', () => idle('Idle'));
