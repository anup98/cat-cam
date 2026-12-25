// Talking through the speakers on serverpc: hold the button, or tap it to keep the microphone on until the next tap.
import { $, call, toast, toastError } from './ui.js';

const TAP_MS = 400;
const SAMPLE_RATE = 16000; // talk.mjs plays this rate
const MAX_WAITING = 8; // pieces of a quarter second; on a slow connection older sound is skipped

let secureUrl;
let mic = null; // { stream, audio } while talking
let wantMic = false;
let pressedAt = 0;
let waiting = [];
let sending = false;

async function send() {
  if (sending) return;
  sending = true;
  try {
    while (waiting.length) await call('talk', { method: 'POST', body: waiting.shift() });
  } catch (err) { stopTalking(); toastError(err); } finally { sending = false; }
}

async function startTalking() {
  if (!window.isSecureContext) {
    const link = document.createElement('a');
    link.href = secureUrl;
    link.textContent = 'Open the secure page to talk';
    return toast(link, { bad: true }); // browsers allow the microphone only there
  }
  wantMic = true;
  $('talk').setAttribute('aria-pressed', true);
  $('talk').querySelector('b').textContent = 'Talking…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const audio = new AudioContext({ sampleRate: SAMPLE_RATE });
    const now = { stream, audio };
    if (!wantMic || mic) return close(now); // let go while the browser was asking for permission
    mic = now;
    await audio.audioWorklet.addModule('mic.js');
    await audio.resume();
    if (mic !== now) return; // let go meanwhile
    const node = new AudioWorkletNode(audio, 'mic', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }) => {
      if (mic !== now) return;
      waiting.push(data);
      if (waiting.length > MAX_WAITING) waiting.shift();
      send();
    };
    audio.createMediaStreamSource(stream).connect(node);
  } catch (err) {
    stopTalking();
    toastError(err.name === 'NotAllowedError' ? new Error('The browser may not use the microphone. Allow it in the site settings.') : err);
  }
}

function close({ stream, audio }) {
  for (const track of stream.getTracks()) track.stop();
  audio.close();
}

function stopTalking() {
  wantMic = false;
  if (mic) close(mic);
  mic = null;
  $('talk').setAttribute('aria-pressed', false);
  $('talk').querySelector('b').textContent = 'Talk';
}

function release() {
  if (!pressedAt) return;
  if (Date.now() - pressedAt > TAP_MS) stopTalking();
  pressedAt = 0;
}

/** url: the https address of this page, or null when talking is not set up. */
export function startTalk(url) {
  secureUrl = url;
  $('talk').hidden = !url;
  $('talk').onpointerdown = event => {
    if (event.button) return;
    if (wantMic) return stopTalking();
    pressedAt = Date.now();
    startTalking();
  };
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, release);
  $('talk').onclick = event => { if (event.detail === 0) wantMic ? stopTalking() : startTalking(); }; // keyboard
  $('talk').oncontextmenu = event => event.preventDefault(); // a long press opens a menu on phones
  // Never leave the microphone on in a page nobody looks at.
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopTalking(); });
}
