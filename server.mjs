// Travel mode: runs go2rtc (the program that can open the camera) only until the chosen moment, and never otherwise.
//
// Run by nixos-config modules/cat-cam.nix. By hand, in this folder:
//   GO2RTC=$(which go2rtc) GO2RTC_CONFIG=./go2rtc.yaml STATE_FILE=./until.json node server.mjs
// Environment:
//   GO2RTC         path of the go2rtc program (required)
//   GO2RTC_CONFIG  its config file (required)
//   STATE_FILE     where the end of travel mode is kept, so it survives a reboot (required; written by this server)
//   PORT           port on 127.0.0.1, default 1986
// Endpoint:
//   GET  /travel                                     {"until": "2026-12-24T18:00:00.000Z"} or {"until": null}
//   POST /travel  {"until": "<ISO time>" or null}    turns travel mode on until then, or off
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const { GO2RTC, GO2RTC_CONFIG, STATE_FILE, PORT = '1986' } = process.env;
if (!GO2RTC || !GO2RTC_CONFIG || !STATE_FILE) throw new Error('Set GO2RTC, GO2RTC_CONFIG and STATE_FILE');
const MAX_DAYS = 90;

let until = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')).until : null;
let camera = null;

function apply() {
  if (until && Date.parse(until) <= Date.now()) save(null);
  if (until && !camera) {
    const child = spawn(GO2RTC, ['-config', GO2RTC_CONFIG], { stdio: 'inherit', detached: true });
    child.on('error', err => { throw err; });
    child.on('exit', code => {
      // Not stopped by us: exit too, and systemd starts everything again.
      if (camera === child) { console.error(`go2rtc exited (${code})`); process.exit(1); }
    });
    camera = child;
    console.log(`Travel mode on until ${until}`);
  } else if (!until && camera) {
    const { pid } = camera;
    camera = null;
    process.kill(-pid, 'SIGKILL'); // the whole group, so ffmpeg lets go of the camera too
    console.log('Travel mode off');
  }
}

function save(value) {
  until = value;
  writeFileSync(STATE_FILE, JSON.stringify({ until }));
}

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  if (req.url !== '/travel') return reply(res, 404, { error: 'Not found' });
  if (req.method === 'GET') return reply(res, 200, { until });
  if (req.method !== 'POST') return reply(res, 405, { error: 'Use GET or POST' });
  // Another website open on the same phone must not be able to switch the camera on.
  const { origin, host } = req.headers;
  if (origin && origin !== `http://${host}`) return reply(res, 403, { error: 'Wrong origin' });

  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1000) return reply(res, 413, { error: 'Too long' });
  }
  let value;
  try { value = JSON.parse(body).until; } catch { return reply(res, 400, { error: 'Not valid JSON' }); }
  if (value !== null) {
    const time = typeof value === 'string' ? Date.parse(value) : NaN;
    if (!(time > Date.now() && time < Date.now() + MAX_DAYS * 86400e3)) {
      return reply(res, 400, { error: `Pick a time in the next ${MAX_DAYS} days` });
    }
    value = new Date(time).toISOString();
  }
  save(value);
  apply();
  reply(res, 200, { until });
});

process.on('exit', () => { if (camera) process.kill(-camera.pid, 'SIGKILL'); });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));

apply();
setInterval(apply, 1000);
server.listen(Number(PORT), '127.0.0.1');
