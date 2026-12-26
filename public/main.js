// Starts the page: travel mode, recording, motion watch, release notes. The rest is in stage.js, clips.js and talk.js.
import { loadClips, startClips } from './clips.js';
import { startMeasuring } from './measure.js';
import { cam } from './player.js';
import { startStage } from './stage.js';
import { startTalk } from './talk.js';
import { $, call, isAdmin, openSheet, toast, toastError } from './ui.js';

const POLL_MS = 3000, POLL_SOON_MS = 700;
const LIVE_NAMES = { live: 'Live', connecting: 'Connecting', lost: 'No picture' };

cam.onstatus = (state, text) => {
  $('live').dataset.state = state;
  $('live').lastElementChild.textContent = LIVE_NAMES[state];
  $('status').textContent = text;
};

// Recording and motion watch.
let camera; // what GET /camera says
let stopping = false; // the server finishes the piece it is writing first

function show(next) {
  const before = camera;
  camera = { ...camera, ...next };
  const { manual, motion } = camera.recording;
  if (!manual) stopping = false;
  $('record').setAttribute('aria-pressed', Boolean(manual) && !stopping);
  $('record').setAttribute('aria-busy', stopping);
  $('record').querySelector('b').textContent = stopping ? 'Saving…' : manual ? 'Stop' : 'Record';

  $('watch').dataset.state = motion ? 'recording' : camera.motion ? 'watching' : 'off';
  $('motion').setAttribute('aria-checked', camera.motion);
  const minutes = Math.round(camera.motionSeconds / 60);
  $('watch-text').textContent = motion ? 'Something moved. Recording it now.'
    : camera.motion ? `Watching. Movement starts a ${minutes} minute recording.`
    : `Off. Turn it on to record ${minutes} minutes when something moves.`;
  tick();

  if (before && camera.lastSaved && camera.lastSaved !== before.lastSaved) {
    toast(camera.lastSaved.includes('_motion_') ? 'Motion recorded' : 'Recording saved');
    loadClips().catch(toastError);
  }
}

function tick() {
  const since = camera.recording.manual ?? camera.recording.motion;
  $('rec').hidden = !since;
  if (!since) return;
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(since)) / 1000));
  $('rec').lastElementChild.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const flip = (path, on) => call(path, { method: 'POST', body: JSON.stringify({ on }) });

async function toggleRecord() {
  if (stopping) return;
  const on = !camera.recording.manual;
  const next = await flip('record', on);
  stopping = !on;
  show(next);
}

async function poll() {
  if (!document.hidden) {
    try { show(await call('camera')); } catch (err) { console.error(err); } // the picture itself says when the connection is gone
  }
  setTimeout(poll, stopping ? POLL_SOON_MS : POLL_MS);
}

async function startCamera() {
  show(await call('camera'));
  $('clips-note').textContent = `Recordings are deleted after ${camera.keepDays} days. Save the ones you want to keep.`;
  $('live').hidden = $('watch').hidden = false;
  $('status').textContent = 'Connecting…';
  cam.src = '/ws';
  $('record').onclick = () => toggleRecord().catch(toastError);
  $('motion').onclick = () => flip('motion', !camera.motion).then(show).catch(toastError);
  startStage();
  startTalk(camera.talkUrl);
  if (new URLSearchParams(location.search).has('test')) startMeasuring();
  setInterval(tick, 1000);
  poll();
}

// Travel mode: the camera can run only until the chosen moment (server.mjs enforces it).
const getUntil = async () => (await call('travel')).until;

function timeLeft(end) {
  const hours = Math.floor((end - Date.now()) / 3600e3);
  const count = (number, unit) => new Intl.NumberFormat([], { style: 'unit', unit, unitDisplay: 'long' }).format(number);
  if (hours < 1) return 'less than an hour';
  return hours < 24 ? count(hours, 'hour') : `${count(Math.floor(hours / 24), 'day')} ${count(hours % 24, 'hour')}`;
}

function showTravel(until) {
  $('travel').hidden = !isAdmin && !until;
  $('switch').hidden = !isAdmin;
  $('switch').textContent = until ? 'Turn off' : 'Turn on';
  $('back-label').hidden = $('back').disabled = Boolean(until);
  if (until) {
    const end = new Date(until);
    $('until').textContent = `The camera turns itself off on ${end.toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, in ${timeLeft(end)}.`;
  } else $('until').textContent = 'Choose when you are back home. The camera turns itself off then.';
  $('travel').onsubmit = async event => {
    event.preventDefault();
    try {
      await call('travel', { method: 'POST', body: JSON.stringify({ until: until ? null : new Date($('back').value).toISOString() }) });
      location.reload();
    } catch (err) { $('error').textContent = err.message; }
  };
}

const TAGS = { '##': 'h2', '###': 'h3', '-': 'li' };
async function showVersion() {
  const response = await fetch('CHANGELOG.md');
  if (!response.ok) throw new Error(`CHANGELOG.md: ${response.status}`);
  const changelog = await response.text();
  $('version').textContent = `v${changelog.match(/^## (\S+)/m)[1]}`;
  $('version').onclick = () => openSheet($('news'));
  for (const line of changelog.split('\n').filter(Boolean)) {
    const [, mark, text] = line.match(/^(##|###|-) (.*)$/);
    const el = document.createElement(TAGS[mark]);
    el.textContent = text;
    $('notes').append(el);
  }
}

async function start() {
  const until = await getUntil();
  showTravel(until);
  if (until) await startCamera();
  else {
    $('status').textContent = '';
    $('off').hidden = false;
    $('off-text').textContent = isAdmin ? 'Turn on travel mode when you leave.' : 'It can only be turned on at serverpc.';
    $('clips-note').textContent = '';
    $('no-clips').querySelector('p').textContent = 'Nothing recorded yet.';
  }
  // Switched on another device, or the time ran out.
  setInterval(async () => {
    if (document.hidden) return;
    try { if (await getUntil() !== until) location.reload(); } catch (err) { console.error(err); }
  }, 10000);
  await Promise.all([startClips(), showVersion()]);
}

start().catch(err => {
  console.error(err);
  $('status').textContent = `The page could not start: ${err.message}. Reload it to try again.`;
});
