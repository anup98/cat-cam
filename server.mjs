// Travel mode: runs go2rtc (the program that can open the camera) only until the chosen moment, and never otherwise.
// Recording, motion detection and talking work only while travel mode is on.
//
// Run by nixos-config modules/cat-cam.nix. By hand, in this folder:
//   GO2RTC=$(which go2rtc) GO2RTC_CONFIG=./go2rtc.yaml FFMPEG=$(which ffmpeg) STATE_FILE=./until.json CLIPS_DIR=./clips node server.mjs
// Environment:
//   GO2RTC          path of the go2rtc program (required)
//   GO2RTC_CONFIG   its config file (required)
//   FFMPEG          path of the ffmpeg program (required)
//   STATE_FILE      where the end of travel mode and the motion switch are kept, so they survive a reboot (required; written by this server)
//   CLIPS_DIR       folder for the recordings (required; written by this server)
//   STREAM          ffmpeg arguments that open the camera stream, default "-rtsp_transport tcp -timeout 10000000 -i rtsp://127.0.0.1:8554/cat"
//   PORT            port on 127.0.0.1, default 1986
//   TALK_PORT       port of talk.mjs on 127.0.0.1, default 1987
//   TALK_URL        https address of the page, needed for the microphone; default none, which hides the Talk button
//   MOTION_SECONDS  length of a motion clip, and of each addition while something still moves, default 60
//   MANUAL_SECONDS  longest recording, by hand or of motion, default 3600
//   MOTION_SHARE    part of the picture that must change to count as motion, 0 to 1, default 0.01
//   KEEP_DAYS       older recordings are deleted, default 30
//   KEEP_GB         above this the oldest recordings are deleted, default 20
// Endpoints:
//   GET    /travel             {"until": "2026-12-24T18:00:00.000Z"} or {"until": null}
//   POST   /travel             {"until": "<ISO time>" or null}    turns travel mode on until then, or off
//   GET    /camera             {"motion": true, "recording": {"manual": "<ISO start>"}, "lastSaved": "...mp4" or null,
//                              "talkUrl": "https://..." or null, "motionSeconds": 60, "keepDays": 30}
//   POST   /motion             {"on": true}    looks for motion and records it
//   POST   /record             {"on": true}    starts or stops a recording
//   POST   /talk               raw sound for the speakers, see talk.mjs
//   GET    /recordings         [{"name": "...mp4", "bytes": 123}], newest first
//   GET    /recordings/<name>  the video
//   GET    /recordings/<name>.jpg  a still picture from it
//   DELETE /recordings/<name>  deletes it
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { CLIP_NAME, createRecorder } from './recorder.mjs';

const {
  GO2RTC, GO2RTC_CONFIG, FFMPEG, STATE_FILE, CLIPS_DIR, PORT = '1986', TALK_PORT = '1987', TALK_URL = null,
  STREAM = '-rtsp_transport tcp -timeout 10000000 -i rtsp://127.0.0.1:8554/cat',
  MOTION_SECONDS = '60', MANUAL_SECONDS = '3600', MOTION_SHARE = '0.01', KEEP_DAYS = '30', KEEP_GB = '20',
} = process.env;
if (!GO2RTC || !GO2RTC_CONFIG || !FFMPEG || !STATE_FILE || !CLIPS_DIR) {
  throw new Error('Set GO2RTC, GO2RTC_CONFIG, FFMPEG, STATE_FILE and CLIPS_DIR');
}
const MAX_DAYS = 90;
const MAX_SOUND = 64000;

// motion is missing in a file from before 1.3.0.
let { until, motion = false } = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : { until: null };
let camera = null;
const recorder = createRecorder({
  ffmpeg: FFMPEG, input: STREAM.split(' '), dir: CLIPS_DIR,
  limits: { motion: Number(MOTION_SECONDS), manual: Number(MANUAL_SECONDS) },
  motionShare: Number(MOTION_SHARE), keepDays: Number(KEEP_DAYS), keepBytes: Number(KEEP_GB) * 1e9,
});

function apply() {
  if (until && Date.parse(until) <= Date.now()) save({ until: null });
  if (until && !camera) {
    const child = spawn(GO2RTC, ['-config', GO2RTC_CONFIG], { stdio: 'inherit', detached: true });
    child.on('error', err => { throw err; });
    child.on('exit', code => {
      // Not stopped by us: exit too, and systemd starts everything again.
      if (camera === child) { console.error(`go2rtc exited (${code})`); shutDown(1); }
    });
    camera = child;
    console.log(`Travel mode on until ${until}`);
    recorder.watchMotion(motion);
  } else if (!until && camera) {
    const { pid } = camera;
    camera = null;
    process.kill(-pid, 'SIGKILL'); // the whole group, so ffmpeg lets go of the camera too
    console.log('Travel mode off');
    recorder.stop(); // saves what it has
  }
}

function save(change) {
  ({ until, motion } = { until, motion, ...change });
  writeFileSync(STATE_FILE, JSON.stringify({ until, motion }));
}

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readBody(req, max) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > max) throw new Refused(413, 'Too long');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function readJson(req) {
  const body = await readBody(req, 1000);
  let value;
  try { value = JSON.parse(body); } catch { throw new Refused(400, 'Not valid JSON'); }
  if (value === null || typeof value !== 'object') throw new Refused(400, 'Not a JSON object');
  return value;
}

async function readSwitch(req) {
  const { on } = await readJson(req);
  if (typeof on !== 'boolean') throw new Refused(400, 'Send {"on": true} or {"on": false}');
  if (!until) throw new Refused(409, 'Travel mode is off');
  return on;
}

async function setTravel(req) {
  let value = (await readJson(req)).until;
  if (value !== null) {
    const time = typeof value === 'string' ? Date.parse(value) : NaN;
    if (!(time > Date.now() && time < Date.now() + MAX_DAYS * 86400e3)) {
      throw new Refused(400, `Pick a time in the next ${MAX_DAYS} days`);
    }
    value = new Date(time).toISOString();
  }
  save({ until: value });
  apply();
  return { until };
}

async function talk(req) {
  const sound = await readBody(req, MAX_SOUND);
  if (!until) throw new Refused(409, 'Travel mode is off');
  let answer;
  try {
    answer = await fetch(`http://127.0.0.1:${TALK_PORT}/`, { method: 'POST', body: sound });
  } catch (err) {
    console.error('talk:', err.cause ?? err);
    throw new Refused(502, 'The speakers on serverpc do not answer');
  }
  if (!answer.ok) throw new Refused(502, `The speakers on serverpc answered ${answer.status}`);
  return {};
}

/** Sends a clip or its picture. iPhones play video only from a server that can send a part of the file. */
function sendFile(req, res, path, type, cache) {
  const { size } = statSync(path);
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0, end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end); }
    else start = Math.max(0, size - Number(range[2])); // "bytes=-500": the last 500
    if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
  } else res.writeHead(200, { ...headers, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  pipeline(createReadStream(path, { start, end }), res, err => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('clip:', err); // closing the player early is normal
  });
}

const routes = {
  'GET /travel': () => ({ until }),
  'POST /travel': setTravel,
  'GET /camera': () => ({
    ...recorder.state(), talkUrl: TALK_URL, motionSeconds: Number(MOTION_SECONDS), keepDays: Number(KEEP_DAYS),
  }),
  'POST /motion': async req => {
    save({ motion: await readSwitch(req) });
    recorder.watchMotion(motion);
    return recorder.state();
  },
  'POST /record': async req => { recorder.record(await readSwitch(req)); return recorder.state(); },
  'POST /talk': talk,
  'GET /recordings': () => recorder.list(),
};

async function handle(req, res) {
  // Another website open on the same phone must not be able to switch the camera on.
  const { origin, host } = req.headers;
  if (!['GET', 'HEAD'].includes(req.method) && origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new Refused(403, 'Wrong origin');
  }
  const route = routes[`${req.method} ${req.url}`];
  if (route) return reply(res, 200, await route(req));

  if (req.url.startsWith('/recordings/')) {
    const file = req.url.slice('/recordings/'.length);
    const name = file.replace(/\.jpg$/, '');
    if (!CLIP_NAME.test(name) || !existsSync(recorder.path(name))) throw new Refused(404, 'No such recording');
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (isRead && file !== name) return sendFile(req, res, await recorder.picture(name), 'image/jpeg', 'private, max-age=604800');
    if (isRead) return sendFile(req, res, recorder.path(name), 'video/mp4', 'no-store');
    if (req.method === 'DELETE' && file === name) { recorder.remove(name); return reply(res, 200, {}); }
  }
  throw Object.keys(routes).some(key => key.endsWith(` ${req.url}`))
    ? new Refused(405, 'Wrong method') : new Refused(404, 'Not found');
}

const server = createServer((req, res) => {
  handle(req, res).catch(err => {
    if (!(err instanceof Refused)) console.error(err);
    if (res.headersSent) return res.destroy();
    reply(res, err.status ?? 500, { error: err.status ? err.message : 'Something broke, see the log on serverpc' });
  });
});

let ending = false;
async function shutDown(code) {
  if (ending) return;
  ending = true;
  await recorder.stop();
  process.exit(code);
}
process.on('exit', () => { if (camera) process.kill(-camera.pid, 'SIGKILL'); });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => shutDown(0));

apply();
setInterval(() => { if (!ending) apply(); }, 1000);
server.listen(Number(PORT), '127.0.0.1');
