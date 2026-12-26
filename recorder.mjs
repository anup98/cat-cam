// Records clips from the camera stream, on request or when something moves. Used by server.mjs.
//
// One ffmpeg reads the stream while it is needed. It writes the video in short pieces, and sends small grey pictures here
// to look for motion. The last pieces are always kept, so a clip starts a few seconds before the motion.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const WIDTH = 160, HEIGHT = 90, FPS = 4;
const PRE_ROLL_S = 10;
const WARM_UP_S = 3; // a webcam adjusts its brightness when it starts, which looks like motion
const STILL_MOVING_MS = 10_000; // movement this recently makes a motion clip longer; a cat stops now and then
const RETRY_MS = 5000;
const PIXEL_CHANGE = 25; // of 255; below this is camera noise
export const CLIP_NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ_(manual|motion)_\d+s\.mp4$/;

/** Share of the picture (0 to 1) that differs between two grey pictures. */
export function changedShare(before, after) {
  let changed = 0;
  for (let i = 0; i < after.length; i++) if (Math.abs(after[i] - before[i]) > PIXEL_CHANGE) changed++;
  return changed / after.length;
}

/**
 * input: ffmpeg arguments that open an H.264 stream.
 * limits: seconds per clip. A motion clip gets another limits.motion while something still moves, up to limits.manual.
 */
export function createRecorder({ ffmpeg, input, dir, limits, motionShare, keepDays, keepBytes }) {
  const buffer = join(dir, 'buffer');
  rmSync(buffer, { recursive: true, force: true }); // pieces left by a crash
  mkdirSync(buffer, { recursive: true });

  let watching = false; // look for motion
  let child = null;
  let retry = null;
  let run = 0;
  let recent = []; // finished pieces, newest last: { path, seconds }
  let movedAt = 0; // when something last moved
  const clips = new Map(); // reason -> { startedAt, seconds, until, pieces, stopping }; it ends at `until` seconds
  const saving = new Set();
  let lastSaved = null; // name of the newest clip saved since this program started
  let pictures = Promise.resolve(); // the still pictures are made one after the other

  const wanted = () => watching || clips.size > 0;

  function update() {
    if (wanted() && !child && !retry) start();
    else if (!wanted() && child) child.kill('SIGINT'); // ffmpeg finishes the last piece and exits
  }

  function start() {
    const prefix = `${++run}-`;
    const process_ = spawn(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', ...input,
      '-map', '0:v', '-c', 'copy', '-f', 'segment', '-segment_time', '2', '-segment_format', 'mpegts', '-reset_timestamps', '1',
      '-segment_list', 'pipe:3', '-segment_list_type', 'csv', join(buffer, `${prefix}%d.ts`),
      '-map', '0:v', '-vf', `fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`, '-f', 'rawvideo', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'inherit', 'pipe'] });
    child = process_;
    process_.on('error', err => { throw err; });
    process_.stdout.on('data', motionDetector());
    createInterface({ input: process_.stdio[3] }).on('line', line => {
      const [name, from, to] = line.split(',');
      addPiece({ path: join(buffer, name), seconds: Number(to) - Number(from) });
    });
    process_.on('close', code => {
      child = null;
      const lost = wanted();
      // Whatever was being recorded ends here: the next pieces come after a gap.
      for (const reason of [...clips.keys()]) finish(reason);
      drop(recent.splice(0));
      if (!lost) return;
      console.error(`Recording stopped (ffmpeg ${code}), trying again`);
      retry = setTimeout(() => { retry = null; update(); }, RETRY_MS);
    });
  }

  function motionDetector() {
    const size = WIDTH * HEIGHT;
    let rest = Buffer.alloc(0);
    let seen = 0;
    let moving = 0;
    const last = []; // the pictures of the past second, so slow movement counts too
    return data => {
      rest = Buffer.concat([rest, data]);
      for (; rest.length >= size; rest = rest.subarray(size)) {
        const picture = Buffer.from(rest.subarray(0, size));
        last.push(picture);
        if (++seen <= WARM_UP_S * FPS || last.length <= FPS) { if (last.length > FPS) last.shift(); continue; }
        moving = changedShare(last.shift(), picture) >= motionShare ? moving + 1 : 0;
        // Twice in a row: one bad picture is not motion.
        if (moving < 2) continue;
        movedAt = Date.now();
        if (watching && !clips.has('motion')) begin('motion');
      }
    };
  }

  function begin(reason) {
    clips.set(reason, { startedAt: new Date(), seconds: 0, until: limits[reason], pieces: [...recent], stopping: false });
    console.log(`Recording (${reason})`);
  }

  function addPiece(piece) {
    recent.push(piece);
    for (const [reason, clip] of clips) {
      clip.pieces.push(piece);
      clip.seconds += piece.seconds;
      if (reason === 'motion' && clip.seconds >= clip.until && Date.now() - movedAt < STILL_MOVING_MS) {
        clip.until = Math.min(clip.until + limits.motion, limits.manual);
      }
      if (clip.stopping || clip.seconds >= clip.until) finish(reason);
    }
    let kept = recent.reduce((sum, { seconds }) => sum + seconds, 0);
    while (recent.length && kept - recent[0].seconds >= PRE_ROLL_S) {
      kept -= recent[0].seconds;
      drop([recent.shift()]);
    }
    update();
  }

  /** Deletes pieces that nothing needs anymore. */
  function drop(pieces) {
    const used = new Set([...recent, ...[...clips.values(), ...saving].flatMap(clip => clip.pieces)]);
    for (const piece of pieces) if (!used.has(piece)) rmSync(piece.path, { force: true });
  }

  function finish(reason) {
    const clip = clips.get(reason);
    clips.delete(reason);
    if (!clip.pieces.length) return;
    saving.add(clip);
    clip.saved = save(clip, reason)
      .catch(err => console.error(`Could not save a ${reason} clip: ${err.message}`))
      .finally(() => { saving.delete(clip); drop(clip.pieces); });
  }

  function convert(args) {
    return new Promise((done, fail) => {
      spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
        .on('error', fail)
        .on('close', code => code === 0 ? done() : fail(new Error(`ffmpeg ${code}`)));
    });
  }

  async function save(clip, reason) {
    const total = Math.round(clip.pieces.reduce((sum, { seconds }) => sum + seconds, 0));
    const name = `${clip.startedAt.toISOString().slice(0, 19).replaceAll(':', '-')}Z_${reason}_${total}s.mp4`;
    const list = join(buffer, `${name}.txt`);
    const part = join(buffer, name);
    writeFileSync(list, clip.pieces.map(({ path }) => `file '${path}'\n`).join(''));
    try {
      await convert(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', '-y', part]);
      renameSync(part, join(dir, name));
    } finally {
      rmSync(list, { force: true });
      rmSync(part, { force: true });
    }
    lastSaved = name;
    console.log(`Saved ${name}`);
    clean();
  }

  /** All clips, newest first. */
  function list() {
    return readdirSync(dir).filter(name => CLIP_NAME.test(name)).sort().reverse()
      .map(name => ({ name, bytes: statSync(join(dir, name)).size }));
  }

  const picturePath = name => join(dir, `${name}.jpg`);

  /** Path of a small still picture of a clip, made when it is first asked for. */
  function picture(name) {
    const made = pictures.then(async () => {
      if (existsSync(picturePath(name))) return picturePath(name);
      const seconds = Number(/_(\d+)s\.mp4$/.exec(name)[1]);
      const part = join(buffer, `${name}.jpg`);
      try {
        // The motion in a motion clip starts after the pre-roll.
        await convert(['-ss', String(Math.min(PRE_ROLL_S, seconds / 2)), '-i', join(dir, name),
          '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-y', part]);
        if (existsSync(join(dir, name))) renameSync(part, picturePath(name)); // not deleted meanwhile
      } finally {
        rmSync(part, { force: true });
      }
      return picturePath(name);
    });
    pictures = made.catch(() => {}); // the one who asked gets the error; the next picture is still made
    return made;
  }

  function remove(name) {
    rmSync(join(dir, name));
    rmSync(picturePath(name), { force: true });
  }

  /** Deletes clips that are too old, then the oldest ones while all clips together are too big. */
  function clean() {
    let total = 0;
    for (const { name, bytes } of list()) {
      total += bytes;
      const age = Date.now() - statSync(join(dir, name)).mtimeMs;
      if (total <= keepBytes && age <= keepDays * 86400e3) continue;
      remove(name);
      console.log(`Deleted ${name} (too old or no room)`);
    }
  }
  clean();
  setInterval(clean, 3600e3).unref();

  return {
    list,
    path: name => join(dir, name),
    picture,
    remove,
    state: () => ({
      motion: watching,
      lastSaved,
      recording: Object.fromEntries([...clips].map(([reason, clip]) => [reason, clip.startedAt.toISOString()])),
    }),
    watchMotion(on) {
      watching = on;
      if (!on && clips.has('motion')) clips.get('motion').stopping = true;
      update();
    },
    /** Starts or stops a clip by hand. Stopping takes up to a few seconds: the piece being written is finished first. */
    record(on) {
      const clip = clips.get('manual');
      if (on && !clip) begin('manual');
      else if (on) clip.stopping = false;
      else if (clip) clip.stopping = true;
      update();
    },
    /** Ends everything and waits until the clips are saved. */
    async stop() {
      watching = false;
      clearTimeout(retry);
      retry = null;
      if (child) {
        const closed = new Promise(done => child.on('close', done));
        for (const clip of clips.values()) clip.stopping = true;
        child.kill('SIGINT');
        await closed;
      } else clips.clear();
      await Promise.all([...saving].map(clip => clip.saved));
    },
  };
}
