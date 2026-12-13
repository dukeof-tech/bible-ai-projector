// One-time setup: downloads the offline speech-recognition model into ./models.
// After this has run once (with internet), the app works fully offline.
//   npm run download-model                    -> moonshine-base (recommended, ~250 MB)
//   npm run download-model -- moonshine-tiny  -> fastest, for very old laptops
//   npm run download-model -- whisper-base    -> Whisper alternative (needs a 4+ core laptop)
const fs = require('fs');
const path = require('path');

const MODELS = {
  'moonshine-base': 'onnx-community/moonshine-base-ONNX',
  'moonshine-tiny': 'onnx-community/moonshine-tiny-ONNX',
  'whisper-base': 'onnx-community/whisper-base.en',
  'whisper-tiny': 'onnx-community/whisper-tiny.en',
};
const OPTIONAL = new Set(['special_tokens_map.json', 'added_tokens.json', 'normalizer.json', 'vocab.json', 'merges.txt']);

// Must match the dtype settings in src/renderer/speech-worker.js
const FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'normalizer.json',
  'vocab.json',
  'merges.txt',
  'onnx/encoder_model.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

async function download(url, dest) {
  const res = await fetch(url);
  if (res.status === 404 && OPTIONAL.has(path.basename(dest))) return false;
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  let done = 0;
  let lastPct = -1;
  for await (const chunk of res.body) {
    out.write(chunk);
    done += chunk.length;
    const pct = total ? Math.floor((done / total) * 100) : 0;
    if (total > 1e6 && pct !== lastPct) {
      lastPct = pct;
      process.stdout.write(`\r  ${path.basename(dest)}: ${pct}%   `);
    }
  }
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, dest);
  if (total > 1e6) process.stdout.write('\n');
  return true;
}

async function main() {
  const choice = (process.argv[2] || 'moonshine-base').toLowerCase();
  const modelId = MODELS[choice] || choice;
  const root = path.join(__dirname, '..', 'models', modelId);
  console.log(`Downloading ${modelId} into ${root}`);
  for (const file of FILES) {
    const dest = path.join(root, file);
    if (fs.existsSync(dest)) {
      console.log(`  ${file}: already present`);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const ok = await download(`https://huggingface.co/${modelId}/resolve/main/${file}`, dest);
    if (!ok) console.log(`  ${file}: not used by this model`);
  }
  if (process.argv.includes('--no-activate')) return console.log(`Done. "${modelId}" downloaded.`);
  const settingsPath = path.join(__dirname, '..', 'models', 'active-model.json');
  fs.writeFileSync(settingsPath, JSON.stringify({ modelId }, null, 2));
  console.log(`Done. "${modelId}" is ready and set as the active model.`);
}

main().catch((err) => {
  console.error('\nModel download failed:', err.message);
  process.exit(1);
});
