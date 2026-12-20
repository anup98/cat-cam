# cat-cam

One web page that shows a USB webcam live: <http://serverpc:1984>, on the home LAN and over Tailscale. No sound, no recording, no login.

| Piece | Where |
|---|---|
| Page and release notes | `public/` here |
| Camera, stream, web server, firewall | nixos-config `modules/cat-cam.nix` (this repo is its `cat-cam` flake input) |
| Player | `video-rtc.js` from go2rtc, added to the page at build time |

go2rtc listens on localhost only. Caddy serves the page and forwards `/ws` with the stream name fixed, because go2rtc
itself opens any source address a visitor sends.

Test: `node --test` in this folder.

Deploy: commit here, then in `/data/server-admin/workspace/nixos-config` run `nix flake update cat-cam` and rebuild.
