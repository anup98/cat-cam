# cat-cam

One web page that shows a USB webcam live: <http://serverpc:1984>, over Tailscale or on serverpc itself. No sound, no recording, no login.
Off unless travel mode is on, which only serverpc itself can change (<http://localhost:1984>).

| Piece | Where |
|---|---|
| Page and release notes | `public/` here |
| Travel mode: runs go2rtc until the chosen moment | `server.mjs` here (settings at the top of the file) |
| Camera settings, web server, firewall, message on the TV | nixos-config `modules/cat-cam.nix` (this repo is its `cat-cam` flake input) |
| Player | `video-rtc.js` from go2rtc, added to the page at build time |

go2rtc listens on localhost only. Caddy serves the page, passes `/travel` to `server.mjs` and forwards `/ws` with the stream name fixed, because go2rtc
itself opens any source address a visitor sends.

Test: `node --test` in this folder.

Deploy: commit here, then in `/vault/projects/server-admin/workspace/nixos-config` run `nix flake update cat-cam` and rebuild.
