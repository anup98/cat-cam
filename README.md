# cat-cam

One web page that shows a USB webcam live: <http://serverpc:1984>, over Tailscale or on serverpc itself. It can record, by hand or on motion. No login.
Off unless travel mode is on, which only serverpc itself can change (<http://localhost:1984>).

| Piece | Where |
|---|---|
| Page and release notes | `public/` here: `main.js` starts everything, `player.js` live picture, `stage.js` zoom, photo, full screen and picture in picture, `clips.js` recordings, `measure.js` test mode at <http://serverpc/cat/?test> (how to read it: top of the file), `ui.js` shared helpers |
| Travel mode: runs go2rtc until the chosen moment | `server.mjs` here (settings at the top of the file) |
| Recordings, their still pictures and motion detection | `recorder.mjs` here |
| Your voice on the speakers | Not switched on yet, needs https (`TALK_URL` in `server.mjs`). `talk.mjs` here, to run as a user service; `public/talk.js` and `public/mic.js` in the browser |
| Camera settings, web server, firewall, message on the TV | nixos-config `modules/cat-cam.nix` (this repo is its `cat-cam` flake input) |
| Player | `video-rtc.js` from go2rtc, added to the page at build time |

go2rtc listens on localhost only. Caddy serves the page, passes `/travel`, `/camera`, `/motion`, `/record` and `/recordings` to `server.mjs` and forwards `/ws` with the stream name fixed, because go2rtc
itself opens any source address a visitor sends.

Test: `node --test` in this folder (about a minute, needs ffmpeg).

Deploy: commit here, then in `/vault/projects/server-admin/workspace/nixos-config` run `nix flake update cat-cam` and rebuild.
