// Collects microphone samples (already at 16 kHz) and sends them in 30 ms frames.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(480);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.frame[this.n++] = ch[i];
        if (this.n === this.frame.length) {
          this.port.postMessage(this.frame.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('capture', Capture);
