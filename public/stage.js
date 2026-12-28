// What you can do with the live picture: zoom, make it darker or lighter, take a photo, full screen, picture in picture.
import { cam } from './player.js';
import { $, openSheet, toastError } from './ui.js';

const MAX_ZOOM = 6;
const TAP_MS = 300, TAP_PX = 10, DOUBLE_TAP_MS = 280;
const HIDE_BUTTONS_MS = 4000;
const SETTLE_MS = [100, 350, 800]; // after turning the phone
const LIGHT = 'light'; // where this device keeps the chosen brightness
const app = $('app'), stage = $('stage');

// Zoom. x and y: how far the middle of the picture is from the middle of the stage.
const view = { zoom: 1, x: 0, y: 0 };
const between = (low, value, high) => Math.min(high, Math.max(low, value));

function setView(zoom, x, y) {
  view.zoom = between(1, zoom, MAX_ZOOM);
  const roomX = (view.zoom - 1) * stage.offsetWidth / 2, roomY = (view.zoom - 1) * stage.offsetHeight / 2;
  view.x = between(-roomX, x, roomX);
  view.y = between(-roomY, y, roomY);
  cam.style.transform = view.zoom === 1 ? '' : `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
  stage.classList.toggle('zoomed', view.zoom > 1);
  const label = `${Math.round(view.zoom * 10) / 10}×`;
  $('zoom').textContent = label;
  $('zoom').setAttribute('aria-label', `Zoom, now ${label}`);
}

/** Zooms so that the spot at this point stays where it is. */
function zoomAt(zoom, { x, y }) {
  const next = between(1, zoom, MAX_ZOOM), ratio = next / view.zoom;
  setView(next, x - (x - view.x) * ratio, y - (y - view.y) * ratio);
}

/** Where a pointer is, from the middle of the stage. */
function pointOf({ clientX, clientY }) {
  const box = stage.getBoundingClientRect();
  return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
}

function listenToFingers() {
  const fingers = new Map(); // pointer id -> point
  let press = null; // { at, moved } from the first finger down until all are up
  let lastTap = 0, tapTimer;
  const spread = ([a, b]) => ({ middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) });

  stage.addEventListener('pointerdown', event => {
    if (event.button || event.target.closest('button, input') || !cam.ws) return;
    stage.setPointerCapture(event.pointerId);
    if (!fingers.size) press = { at: Date.now(), from: pointOf(event), moved: false };
    fingers.set(event.pointerId, pointOf(event));
    if (fingers.size > 1) press.moved = true;
  });
  stage.addEventListener('pointermove', event => {
    const before = fingers.get(event.pointerId);
    if (!before) return;
    const now = pointOf(event);
    if (Math.hypot(now.x - press.from.x, now.y - press.from.y) > TAP_PX) press.moved = true;
    if (fingers.size === 2) {
      const old = spread([...fingers.values()]);
      fingers.set(event.pointerId, now);
      const next = spread([...fingers.values()]);
      setView(view.zoom, view.x + next.middle.x - old.middle.x, view.y + next.middle.y - old.middle.y);
      zoomAt(view.zoom * next.distance / Math.max(1, old.distance), next.middle);
    } else {
      fingers.set(event.pointerId, now);
      if (fingers.size === 1 && press.moved) setView(view.zoom, view.x + now.x - before.x, view.y + now.y - before.y);
    }
  });
  const lift = event => {
    const point = fingers.get(event.pointerId);
    if (!fingers.delete(event.pointerId) || fingers.size || event.type === 'pointercancel') return;
    if (press.moved || Date.now() - press.at > TAP_MS) return;
    if (cam.video.paused) return cam.play();
    if (Date.now() - lastTap < DOUBLE_TAP_MS) {
      clearTimeout(tapTimer);
      lastTap = 0;
      return zoomAt(view.zoom > 1 ? 1 : 2.5, point);
    }
    lastTap = Date.now();
    tapTimer = setTimeout(() => { if (app.classList.contains('idle')) wake(); else sleep(); }, DOUBLE_TAP_MS);
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);
  stage.addEventListener('wheel', event => {
    event.preventDefault();
    zoomAt(view.zoom * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), pointOf(event)); // ctrl: pinch on a touchpad
  }, { passive: false });
  stage.addEventListener('gesturestart', event => event.preventDefault()); // Safari would zoom the whole page too
}

// Brightness: 1 is the picture as the camera sends it, lower is darker, higher is lighter.
let light = 1;

function setLight(value) {
  light = value;
  cam.video.style.filter = light === 1 ? '' : `brightness(${light})`;
  $('bright').classList.toggle('changed', light !== 1);
}

function startLight() {
  const slider = $('light'), box = $('light-box');
  slider.value = localStorage.getItem(LIGHT) ?? 1;
  setLight(slider.valueAsNumber);
  slider.oninput = () => {
    setLight(slider.valueAsNumber);
    localStorage.setItem(LIGHT, light);
    wake();
  };
  $('bright').onclick = () => {
    box.hidden = !box.hidden;
    $('bright').setAttribute('aria-expanded', !box.hidden);
    if (!box.hidden) slider.focus(); // for the arrow keys
  };
}

// Only the picture, with the buttons on top of it: in full screen, or on a phone held sideways.
const sideways = matchMedia('(orientation: landscape) and (max-height: 500px)');
let full = false;
let hideTimer;

function sleep() { if (app.classList.contains('immersive')) app.classList.add('idle'); }
function wake() {
  app.classList.remove('idle');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (app.querySelector('.dock :focus-visible, .view-tools :focus-visible')) wake(); // never hide the button in use
    else sleep();
  }, HIDE_BUTTONS_MS);
}

function arrange() {
  const on = Boolean(cam.src || cam.wsURL);
  app.classList.toggle('immersive', on && (full || sideways.matches));
  $('full').querySelector('b').textContent = full ? 'Exit' : 'Full screen';
  $('full').querySelector('use').setAttribute('href', full ? '#i-exit' : '#i-full');
  setView(1, 0, 0);
  wake();
}

/** Takes the whole page off the screen and puts it back, so that the browser draws all of it again. */
function redraw() {
  if (cam.shownAs !== 'inline') return; // hiding the video could close its full screen or small window
  const panel = app.querySelector('.panel'), scrolled = panel.scrollTop;
  scrollTo(0, 0);
  app.style.display = 'none';
  app.getBoundingClientRect();
  app.style.display = '';
  panel.scrollTop = scrolled;
  if (cam.ws) cam.play(); // hiding a video can pause it, and so does closing the iPhone's full screen
}

// An iPhone tells the page that it turned before the page has its new size, and can keep showing the old picture size
// or nothing at all. So draw the page again a few times, until the turn is surely over.
let settling = [];
function turned() {
  arrange();
  settling.forEach(clearTimeout);
  settling = SETTLE_MS.map(ms => setTimeout(redraw, ms));
}

function setFull(on) {
  full = on;
  arrange();
  if (on) app.requestFullscreen().catch(err => { setFull(false); toastError(err); });
  else if (document.fullscreenElement) document.exitFullscreen();
}

function needPicture() {
  if (cam.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) throw new Error('There is no picture yet. Try again in a moment.');
}

/** An iPhone can only show the video itself in full screen, with Safari's buttons instead of ours. */
function toggleFull() {
  if (app.requestFullscreen) return setFull(!full);
  needPicture();
  cam.video.webkitEnterFullscreen();
}

async function toggleSmallWindow() {
  const { video } = cam, open = cam.shownAs === 'picture-in-picture';
  if (!open) needPicture();
  if (video.webkitSetPresentationMode) video.webkitSetPresentationMode(open ? 'inline' : 'picture-in-picture');
  else if (open) await document.exitPictureInPicture();
  else await video.requestPictureInPicture();
}

function startSmallWindow() {
  const { video } = cam;
  $('pip').hidden = !video.webkitSetPresentationMode && !document.pictureInPictureEnabled;
  $('pip').onclick = () => toggleSmallWindow().catch(toastError);
  for (const type of ['webkitpresentationmodechanged', 'webkitendfullscreen', 'enterpictureinpicture', 'leavepictureinpicture']) {
    video.addEventListener(type, () => {
      $('pip').setAttribute('aria-pressed', cam.shownAs === 'picture-in-picture');
      if (cam.shownAs === 'inline') turned(); // an iPhone can keep the picture's full screen size
    });
  }
}

// Photo: what you see now, with the zoom and the brightness.
async function takePhoto() {
  const { video } = cam;
  needPicture();
  const { videoWidth: width, videoHeight: height } = video;
  const { offsetWidth: stageWidth, offsetHeight: stageHeight } = stage;
  const scale = Math.min(stageWidth / width, stageHeight / height) * view.zoom; // stage pixels per picture pixel
  const seen = (size, stageSize, shift) => {
    const from = Math.max(0, size / 2 - (stageSize / 2 + shift) / scale), to = Math.min(size, size / 2 + (stageSize / 2 - shift) / scale);
    return [Math.round(from), Math.round(to - from)];
  };
  const [x, w] = seen(width, stageWidth, view.x), [y, h] = seen(height, stageHeight, view.y);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const paint = canvas.getContext('2d');
  paint.drawImage(video, x, y, w, h, 0, 0, w, h);
  // The same as the brightness filter on the page, which Safari cannot use on a canvas.
  if (light > 1) {
    paint.globalCompositeOperation = 'lighter';
    paint.globalAlpha = light - 1;
    paint.drawImage(video, x, y, w, h, 0, 0, w, h);
  } else if (light < 1) {
    paint.globalAlpha = 1 - light;
    paint.fillRect(0, 0, w, h);
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('flash').animate({ opacity: [0.9, 0] }, { duration: 350, easing: 'ease-out' });
  const file = await new Promise((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error('Could not make the photo')), 'image/jpeg', 0.92));
  const now = new Date();
  const two = number => String(number).padStart(2, '0');
  URL.revokeObjectURL($('photo-image').src);
  $('photo-image').src = $('photo-save').href = URL.createObjectURL(file);
  $('photo-save').download = `cat-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.jpg`;
  openSheet($('photo-sheet'));
}

const KEYS = { p: 'photo', r: 'record', f: 'full', m: 'motion', z: 'zoom', b: 'bright', i: 'pip' };
const ARROWS = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };

export function startStage() {
  $('view-tools').hidden = $('dock').hidden = false;
  listenToFingers();
  $('zoom').onclick = () => zoomAt(view.zoom >= 4 ? 1 : view.zoom >= 2 ? 4 : 2, { x: 0, y: 0 });
  startLight();
  $('photo').onclick = () => takePhoto().catch(toastError);
  $('full').onclick = () => { try { toggleFull(); } catch (err) { toastError(err); } };
  startSmallWindow();
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) setFull(false); });
  sideways.addEventListener('change', turned);
  addEventListener('orientationchange', turned);
  // The video gets its size in pixels: with 100% an iPhone can keep the size from before the turn.
  new ResizeObserver(() => {
    cam.video.style.width = `${stage.clientWidth}px`;
    cam.video.style.height = `${stage.clientHeight}px`;
    setView(view.zoom, view.x, view.y);
  }).observe(stage);
  for (const type of ['pointermove', 'focusin', 'click']) {
    app.addEventListener(type, event => {
      // A tap on the picture shows or hides the buttons itself.
      if (type !== 'focusin' && event.target.closest('.stage') && !event.target.closest('button, input') && event.pointerType !== 'mouse') return;
      if (type !== 'click' || event.target.closest('button')) wake();
    });
  }
  addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat && !ARROWS[event.key]) return;
    if (event.target.matches('input:not(#light)') || document.querySelector('dialog[open]')) return;
    if (event.target === $('light') && ARROWS[event.key]) return; // the slider uses the arrows itself
    const button = KEYS[event.key.toLowerCase()];
    if (button) $(button).click();
    else if (event.key === 'Escape' && full) setFull(false);
    else if (ARROWS[event.key] && view.zoom > 1) {
      event.preventDefault();
      setView(view.zoom, view.x + ARROWS[event.key][0], view.y + ARROWS[event.key][1]);
    }
  });
  arrange();
}
