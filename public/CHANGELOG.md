## 1.2.0 · 2026-12-19 · Watch only from outside

### Features
- Travel mode can be changed only on serverpc itself, at http://localhost:1984. Every other device can watch while it is on, and nothing else.

### Under the hood
- The web server refuses changes from other devices, and refuses page names it does not know.

## 1.1.0 · 2026-12-19 · Travel mode

### Features
- The camera is off unless you turn on travel mode. You say when you are back home, and it turns itself off then.
- A message stays on the TV for as long as someone is watching through the camera.
- The page opens over Tailscale and on serverpc itself, no longer for everyone on the home network.

### Under the hood
- The program that can open the camera does not run at all outside travel mode.

## 1.0.0 · 2026-12-19 · Live view

### Features
- See the cat live in a browser, on the home network or away from home over Tailscale.
- The page says so when the camera is unplugged or the connection drops, and reconnects on its own.
- The camera is on only while someone is watching. No sound, no recording.

### Under the hood
- go2rtc turns the webcam into H.264 video; Caddy serves the page and this one stream, nothing else.
