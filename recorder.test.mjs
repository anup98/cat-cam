// Recording, motion, clips and talking, with a made-up video instead of a camera. Needs ffmpeg with x264.
// Run in this folder: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { changedShare, createRecorder } from './recorder.mjs';

const dir = mkdtempSync(join(tmpdir(), 'cat-cam-rec-'));
const BASE = 'http://127.0.0.1:21996';
const ffmpeg = process.env.FFMPEG ?? execFileSync('/usr/bin/env', ['which', 'ffmpeg'], { encoding: 'utf8' }).trim();
const waitFor = async (check, what, seconds = 30) => {
  for (let i = 0; i < seconds * 10; i++) { if (await check()) return; await sleep(100); }
  assert.fail(what);
};
/** 60 seconds of a grey room with camera noise; with a "cat" that walks through from second 14 until `leaves`, or without. */
const makeVideo = (name, leaves = 0) => {
  const path = join(dir, name);
  const walk = `[0][1]overlay=x='if(between(t,14,${leaves}),mod((t-14)*200,1280),-200)':y=400`;
  execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=gray:s=1280x720:r=15,noise=alls=12:allf=t',
    '-f', 'lavfi', '-i', 'color=black:s=160x120:r=15', '-filter_complex', walk, '-t', '60',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', path]);
  return path;
};
const seconds = path => Number(/Duration: 00:(\d\d):/.exec(spawnInfo(path))[1]) * 60 + Number(/Duration: 00:\d\d:(\d\d)/.exec(spawnInfo(path))[1]);
const spawnInfo = path => { try { execFileSync(ffmpeg, ['-i', path], { stdio: 'pipe' }); } catch (err) { return err.stderr.toString(); } };
const make = (video, clips, extra = {}) => createRecorder({
  ffmpeg, input: ['-re', '-i', video], dir: join(dir, clips), limits: { motion: 6, manual: 3600 },
  motionShare: 0.01, keepDays: 30, keepBytes: 1e9, ...extra,
});
const still = makeVideo('still.ts');
const passing = makeVideo('passing.ts', 15);
const moving = makeVideo('moving.ts', 60);
test.after(() => rmSync(dir, { recursive: true }));

test('counts changed pixels, not noise', () => {
  assert.equal(changedShare(Buffer.from([10, 10, 10, 10]), Buffer.from([20, 0, 10, 200])), 0.25);
});

test('motion makes a clip that starts before the motion; a still room makes none', async () => {
  const quiet = make(still, 'quiet');
  const busy = make(passing, 'busy', { limits: { motion: 16, manual: 3600 } });
  quiet.watchMotion(true);
  busy.watchMotion(true);
  await sleep(12000);
  assert.deepEqual(busy.state().recording, {}, 'nothing moved yet');
  await waitFor(() => busy.list().length, 'no motion clip');
  assert.deepEqual(quiet.list(), []);
  assert.deepEqual(quiet.state().recording, {});
  await Promise.all([quiet.stop(), busy.stop()]);
  const [{ name }] = busy.list().slice(-1);
  assert.match(name, /_motion_/);
  const length = seconds(busy.path(name));
  assert.ok(length >= 24 && length <= 32, `16 s plus about 10 s before, got ${length}`);
  assert.deepEqual(readdirSync(join(dir, 'busy', 'buffer')), [], 'no pieces left behind');
});

test('a motion clip gets longer while something moves, up to the longest clip', async () => {
  const recorder = make(moving, 'longer', { limits: { motion: 6, manual: 18 } });
  recorder.watchMotion(true);
  await waitFor(() => recorder.list().length, 'no motion clip', 50);
  await recorder.stop();
  const length = seconds(recorder.path(recorder.list().at(-1).name));
  assert.ok(length >= 26 && length <= 34, `3 times 6 s plus about 10 s before, got ${length}`);
});

test('a recording by hand can be stopped, and one in progress is saved when everything stops', async () => {
  const recorder = make(still, 'manual');
  recorder.record(true);
  await sleep(6000);
  recorder.record(false);
  await waitFor(() => recorder.list().length === 1, 'not saved');
  recorder.record(true);
  await sleep(4000);
  await recorder.stop();
  assert.equal(recorder.list().length, 2);
  assert.deepEqual(readdirSync(join(dir, 'manual', 'buffer')), []);
});

test('old clips and clips over the limit are deleted, other files are left alone', () => {
  const recorder = make(still, 'clean');
  const names = ['2026-01-03T00-00-00Z_manual_5s.mp4', '2026-01-02T00-00-00Z_motion_5s.mp4', '2026-01-01T00-00-00Z_motion_5s.mp4'];
  for (const name of [...names, 'other.mp4']) writeFileSync(recorder.path(name), Buffer.alloc(100));
  make(still, 'clean', { keepBytes: 250 });
  assert.deepEqual(recorder.list().map(({ name }) => name), names.slice(0, 2));
  utimesSync(recorder.path(names[1]), 0, 0);
  for (const name of names.slice(0, 2)) writeFileSync(recorder.path(`${name}.jpg`), '');
  make(still, 'clean');
  assert.deepEqual(recorder.list().map(({ name }) => name), names.slice(0, 1));
  assert.ok(existsSync(recorder.path('other.mp4')));
  assert.deepEqual(names.slice(0, 2).map(name => existsSync(recorder.path(`${name}.jpg`))), [true, false], 'the picture goes with its clip');
});

test('the server: only in travel mode, plays parts of a clip, passes sound on', async t => {
  const fake = join(dir, 'go2rtc');
  const heard = join(dir, 'heard');
  const player = join(dir, 'player');
  writeFileSync(fake, '#!/bin/sh\nexec sleep 100\n');
  writeFileSync(player, `#!/bin/sh\ncat > ${heard}\n`);
  for (const path of [fake, player]) chmodSync(path, 0o755);
  const run = (file, env) => spawn(process.execPath, [new URL(file, import.meta.url).pathname], { stdio: 'inherit', env: { ...process.env, ...env } });
  const server = run('server.mjs', {
    GO2RTC: fake, GO2RTC_CONFIG: 'x', FFMPEG: ffmpeg, STREAM: `-re -i ${still}`, STATE_FILE: join(dir, 'until.json'),
    CLIPS_DIR: join(dir, 'served'), PORT: '21996', TALK_PORT: '21997',
  });
  let talker;
  t.after(() => { server.kill('SIGKILL'); talker?.kill(); });
  const post = (path, body, headers = {}) => fetch(BASE + path, { method: 'POST', body: body instanceof Buffer ? body : JSON.stringify(body), headers });
  await waitFor(() => fetch(`${BASE}/travel`).then(() => true, () => false), 'server did not start');

  for (const path of ['/record', '/motion']) assert.equal((await post(path, { on: true })).status, 409, `${path} outside travel mode`);
  assert.equal((await post('/talk', Buffer.alloc(10))).status, 409);

  await post('/travel', { until: new Date(Date.now() + 600e3).toISOString() });
  assert.equal((await post('/record', { on: true }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/record', { on: 'yes' })).status, 400);
  assert.equal((await post('/record', null)).status, 400);
  assert.equal((await post('/record', { on: true }, { Origin: 'https://127.0.0.1:21996' })).status, 200);
  await sleep(6000);
  assert.ok((await (await fetch(`${BASE}/camera`)).json()).recording.manual);
  await post('/record', { on: false });
  let clips = [];
  await waitFor(async () => (clips = await (await fetch(`${BASE}/recordings`)).json()).length, 'no clip');

  const url = `${BASE}/recordings/${clips[0].name}`;
  const whole = Buffer.from(await (await fetch(url)).arrayBuffer());
  assert.equal(whole.length, clips[0].bytes);
  for (const [range, from, to] of [['bytes=0-1', 0, 2], ['bytes=100-', 100, undefined], ['bytes=-50', -50, undefined]]) {
    const part = await fetch(url, { headers: { Range: range } });
    assert.equal(part.status, 206);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), whole.subarray(from, to));
  }
  assert.equal((await fetch(url, { headers: { Range: `bytes=${whole.length}-` } })).status, 416);
  for (const bad of ['..%2funtil.json', 'buffer', 'x.mp4']) assert.equal((await fetch(`${BASE}/recordings/${bad}`)).status, 404);
  assert.equal((await (await fetch(`${BASE}/camera`)).json()).lastSaved, clips[0].name);
  for (const picture of await Promise.all([fetch(`${url}.jpg`), fetch(`${url}.jpg`)])) {
    assert.equal(picture.status, 200);
    assert.deepEqual([...Buffer.from(await picture.arrayBuffer()).subarray(0, 2)], [0xff, 0xd8], 'a JPEG');
  }
  assert.equal((await fetch(`${BASE}/recordings`).then(res => res.json())).length, 1, 'the picture is not in the list');
  assert.equal((await fetch(`${url}.jpg`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${url}.jpg`)).status, 404);
  assert.deepEqual(readdirSync(join(dir, 'served')), ['buffer'], 'clip and picture are gone');
  assert.equal((await fetch(url)).status, 404);

  assert.equal((await post('/talk', Buffer.alloc(10))).status, 502, 'says so when the speakers are not there');
  talker = run('talk.mjs', { PLAYER: player, TALK_PORT: '21997' });
  await waitFor(async () => (await post('/talk', Buffer.from('one'))).status === 200, 'talk did not start');
  await post('/talk', Buffer.from('two'));
  await waitFor(() => existsSync(heard) && readFileSync(heard, 'utf8').endsWith('onetwo'), 'sound did not reach the player');
  assert.equal((await post('/talk', Buffer.alloc(64001))).status, 413);

  await post('/record', { on: true });
  await sleep(5000);
  const ended = new Promise(done => server.on('exit', done));
  server.kill();
  assert.equal(await ended, 0);
  assert.equal(readdirSync(join(dir, 'served')).filter(name => name.endsWith('.mp4')).length, 1, 'saved when the service stops');
});
