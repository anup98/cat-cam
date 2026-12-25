// The buttons under the picture: record, motion, talk and the list of recordings. Used while travel mode is on.
const $ = id => document.getElementById(id);
const isAdmin = location.hostname === 'localhost'; // only serverpc itself may delete, Caddy refuses the rest
const TAP_MS = 400;
const SAMPLE_RATE = 16000; // talk.mjs plays this rate
const MAX_WAITING = 8; // pieces of a quarter second; on a slow connection older sound is skipped

const say = text => { $('message').textContent = text; };

async function call(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `${path}: ${res.status}`);
  return res.json();
}

let state;
function show(next) {
  state = { ...state, ...next };
  const { manual, motion } = state.recording;
  $('record').setAttribute('aria-pressed', Boolean(manual));
  $('record').textContent = manual ? 'Stop recording' : 'Record';
  $('motion').setAttribute('aria-pressed', state.motion);
  $('motion').textContent = state.motion ? 'Motion: on' : 'Motion: off';
  const since = manual ?? motion;
  $('rec').hidden = !since;
  if (since) $('rec').textContent = `● REC since ${new Date(since).toLocaleTimeString([], { timeStyle: 'short' })}${manual ? '' : ' (motion)'}`;
}

const flip = (path, on) => async () => {
  say('');
  try { show(await call(path, { method: 'POST', body: JSON.stringify({ on: on() }) })); } catch (err) { say(err.message); }
};

// Talking: hold the button, or tap it to keep the microphone on until the next tap.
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
  } catch (err) { stopTalking(); say(err.message); } finally { sending = false; }
}

async function startTalking() {
  if (!window.isSecureContext) {
    say('Browsers allow the microphone only on the secure page: ');
    const link = document.createElement('a');
    link.href = state.talkUrl;
    link.textContent = 'open it';
    return $('message').append(link);
  }
  wantMic = true;
  say('');
  $('talk').setAttribute('aria-pressed', true);
  $('talk').textContent = 'Talking…';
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
    say(err.name === 'NotAllowedError' ? 'The browser may not use the microphone. Allow it in the site settings.' : err.message);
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
  $('talk').textContent = 'Talk';
}

function release() {
  if (!pressedAt) return;
  if (Date.now() - pressedAt > TAP_MS) stopTalking();
  pressedAt = 0;
}

function describe(name) {
  const [, day, h, m, s, reason, seconds] = name.match(/^(.{10})T(\d\d)-(\d\d)-(\d\d)Z_(\w+)_(\d+)s/);
  const start = new Date(`${day}T${h}:${m}:${s}Z`).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const length = seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
  return `${start} · ${length}${reason === 'motion' ? ' · motion' : ''}`;
}

async function listClips() {
  const clips = await call('recordings');
  $('clip-list').replaceChildren(...clips.map(({ name, bytes }) => {
    const item = document.createElement('li');
    const play = document.createElement('button');
    play.textContent = `${describe(name)} · ${Math.max(1, Math.round(bytes / 1e6))} MB`;
    play.onclick = () => { $('clip').hidden = false; $('clip').src = `recordings/${name}`; $('clip').play().catch(err => console.error(err)); };
    item.append(play);
    if (isAdmin) {
      const remove = document.createElement('button');
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', `Delete ${describe(name)}`);
      remove.onclick = async () => {
        if (!confirm(`Delete the recording of ${describe(name)}?`)) return;
        await call(`recordings/${name}`, { method: 'DELETE' });
        closeClip();
        await listClips();
      };
      item.append(remove);
    }
    return item;
  }));
  $('no-clips').hidden = clips.length > 0;
}

function closeClip() {
  $('clip').removeAttribute('src');
  $('clip').load();
  $('clip').hidden = true;
}

export async function startControls() {
  show(await call('camera'));
  $('talk').hidden = !state.talkUrl; // without the https address phones cannot use the microphone
  $('controls').hidden = false;
  $('record').onclick = flip('record', () => !state.recording.manual);
  $('motion').onclick = flip('motion', () => !state.motion);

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

  $('clips').onclick = async () => { try { await listClips(); $('clips-dialog').showModal(); } catch (err) { say(err.message); } };
  $('clips-dialog').onclose = closeClip;
  setInterval(async () => {
    if (document.hidden) return;
    try { show(await call('camera')); } catch (err) { console.error(err); } // the picture itself says when the connection is gone
  }, 3000);
}
