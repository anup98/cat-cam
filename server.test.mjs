// Travel mode against a stand-in for go2rtc. Run in this folder: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const URL = 'http://127.0.0.1:21986/travel';
const dir = mkdtempSync(join(tmpdir(), 'cat-cam-'));
const pidFile = join(dir, 'pid');
const stateFile = join(dir, 'until.json');
const fake = join(dir, 'go2rtc');
// Starts a child like go2rtc starts ffmpeg, and records the child's pid.
writeFileSync(fake, `#!/bin/sh\nsleep 100 &\necho $! > ${pidFile}\nwait\n`);
chmodSync(fake, 0o755);

const running = () => {
  if (!existsSync(pidFile)) return false;
  // A killed child can stay a zombie (Z) where nothing reaps it; it no longer holds anything open.
  try { return !/\) Z /.test(readFileSync(`/proc/${readFileSync(pidFile, 'utf8').trim()}/stat`, 'utf8')); } catch { return false; }
};
const waitFor = async (check, what) => {
  for (let i = 0; i < 50; i++) { if (await check()) return; await sleep(100); }
  assert.fail(what);
};
const start = async () => {
  const child = spawn(process.execPath, [new globalThis.URL('server.mjs', import.meta.url).pathname], {
    stdio: 'inherit', env: { ...process.env, GO2RTC: fake, GO2RTC_CONFIG: 'x', FFMPEG: '/nonexistent', CLIPS_DIR: join(dir, 'clips'), STATE_FILE: stateFile, PORT: '21986' },
  });
  await waitFor(() => fetch(URL).then(() => true, () => false), 'server did not start');
  return child;
};
const stop = child => new Promise(done => { child.on('exit', done); child.kill(); });
const post = (until, headers = {}) => fetch(URL, { method: 'POST', headers, body: JSON.stringify({ until }) });
const inMs = ms => new Date(Date.now() + ms).toISOString();

test('the camera program runs only in travel mode', async t => {
  let server = await start();
  t.after(async () => { await stop(server); rmSync(dir, { recursive: true }); });

  assert.deepEqual(await (await fetch(URL)).json(), { until: null });
  assert.equal(running(), false, 'off at first');

  for (const bad of [inMs(-1000), inMs(91 * 86400e3), 'soon', 5, undefined]) assert.equal((await post(bad)).status, 400);
  assert.equal((await post(inMs(60000), { Origin: 'http://evil.example' })).status, 403);
  assert.equal(running(), false, 'refused requests leave it off');

  assert.equal((await post(inMs(60000), { Origin: 'http://127.0.0.1:21986' })).status, 200);
  await waitFor(running, 'did not turn on');
  await stop(server);
  await waitFor(() => !running(), 'kept running after the server stopped');
  rmSync(pidFile);
  server = await start();
  await waitFor(running, 'did not come back after a restart');

  assert.equal((await post(null)).status, 200);
  await waitFor(() => !running(), 'did not turn off');

  rmSync(pidFile);
  await post(inMs(1500));
  await waitFor(running, 'did not turn on again');
  await waitFor(() => !running(), 'did not turn off at the chosen time');
  assert.deepEqual(await (await fetch(URL)).json(), { until: null });
});
