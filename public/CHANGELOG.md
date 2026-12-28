## 1.7.0 · 2026-12-28 · Brightness slider

### Features
- Brightness: the sun button now opens a slider from dark to light, instead of only one very bright setting. The middle is the normal picture. Your choice is remembered on this device, and photos use it too. Keyboard: B, then the left and right arrows.
- Live and the recording time moved from the picture to the bar above it, so the corner of the picture is clear. In full screen they fade away together with the buttons.

## 1.6.0 · 2026-12-25 · Shorter motion recordings

### Features
- Motion watch: a recording now lasts 1 minute instead of 5. If something still moves at the end, it goes on for another minute, again and again, up to 60 minutes. The 10 seconds before are still included.

## 1.5.0 · 2026-12-25 · Full screen and picture in picture

### Features
- Full screen on an iPhone is now the real one, with Safari's own buttons. It replaces Full view, and also works with the phone held sideways.
- Picture in picture: a new button on the picture puts the cat cam in a small window, to keep watching while you do something else. Keyboard: I.

### Under the hood
- Test mode: http://serverpc/cat/?test writes the page's sizes and errors to serverpc's log, to find bugs that only a real phone shows. It never sends the picture.

## 1.4.1 · 2026-12-25 · Turning the phone

### Bug fixes
- Turning an iPhone sideways: the picture now grows to fill the screen, instead of staying small at the top.
- Turning it back upright: the page is drawn again, instead of staying empty.

## 1.4.0 · 2026-12-25 · New look

### Features
- A new design, made for the phone: the picture stays on top, and Photo, Record and Full view are big buttons under your thumb.
- Full view: the picture fills the whole phone, also when you hold it upright. The buttons fade away after a few seconds, tap to bring them back.
- Zoom up to 6×: pinch, double tap, or press the zoom button. Drag to look around.
- Brighten: a button that lights up a dark room.
- Photo: takes a picture of what you see, zoom and brightness included.
- Motion watch: a cat that opens its eyes when it is on, and a bar with everything recorded in the last 24 hours.
- Recordings have a picture, their length and a New mark, grouped by day. Show all, only motion, or only the ones made by hand.
- Playing a recording: go to the older or newer one, play at 2× or 4× speed, or save it to your device.
- A short message tells you when a recording is saved or something went wrong.
- Keyboard: P photo, R record, F full view, M motion watch, Z zoom, B brighten, arrows look around.

### Bug fixes
- When the browser pauses the picture, the page says so, instead of showing it as live.

### Under the hood
- The picture of a recording is made the first time someone looks at it, and deleted together with the recording.
- The page is split into small files, one for each part.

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
