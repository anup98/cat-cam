## 1.3.0 · 2026-12-25 · Record and motion

### Features
- Record: start and stop a recording from the page, also from your phone.
- Motion: when it is on, movement starts a 5 minute recording, including the 10 seconds before. The camera stays on for this.
- Recordings: a list to play them back. They are deleted after 30 days, or earlier when they take more than 20 GB. Deleting by hand works only on serverpc.
- On a phone held sideways the picture uses the full height, with the buttons next to it.

### Bug fixes
- The picture is no longer cut off, zoomed in and paused after you turn the phone. For this, phones no longer show the browser's own video buttons (full screen, back 10 seconds): turn the phone sideways for a big picture.

### Under the hood
- Recordings copy the live video as it is, so they cost little extra computing power.
- Everything new works only in travel mode.
- Talking through the speakers is built, but not switched on yet: it needs a secure (https) address for the page.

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
