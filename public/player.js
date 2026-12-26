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
    this.video.controls = false; // the page has its own buttons, see stage.js
    this.video.muted = true; // there is no sound, and browsers start only muted video by themselves
    this.video.addEventListener('timeupdate', () => {
      this.progressAt = Date.now();
      if (this.ws && !this.video.paused) this.tell('live');
    });
    // Safari sends the first event, the other browsers the other two.
    for (const type of ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture']) {
      this.video.addEventListener(type, () => this.keepForSmallWindow());
    }
    setInterval(() => {
      if (!this.ws || this.unseen) return;
      if (this.video.paused) {
        if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) this.tell('lost', 'Tap the picture to play.');
        return;
      }
      // A phone that changes networks keeps a dead socket open, which would leave a frozen picture that looks live.
      if (Date.now() - this.progressAt < STALL_MS) return;
      this.tell('lost', 'Connection lost. Reconnecting…');
      this.ondisconnect();
      // Clearing the video fires an error event that closes the current connection, so let it pass first.
      setTimeout(() => { if (!this.unseen) this.onconnect(); }, 1000);
    }, 1000);
  }

  /** Where the browser shows the video: 'inline' (in the page), 'fullscreen' (the iPhone's own) or 'picture-in-picture'. */
  get shownAs() {
    if (this.video.webkitPresentationMode) return this.video.webkitPresentationMode;
    return document.pictureInPictureElement === this.video ? 'picture-in-picture' : 'inline';
  }

  get unseen() { return document.hidden && this.shownAs !== 'picture-in-picture'; }

  /** The player stops when the page is hidden. With picture in picture it has to go on. */
  keepForSmallWindow() {
    this.background = this.shownAs === 'picture-in-picture';
    if (this.background) {
      // Leaving Safari can hide the page first and open the small window after that.
      clearTimeout(this.disconnectTID);
      this.disconnectTID = 0;
    } else if (document.hidden) this.disconnectedCallback();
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
