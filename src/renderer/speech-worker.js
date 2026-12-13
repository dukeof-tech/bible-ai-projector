// Runs Whisper offline inside a Web Worker so the operator screen never freezes.
import { pipeline, env } from './vendor/transformers.js';

env.allowRemoteModels = false; // never touch the internet during service
env.allowLocalModels = true;
env.localModelPath = new URL('../../models/', import.meta.url).href;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, (self.navigator.hardwareConcurrency || 4) - 1));

let asr = null;
let currentModel = '';

async function load({ modelId, device }) {
  currentModel = modelId;
  const started = performance.now();
  const opts = {
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
    device: device || 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress') self.postMessage({ type: 'progress', file: p.file, progress: p.progress });
    },
  };
  try {
    asr = await pipeline('automatic-speech-recognition', modelId, opts);
  } catch (err) {
    if (opts.device !== 'wasm') {
      self.postMessage({ type: 'log', message: `${opts.device} unavailable (${err.message}); using CPU` });
      asr = await pipeline('automatic-speech-recognition', modelId, { ...opts, device: 'wasm' });
    } else {
      throw err;
    }
  }
  self.postMessage({ type: 'log', message: `threads=${env.backends.onnx.wasm.numThreads} isolated=${self.crossOriginIsolated}` });
  // Warm up so the first real sentence is fast.
  await asr(new Float32Array(16000));
  self.postMessage({ type: 'ready', ms: Math.round(performance.now() - started) });
}

async function transcribe({ id, audio }) {
  const started = performance.now();
  const seconds = audio.length / 16000;
  // Moonshine needs a cap on output length; Whisper manages its own.
  const opts = /moonshine/i.test(currentModel) ? { max_new_tokens: Math.ceil(seconds * 6) + 6 } : {};
  const out = await asr(audio, opts);
  self.postMessage({
    type: 'result',
    id,
    text: (out.text || '').trim(),
    ms: Math.round(performance.now() - started),
    seconds: audio.length / 16000,
  });
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') await load(msg);
    else if (msg.type === 'transcribe') await transcribe(msg);
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: err && err.message ? err.message : String(err) });
  }
};
