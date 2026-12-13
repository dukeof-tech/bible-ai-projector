// Microphone -> pause detection -> Whisper (in a worker) -> text events.
//
// Speech is cut into pieces at natural pauses (or at most every ~5 s while the
// preacher keeps talking) so references are recognised within a few seconds.

const FRAME = 480; // 30 ms at 16 kHz
const PREROLL = 10; // 300 ms kept from before speech starts
const START_FRAMES = 3; // 90 ms of speech to start a piece
const END_SILENCE = 18; // 540 ms of quiet ends a piece
const MAX_FRAMES = 180; // ~5.4 s, then cut at the quietest moment of the last second
const MIN_VOICED = 8; // ignore clicks and coughs shorter than ~240 ms

// Whisper sometimes "hears" these in silence or music.
const HALLUCINATIONS = /^(thank you\.?|thanks for watching!?|you\.?|bye\.?|\.+|okay\.?|so\.?)$/i;

export class SpeechListener extends EventTarget {
  constructor() {
    super();
    this.worker = null;
    this.ready = false;
    this.listening = false;
    this.queue = [];
    this.busy = false;
    this.seq = 0;
    this._resetVad();
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  loadModel({ modelId, device }) {
    if (this.worker) this.worker.terminate();
    this.ready = false;
    this.worker = new Worker(new URL('./speech-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._onWorker(e.data);
    this.worker.onerror = (e) => this.emit('error', { message: e.message || 'Speech engine crashed' });
    this.emit('status', { state: 'loading', message: 'Loading speech model…' });
    this.worker.postMessage({ type: 'load', modelId, device });
  }

  _onWorker(msg) {
    if (msg.type === 'ready') {
      this.ready = true;
      this.emit('status', { state: 'ready', message: `Speech model ready (${(msg.ms / 1000).toFixed(1)} s)` });
      this._pump();
    } else if (msg.type === 'progress') {
      this.emit('status', { state: 'loading', message: `Loading speech model… ${Math.round(msg.progress)}%` });
    } else if (msg.type === 'result') {
      this.busy = false;
      const text = cleanText(msg.text);
      this.emit('timing', { ms: msg.ms, seconds: msg.seconds });
      if (text) this.emit('text', { text, ms: msg.ms, seconds: msg.seconds });
      this._pump();
    } else if (msg.type === 'error') {
      this.busy = false;
      this.emit('error', { message: msg.message });
      this._pump();
    } else if (msg.type === 'log') {
      console.warn(msg.message);
    }
  }

  async start(deviceId) {
    if (this.listening) await this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        channelCount: 1,
        echoCancellation: false, // a preacher on a PA would be "cancelled" otherwise
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.ctx = new AudioContext({ sampleRate: 16000 });
    await this.ctx.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url));
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'capture');
    this.node.port.onmessage = (e) => this._onFrame(e.data);
    this.source.connect(this.node);
    // The worklet must be connected to run; route through a muted gain.
    this.mute = this.ctx.createGain();
    this.mute.gain.value = 0;
    this.node.connect(this.mute).connect(this.ctx.destination);
    this._resetVad();
    this.listening = true;
    this.emit('listening', { on: true });
  }

  async stop() {
    this.listening = false;
    try {
      this.source && this.source.disconnect();
      this.node && this.node.disconnect();
      this.stream && this.stream.getTracks().forEach((t) => t.stop());
      this.ctx && (await this.ctx.close());
    } catch {}
    this.ctx = this.stream = this.source = this.node = null;
    this._flush(true);
    this.emit('listening', { on: false });
  }

  _resetVad() {
    this.pre = [];
    this.frames = [];
    this.energies = [];
    this.speaking = false;
    this.run = 0;
    this.silence = 0;
    this.voiced = 0;
    this.floor = 0.004;
  }

  _onFrame(frame) {
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    // Track the background noise level: fall quickly, rise slowly.
    this.floor = rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * 0.998 + rms * 0.002;
    const threshold = Math.max(this.floor * 2.5, 0.006);
    const isSpeech = rms > threshold;
    this.emit('level', { rms, threshold, speaking: this.speaking });

    if (!this.speaking) {
      this.pre.push(frame);
      if (this.pre.length > PREROLL) this.pre.shift();
      this.run = isSpeech ? this.run + 1 : 0;
      if (this.run >= START_FRAMES) {
        this.speaking = true;
        this.frames = this.pre.slice();
        this.energies = this.frames.map(() => 0);
        this.pre = [];
        this.silence = 0;
        this.voiced = this.run;
        this.emit('speech', { on: true });
      }
      return;
    }

    this.frames.push(frame);
    this.energies.push(rms);
    if (isSpeech) {
      this.silence = 0;
      this.voiced++;
    } else {
      this.silence++;
    }

    if (this.silence >= END_SILENCE) {
      this._flush(false);
      this.speaking = false;
      this.run = 0;
      this.emit('speech', { on: false });
    } else if (this.frames.length >= MAX_FRAMES) {
      // Cut at the quietest frame of the last second, so words are not split.
      const from = this.frames.length - 33;
      let cut = from;
      for (let i = from; i < this.frames.length; i++) if (this.energies[i] < this.energies[cut]) cut = i;
      const keep = this.frames.slice(cut + 1);
      const keepE = this.energies.slice(cut + 1);
      this.frames = this.frames.slice(0, cut + 1);
      this._flush(false);
      this.frames = keep;
      this.energies = keepE;
      this.voiced = keep.length;
    }
  }

  _flush(force) {
    const frames = this.frames;
    this.frames = [];
    this.energies = [];
    if (!frames.length || (!force && this.voiced < MIN_VOICED)) return;
    const audio = new Float32Array(frames.length * FRAME);
    frames.forEach((f, i) => audio.set(f, i * FRAME));
    this.queue.push(audio);
    this._pump();
  }

  _pump() {
    if (!this.ready || this.busy || !this.queue.length) return;
    // If transcription falls behind, join the waiting pieces (Whisper takes up to 30 s).
    let audio = this.queue.shift();
    while (this.queue.length && audio.length + this.queue[0].length < 16000 * 25) {
      const next = this.queue.shift();
      const joined = new Float32Array(audio.length + next.length);
      joined.set(audio);
      joined.set(next, audio.length);
      audio = joined;
    }
    this.busy = true;
    this.worker.postMessage({ type: 'transcribe', id: ++this.seq, audio }, [audio.buffer]);
  }
}

function cleanText(text) {
  const t = String(text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)|[♪*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || HALLUCINATIONS.test(t)) return '';
  return t;
}
