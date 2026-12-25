// Plays your voice from the page on this PC's speakers. Its own program, because sound belongs to the desktop user.
//
// Run by nixos-config modules/cat-cam.nix as a user service. By hand, in this folder:
//   PLAYER='pw-cat --playback --raw --rate 16000 --channels 1 --format s16 -' node talk.mjs
// Environment:
//   PLAYER     command that plays raw sound from stdin: 16-bit, 16000 Hz, mono (required; split at spaces)
//   TALK_PORT  port on 127.0.0.1, default 1987
// Endpoint:
//   POST /   a piece of raw sound. The player stops 2 seconds after the last piece.
// Changes nothing on disk. Only server.mjs talks to it, and it checks travel mode.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

const { PLAYER, TALK_PORT = '1987' } = process.env;
if (!PLAYER) throw new Error('Set PLAYER');
const [command, ...args] = PLAYER.split(' ');
const MAX_BYTES = 64000; // 2 seconds
let player = null;
let idle;

function play(sound) {
  if (!player) {
    const child = spawn(command, args, { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', err => { throw err; });
    child.stdin.on('error', err => console.error(`Player: ${err.message}`)); // it closed; 'exit' follows
    child.on('exit', code => {
      if (code) console.error(`Player exited (${code})`);
      if (player === child) player = null;
    });
    player = child;
  }
  player.stdin.write(sound);
  clearTimeout(idle);
  idle = setTimeout(() => { player?.stdin.end(); player = null; }, 2000);
}

createServer(async (req, res) => {
  if (req.method !== 'POST') return res.writeHead(405).end();
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BYTES) return res.writeHead(413).end();
    parts.push(part);
  }
  play(Buffer.concat(parts));
  res.writeHead(204).end();
}).listen(Number(TALK_PORT), '127.0.0.1');
