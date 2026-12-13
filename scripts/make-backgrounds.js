// Paints the built-in calm backgrounds (original artwork, no licensing issues).
// Run with Electron:  npx electron scripts/make-backgrounds.js
// Writes 1920x1080 JPEGs and 384x216 thumbnails to src/renderer/backgrounds/.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'src', 'renderer', 'backgrounds');

// Runs inside the page. Each scene paints onto a 1920x1080 canvas.
const PAINTER = String.raw`
const W = 1920, H = 1080;
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
function grad(ctx, y0, y1, stops) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  return g;
}
function glow(ctx, x, y, r, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color.replace('A', alpha));
  g.addColorStop(1, color.replace('A', 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}
// Smooth ridge line from summed sines.
function ridge(ctx, base, amp, seed, color, freqs = [1.3, 2.9, 6.1, 13.7]) {
  const r = rng(seed);
  const ph = freqs.map(() => r() * Math.PI * 2);
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) {
    let y = 0;
    freqs.forEach((f, i) => (y += Math.sin((x / W) * f * Math.PI + ph[i]) / (i + 1)));
    ctx.lineTo(x, base - y * amp);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
function mist(ctx, y, h, alpha, color = '255,255,255') {
  ctx.fillStyle = grad(ctx, y - h, y + h, [[0, 'rgba(' + color + ',0)'], [0.5, 'rgba(' + color + ',' + alpha + ')'], [1, 'rgba(' + color + ',0)']]);
  ctx.fillRect(0, y - h, W, h * 2);
}
function clouds(ctx, seed, count, yMin, yMax, color, blur, size) {
  const r = rng(seed);
  ctx.save();
  ctx.filter = 'blur(' + blur + 'px)';
  for (let i = 0; i < count; i++) {
    const cx = r() * W * 1.2 - W * 0.1, cy = yMin + r() * (yMax - yMin);
    const puffs = 5 + Math.floor(r() * 6);
    for (let p = 0; p < puffs; p++) {
      ctx.beginPath();
      ctx.fillStyle = color;
      ctx.ellipse(cx + (r() - 0.5) * size * 3, cy + (r() - 0.5) * size * 0.5, size * (0.6 + r()), size * (0.3 + r() * 0.35), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
function grain(ctx, amount) {
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const r = rng(99);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

const SCENES = {
  'dawn-mountains'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#1b2c55'], [0.38, '#5b6c9c'], [0.6, '#e9a98b'], [0.72, '#f6d3a1'], [1, '#f6d3a1']]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.62, H * 0.66, 520, 'rgba(255,226,170,A)', 0.75);
    clouds(ctx, 7, 7, H * 0.12, H * 0.42, 'rgba(255,214,196,0.16)', 30, 110);
    ridge(ctx, H * 0.70, 70, 11, '#8a7d9e');
    mist(ctx, H * 0.72, 40, 0.35, '255,232,214');
    ridge(ctx, H * 0.78, 90, 23, '#5d5878');
    mist(ctx, H * 0.80, 40, 0.25, '255,220,200');
    ridge(ctx, H * 0.87, 70, 37, '#3a3653');
    ridge(ctx, H * 0.96, 50, 41, '#221f33');
  },
  'still-waters'(ctx) {
    const hz = H * 0.58;
    ctx.fillStyle = grad(ctx, 0, hz, [[0, '#2a2350'], [0.45, '#7a5a8c'], [0.8, '#e69b84'], [1, '#f7c99a']]);
    ctx.fillRect(0, 0, W, hz);
    glow(ctx, W * 0.5, hz, 420, 'rgba(255,214,160,A)', 0.7);
    clouds(ctx, 5, 6, H * 0.08, H * 0.34, 'rgba(255,190,190,0.14)', 26, 120);
    ridge(ctx, hz + 4, 26, 5, '#3c2f4f', [1.1, 3.3, 7.9]);
    // reflection: mirror the sky into the water
    ctx.save();
    ctx.translate(0, hz * 2);
    ctx.scale(1, -1);
    ctx.globalAlpha = 0.85;
    ctx.drawImage(ctx.canvas, 0, 0, W, hz, 0, 0, W, hz);
    ctx.restore();
    ctx.fillStyle = grad(ctx, hz, H, [[0, 'rgba(40,30,70,0.15)'], [1, 'rgba(20,16,40,0.75)']]);
    ctx.fillRect(0, hz, W, H - hz);
    const r = rng(3);
    for (let i = 0; i < 260; i++) {
      const y = hz + 6 + Math.pow(r(), 1.6) * (H - hz);
      const len = 40 + r() * 260 * ((y - hz) / (H - hz) + 0.3);
      ctx.fillStyle = 'rgba(255,225,200,' + (0.04 + r() * 0.08) + ')';
      ctx.fillRect(r() * W, y, len, 1.5 + ((y - hz) / (H - hz)) * 2);
    }
  },
  'soft-clouds'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#3f6fa8'], [0.55, '#86aed6'], [1, '#d9e6f2']]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.78, H * 0.12, 700, 'rgba(255,248,225,A)', 0.55);
    clouds(ctx, 21, 10, H * 0.15, H * 0.95, 'rgba(255,255,255,0.22)', 38, 150);
    clouds(ctx, 22, 8, H * 0.35, H * 1.0, 'rgba(255,255,255,0.28)', 24, 120);
    // soft light rays
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.moveTo(W * 0.78, -40);
      const a = 1.75 + i * 0.13;
      ctx.lineTo(W * 0.78 + Math.cos(a) * 2600 - 60, Math.sin(a) * 2600);
      ctx.lineTo(W * 0.78 + Math.cos(a) * 2600 + 60, Math.sin(a) * 2600);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,250,230,0.035)';
      ctx.fill();
    }
    ctx.restore();
  },
  'starry-night'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#050a1e'], [0.6, '#102048'], [1, '#2a3a6a']]);
    ctx.fillRect(0, 0, W, H);
    // milky way band
    ctx.save();
    ctx.translate(W * 0.5, H * 0.45);
    ctx.rotate(-0.42);
    ctx.filter = 'blur(60px)';
    ctx.fillStyle = 'rgba(160,170,230,0.18)';
    ctx.fillRect(-W, -90, W * 2, 180);
    ctx.fillStyle = 'rgba(230,200,240,0.10)';
    ctx.fillRect(-W, -40, W * 2, 80);
    ctx.restore();
    const r = rng(17);
    for (let i = 0; i < 2600; i++) {
      const x = r() * W, y = Math.pow(r(), 1.3) * H * 0.85, s = Math.pow(r(), 6) * 2.4 + 0.4;
      ctx.fillStyle = 'rgba(255,255,' + (220 + Math.floor(r() * 35)) + ',' + (0.25 + r() * 0.75) + ')';
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.fill();
    }
    glow(ctx, W * 0.5, H * 1.05, 900, 'rgba(90,120,200,A)', 0.35);
    ridge(ctx, H * 0.9, 45, 61, '#0b1024', [0.9, 2.3, 5.7]);
  },
  'golden-hills'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#f3b46e'], [0.45, '#f7d59c'], [0.62, '#fbe6bd'], [1, '#fbe6bd']]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.3, H * 0.55, 480, 'rgba(255,250,220,A)', 0.9);
    clouds(ctx, 31, 5, H * 0.1, H * 0.35, 'rgba(255,240,220,0.25)', 30, 130);
    ridge(ctx, H * 0.66, 40, 71, '#d39a62', [0.8, 1.9, 4.3]);
    mist(ctx, H * 0.68, 30, 0.35, '255,240,210');
    ridge(ctx, H * 0.75, 55, 73, '#b07848', [0.7, 1.7, 3.9]);
    ridge(ctx, H * 0.85, 60, 79, '#7f5434', [0.6, 1.5, 3.1]);
    ridge(ctx, H * 0.95, 45, 83, '#4e3322', [0.5, 1.3, 2.7]);
  },
  'ocean-calm'(ctx) {
    const hz = H * 0.55;
    ctx.fillStyle = grad(ctx, 0, hz, [[0, '#1e3d5c'], [0.6, '#5d8fae'], [1, '#c9dce6']]);
    ctx.fillRect(0, 0, W, hz);
    clouds(ctx, 41, 7, H * 0.1, H * 0.45, 'rgba(255,255,255,0.16)', 30, 140);
    ctx.fillStyle = grad(ctx, hz, H, [[0, '#6f98b0'], [0.3, '#3d6a86'], [1, '#14324a']]);
    ctx.fillRect(0, hz, W, H - hz);
    glow(ctx, W * 0.5, hz, 600, 'rgba(255,255,240,A)', 0.4);
    const r = rng(43);
    for (let i = 0; i < 420; i++) {
      const t = Math.pow(r(), 1.8);
      const y = hz + 3 + t * (H - hz);
      ctx.fillStyle = 'rgba(230,245,255,' + (0.05 + r() * 0.09) + ')';
      ctx.fillRect(r() * W, y, 30 + r() * 200 * (t + 0.2), 1 + t * 3);
    }
  },
  'morning-light'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#0f2a2e'], [0.5, '#1d4a4a'], [1, '#2d5e50']]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.25, H * 0.2, 900, 'rgba(255,230,170,A)', 0.35);
    const r = rng(53);
    ctx.save();
    for (let i = 0; i < 70; i++) {
      const s = 20 + Math.pow(r(), 2) * 120;
      ctx.filter = 'blur(' + (4 + r() * 14) + 'px)';
      ctx.fillStyle = 'rgba(' + (220 + Math.floor(r() * 35)) + ',' + (200 + Math.floor(r() * 50)) + ',150,' + (0.05 + r() * 0.18) + ')';
      ctx.beginPath();
      ctx.arc(r() * W, r() * H, s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
  'lavender-dusk'(ctx) {
    ctx.fillStyle = grad(ctx, 0, H, [[0, '#2b2450'], [0.5, '#6d5a95'], [0.8, '#c79bb8'], [1, '#e9c3c4']]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.7, H * 0.75, 600, 'rgba(255,215,200,A)', 0.5);
    clouds(ctx, 61, 8, H * 0.15, H * 0.6, 'rgba(255,220,240,0.12)', 36, 160);
    ridge(ctx, H * 0.84, 40, 91, '#4a3a68', [0.9, 2.1, 4.7]);
    mist(ctx, H * 0.86, 35, 0.25, '240,210,230');
    ridge(ctx, H * 0.93, 35, 97, '#2a2140', [0.7, 1.9, 3.9]);
  },
};

window.paint = (name) => {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  SCENES[name](ctx);
  grain(ctx, 6);
  const t = document.createElement('canvas');
  t.width = 384; t.height = 216;
  t.getContext('2d').drawImage(c, 0, 0, 384, 216);
  return { full: c.toDataURL('image/jpeg', 0.9), thumb: t.toDataURL('image/jpeg', 0.85) };
};
window.SCENE_NAMES = Object.keys(SCENES);
`;

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<html><body></body></html>');
  await w.webContents.executeJavaScript(PAINTER);
  const names = await w.webContents.executeJavaScript('SCENE_NAMES');
  for (const name of names) {
    const { full, thumb } = await w.webContents.executeJavaScript(`paint(${JSON.stringify(name)})`);
    fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(full.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(OUT, `${name}.thumb.jpg`), Buffer.from(thumb.split(',')[1], 'base64'));
    console.log('painted', name);
  }
  app.quit();
});
