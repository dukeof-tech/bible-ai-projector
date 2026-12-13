// Copies the browser speech runtime (transformers.js + ONNX WebAssembly) into
// src/renderer/vendor so the packaged app ships only what it uses.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'src', 'renderer', 'vendor');
fs.mkdirSync(out, { recursive: true });

const copies = [[path.join(root, 'node_modules/@huggingface/transformers/dist/transformers.js'), 'transformers.js']];
const ortDir = path.join(root, 'node_modules/onnxruntime-web/dist');
for (const f of fs.readdirSync(ortDir)) {
  if (/^ort-wasm-simd-threaded.*\.(mjs|wasm)$/.test(f)) copies.push([path.join(ortDir, f), f]);
}
for (const [from, name] of copies) fs.copyFileSync(from, path.join(out, name));
console.log(`Vendored ${copies.length} speech runtime files into src/renderer/vendor`);
