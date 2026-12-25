// Collects the microphone into pieces of a quarter second and hands them to the page as 16-bit sound.
class Mic extends AudioWorkletProcessor {
  piece = new Int16Array(sampleRate / 4);
  filled = 0;

  process([[channel]]) {
    if (!channel) return true;
    for (const value of channel) {
      this.piece[this.filled++] = Math.max(-1, Math.min(1, value)) * 32767;
      if (this.filled < this.piece.length) continue;
      this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
      this.piece = new Int16Array(sampleRate / 4);
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('mic', Mic);
