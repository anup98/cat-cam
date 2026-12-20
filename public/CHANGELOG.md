## 1.0.0 · 2026-12-19 · Live view

### Features
- See the cat live in a browser, on the home network or away from home over Tailscale.
- The page says so when the camera is unplugged or the connection drops, and reconnects on its own.
- The camera is on only while someone is watching. No sound, no recording.

### Under the hood
- go2rtc turns the webcam into H.264 video; Caddy serves the page and this one stream, nothing else.
