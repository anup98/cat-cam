// Test mode, only at http://serverpc/cat/?test: after every turn or size change, writes the page's sizes and errors to
// Caddy's access log, to find layout bugs that only a real phone shows. Never sends the picture.
//
// Read it on serverpc (time and measurements, one line each):
//   sudo jq -r 'select(.request.uri|contains("?measured="))|[(.ts|strflocaltime("%H:%M:%S")),(.request.uri|split("?measured=")[1]|@urid)]|@tsv' "/var/log/caddy/access-http:__:1984.log"
import { cam } from './player.js';
import { $, toast, toastError } from './ui.js';

const LATER_MS = [0, 200, 1200]; // before, during and after the redraws in stage.js
const box = el => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return [left, top, width, height].map(Math.round).join(',');
};

async function send(why, extra) {
  const { video } = cam, seen = visualViewport;
  const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const sizes = {
    why, ...extra,
    window: `${innerWidth}x${innerHeight}`, root: `${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`,
    seen: [seen.width, seen.height, seen.offsetLeft, seen.offsetTop, seen.pageTop, seen.scale].map(Math.round).join(','),
    angle: screen.orientation?.angle, scroll: scrollY, look: $('app').className,
    app: box($('app')), stage: box($('stage')), player: box(cam), video: box(video), dock: box($('dock')),
    picture: `${video.videoWidth}x${video.videoHeight}`, time: Math.round(video.currentTime * 10) / 10, paused: video.paused, shown: cam.shownAs, hidden: document.hidden,
    middle: middle && (middle.id || middle.localName),
  };
  const response = await fetch(`icon.svg?measured=${encodeURIComponent(JSON.stringify(sizes))}`, { method: 'HEAD', cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not send the measurements: ${response.status}`);
}

let waiting = [];
function measure(why) {
  waiting.forEach(clearTimeout);
  waiting = LATER_MS.map(ms => setTimeout(() => send(`${why}+${ms}`).catch(toastError), ms));
}

export function startMeasuring() {
  const sendError = text => send('error', { error: String(text).slice(0, 300) }).catch(toastError);
  addEventListener('error', event => sendError(event.message));
  addEventListener('unhandledrejection', event => sendError(event.reason));
  addEventListener('orientationchange', () => measure('turn'));
  addEventListener('resize', () => measure('resize'));
  visualViewport.addEventListener('resize', () => measure('seen'));
  $('full').addEventListener('click', () => measure('full'));
  for (const type of ['webkitpresentationmodechanged', 'webkitendfullscreen']) cam.video.addEventListener(type, () => measure(type));
  // Shows whether the picture goes on in picture in picture after leaving Safari.
  setInterval(() => { if (cam.shownAs === 'picture-in-picture') send('small window').catch(toastError); }, 5000);
  setTimeout(() => measure('start'), 3000); // the picture is there by then
  toast('Test mode: sizes and errors go to serverpc.');
}
