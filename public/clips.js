// The list of recordings and the window that plays them.
import { $, call, isAdmin, openSheet, toast, toastError } from './ui.js';

const WATCHED = 'watched'; // names of the recordings played on this device
const SPEEDS = [1, 2, 4];
const DAY_MS = 86400e3;

let clips = []; // newest first: { name, start, seconds, reason, bytes }
let shown = []; // the ones the filter lets through
let current = null;
let speed = 1;
let watched = new Set(JSON.parse(localStorage.getItem(WATCHED) ?? '[]'));

function read({ name, bytes }) {
  const [, day, h, m, s, reason, seconds] = name.match(/^(.{10})T(\d\d)-(\d\d)-(\d\d)Z_(\w+)_(\d+)s/);
  return { name, bytes, reason, seconds: Number(seconds), start: new Date(`${day}T${h}:${m}:${s}Z`) };
}

const time = date => date.toLocaleTimeString([], { timeStyle: 'short' });
const length = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const size = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
const REASONS = { motion: 'Motion', manual: 'By hand' };

function dayName(date) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const daysAgo = Math.round((midnight - new Date(date).setHours(0, 0, 0, 0)) / DAY_MS);
  return ['Today', 'Yesterday'][daysAgo] ?? date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function tile(clip) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const shot = document.createElement('span'), image = document.createElement('img'), badge = document.createElement('b');
  const title = document.createElement('strong'), about = document.createElement('small');
  button.className = watched.has(clip.name) ? 'clip' : 'clip new';
  shot.className = 'shot';
  image.src = `recordings/${clip.name}.jpg`;
  image.alt = '';
  image.loading = 'lazy';
  badge.textContent = length(clip.seconds);
  title.textContent = time(clip.start);
  about.textContent = `${REASONS[clip.reason]}, ${size(clip.bytes)}`;
  shot.append(image, badge);
  button.append(shot, title, about);
  button.onclick = () => play(clip);
  item.append(button);
  return item;
}

function render() {
  const wanted = $('filter').querySelector('[aria-pressed=true]').dataset.show;
  shown = clips.filter(({ reason }) => wanted === 'all' || reason === wanted);
  const days = new Map(); // name -> clips
  for (const clip of shown) {
    const name = dayName(clip.start);
    days.set(name, [...days.get(name) ?? [], clip]);
  }
  $('clip-list').replaceChildren(...[...days].flatMap(([name, ofDay]) => {
    const heading = document.createElement('h3'), grid = document.createElement('ul');
    heading.textContent = name;
    grid.className = 'clip-grid';
    grid.append(...ofDay.map(tile));
    return [heading, grid];
  }));
  $('no-clips').hidden = clips.length > 0;
  $('clips-note').hidden = $('filter').hidden = !clips.length;
  $('clips-total').textContent = clips.length ? `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'}, ${size(clips.reduce((sum, { bytes }) => sum + bytes, 0))}` : '';
  drawDay();
}

/** The past 24 hours as a strip, with a mark for each recording. */
function drawDay() {
  const from = Date.now() - DAY_MS;
  const recent = clips.filter(({ start }) => start >= from);
  $('day').hidden = !recent.length;
  $('day').setAttribute('aria-label', `Recordings in the past 24 hours: ${recent.map(({ start, reason }) => `${time(start)} ${REASONS[reason]}`).join(', ')}`);
  $('day-marks').replaceChildren(...recent.map(({ start, seconds, reason }) => {
    const mark = document.createElement('i');
    mark.className = reason;
    mark.style.left = `min(${(start - from) / DAY_MS * 100}%, 100% - 4px)`;
    mark.style.width = `${seconds * 1000 / DAY_MS * 100}%`;
    return mark;
  }));
}

export async function loadClips() {
  clips = (await call('recordings')).map(read);
  render();
}

function play(clip) {
  current = clip;
  const index = shown.indexOf(clip);
  const url = `recordings/${clip.name}`;
  $('clip-title').textContent = `${dayName(clip.start)}, ${time(clip.start)}`;
  $('clip-about').textContent = `${REASONS[clip.reason]}, ${length(clip.seconds)} long, ${size(clip.bytes)}`;
  $('clip-older').disabled = index === shown.length - 1;
  $('clip-newer').disabled = index === 0;
  $('clip-save').href = url;
  $('clip-save').download = `cat-${clip.name}`;
  $('clip').poster = `${url}.jpg`;
  $('clip').src = url;
  setSpeed(speed);
  $('clip').play().catch(err => { if (err.name !== 'AbortError') console.error(err); }); // closed before it started
  if (!$('clip-sheet').open) openSheet($('clip-sheet'));
  watched.add(clip.name);
  watched = new Set(clips.map(({ name }) => name).filter(name => watched.has(name))); // forget deleted ones
  localStorage.setItem(WATCHED, JSON.stringify([...watched]));
}

function setSpeed(next) {
  speed = next;
  $('clip').defaultPlaybackRate = $('clip').playbackRate = speed;
  $('clip-speed').textContent = `${speed}×`;
  $('clip-speed').setAttribute('aria-label', `Speed, now ${speed} times`);
}

async function deleteCurrent() {
  if (!confirm(`Delete the recording of ${$('clip-title').textContent}?`)) return;
  await call(`recordings/${current.name}`, { method: 'DELETE' });
  $('clip-sheet').close();
  await loadClips();
  toast('Recording deleted');
}

export function startClips() {
  for (const button of $('filter').children) {
    button.onclick = () => {
      for (const other of $('filter').children) other.setAttribute('aria-pressed', other === button);
      render();
    };
  }
  $('clip-older').onclick = () => play(shown[shown.indexOf(current) + 1]);
  $('clip-newer').onclick = () => play(shown[shown.indexOf(current) - 1]);
  $('clip-speed').onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);
  $('clip-delete').hidden = !isAdmin;
  $('clip-delete').onclick = () => deleteCurrent().catch(toastError);
  $('clip').onerror = () => { if ($('clip-sheet').open) toast('This recording does not play. It may have been deleted.', { bad: true }); };
  $('clip-sheet').onclose = () => {
    $('clip').removeAttribute('src');
    $('clip').load();
    render(); // no longer "New"
  };
  setInterval(drawDay, 60e3);
  return loadClips();
}
