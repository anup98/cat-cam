// The live picture: go2rtc's player, plus reconnecting and telling the page how it is doing.
import { VideoRTC } from './video-rtc.js'; // go2rtc's player, copied in by the NixOS module

const STALL_MS = 10000;

class CatCam extends VideoRTC {
  onstatus = () => {}; // (state: 'connecting' | 'live' | 'lost', text) => void

  tell(state, text = '') {
    if (this.told === state + text) return;
    this.told = state + text;
    this.onstatus(state, text);
  }

  oninit() {
    super.oninit();
    this.progressAt = Date.now();
    // Without the browser's buttons its own full screen cannot open. After the iPhone's full screen, the picture keeps
    // its sideways size (cut off, zoomed in) and is paused. stage.js has a full view that works.
    this.video.controls = false;
    this.video.muted = true; // there is no sound, and browsers start only muted video by themselves
    this.video.addEventListener('timeupdate', () => {
      this.progressAt = Date.now();
      if (this.ws && !this.video.paused) this.tell('live');
    });
    matchMedia('(orientation: portrait)').addEventListener('change', () => this.layOut());
    setInterval(() => {
      if (!this.ws || document.hidden) return;
      if (this.video.paused) {
        if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) this.tell('lost', 'Tap the picture to play.');
        return;
      }
      // A phone that changes networks keeps a dead socket open, which would leave a frozen picture that looks live.
      if (Date.now() - this.progressAt < STALL_MS) return;
      this.tell('lost', 'Connection lost. Reconnecting…');
      this.ondisconnect();
      // Clearing the video fires an error event that closes the current connection, so let it pass first.
      setTimeout(() => { if (!document.hidden) this.onconnect(); }, 1000);
    }, 1000);
  }

  /** Makes the browser lay out the picture again at a new size. */
  layOut() {
    if (!this.ws) return;
    this.video.style.display = 'none';
    this.video.getBoundingClientRect();
    this.video.style.display = 'block';
    this.play();
  }

  onconnect() {
    const started = super.onconnect();
    if (started) {
      this.progressAt = Date.now();
      if (!this.told || this.told === 'live') this.tell('connecting', 'Connecting…');
    }
    return started;
  }

  onopen() {
    const modes = super.onopen();
    if (!modes.length) this.tell('lost', 'This browser cannot play the stream. iPhone needs iOS 17.1 or newer.');
    this.onmessage.error = msg => {
      if (msg.type !== 'error') return;
      console.error(msg.value);
      this.tell('lost', 'No picture from the camera. Is it plugged into serverpc? Trying again…');
      this.ws.close(); // the player reconnects after a close
    };
    return modes;
  }

  onclose() {
    // A dropped connection can report its close late, when a new one is already in use.
    if (this.ws && this.ws.readyState !== WebSocket.CLOSED) return false;
    const reconnecting = super.onclose();
    if (reconnecting && this.told === 'live') this.tell('lost', 'Connection lost. Reconnecting…');
    return reconnecting;
  }
}
customElements.define('cat-cam', CatCam);

export const cam = document.querySelector('cat-cam');
cam.mode = 'mse';
cam.media = 'video';
