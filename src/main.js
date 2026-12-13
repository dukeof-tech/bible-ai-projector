// Electron main process: windows, the Bible engine and the link between them.
const { app, BrowserWindow, dialog, ipcMain, protocol, screen, session, systemPreferences, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { Bible } = require('./core/bible');
const { QuoteMatcher } = require('./core/quote-matcher');
const { Detector } = require('./core/detector');
const { parseReferences } = require('./core/reference-parser');
const { Updater } = require('./updater');

const ROOT = path.join(__dirname, '..');
const SERVED = ['src/renderer', 'models'];
// Developer self-test: BIBLE_AI_SELFTEST=file1.wav,file2.wav npm start
const SELFTEST = (process.env.BIBLE_AI_SELFTEST || '')
  .split(',')
  .filter(Boolean)
  .map((f) => (path.isAbsolute(f) ? f : path.join(ROOT, 'test', 'fixtures', f)));

// app://bible/... serves local files with the headers WebAssembly threads need.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let bible, matcher, detector, updater;
let operatorWin = null;
let projectorWin = null;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const DEFAULT_SETTINGS = {
  autoProject: true,
  detectQuotes: true,
  theme: 'classic', // solid colour when no picture: classic | blue | light | green
  background: 'dawn-mountains', // built-in picture name, 'user:<file>', or 'none'
  motion: true, // slow drift on picture backgrounds
  fontScale: 1,
  showVerseNumbers: true,
  micDeviceId: '',
  projectorDisplayId: null,
  device: 'wasm', // wasm | webgpu
};
let settings = { ...DEFAULT_SETTINGS };

const state = {
  passage: null, // what the projector shows
  ref: null,
  blank: false, // black screen
  clear: false, // background only, no text
  history: [], // [{ref, label, source, at}]
};

const userBgDir = () => path.join(app.getPath('userData'), 'backgrounds');
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

function listBackgrounds() {
  const builtinDir = path.join(ROOT, 'src', 'renderer', 'backgrounds');
  const builtin = fs
    .readdirSync(builtinDir)
    .filter((f) => f.endsWith('.jpg') && !f.endsWith('.thumb.jpg'))
    .map((f) => {
      const id = f.replace(/\.jpg$/, '');
      return { id, name: id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), thumb: `app://bible/src/renderer/backgrounds/${id}.thumb.jpg` };
    });
  let user = [];
  try {
    user = fs
      .readdirSync(userBgDir())
      .filter((f) => IMAGE_EXT.test(f))
      .map((f) => ({ id: `user:${f}`, name: f.replace(/^\d+-/, '').replace(IMAGE_EXT, ''), thumb: `app://bible/user-backgrounds/${encodeURIComponent(f)}`, user: true }));
  } catch {}
  return [...builtin, ...user];
}

function loadSettings() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
  detector.detectQuotes = settings.detectQuotes;
}

function saveSettings() {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function activeModel() {
  try {
    const { modelId } = JSON.parse(fs.readFileSync(path.join(ROOT, 'models', 'active-model.json'), 'utf8'));
    if (fs.existsSync(path.join(ROOT, 'models', modelId, 'onnx', 'encoder_model.onnx'))) return modelId;
  } catch {}
  return null;
}

function broadcast(channel, payload) {
  for (const w of [operatorWin, projectorWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

function publicState() {
  return {
    ...state,
    settings,
    displays: listDisplays(),
    model: activeModel(),
    version: app.getVersion(),
    update: updater ? updater.status : null,
    selfTest: SELFTEST.map((_f, i) => `app://bible/selftest/${i}`),
    selfTestSettings: !!process.env.BIBLE_AI_SELFTEST_SETTINGS,
  };
}

function pushState() {
  broadcast('state', publicState());
}

function show(ref, source = 'manual', extra = {}) {
  if (!ref || !bible.isValid(ref.book, ref.chapter, ref.verse || 1)) return false;
  const passage = bible.passage(ref);
  state.passage = passage;
  state.ref = { book: passage.book, chapter: passage.chapter, verse: passage.verse, verseEnd: passage.verseEnd };
  state.blank = false;
  state.clear = false;
  if (source === 'manual' || source === 'step') detector.setCurrent(state.ref);
  const entry = { ref: state.ref, label: passage.reference, source, at: Date.now(), ...extra };
  if (!state.history.length || state.history[0].label !== entry.label) state.history.unshift(entry);
  state.history = state.history.slice(0, 50);
  pushState();
  return true;
}

function listDisplays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `${d.id === primary ? 'Laptop screen' : `Display ${i + 1}`} (${d.size.width}×${d.size.height})`,
    primary: d.id === primary,
  }));
}

function pickProjectorDisplay() {
  const all = screen.getAllDisplays();
  const chosen = all.find((d) => d.id === settings.projectorDisplayId);
  if (chosen) return chosen;
  const primary = screen.getPrimaryDisplay();
  return all.find((d) => d.id !== primary.id) || null;
}

function placeProjector() {
  if (!projectorWin || projectorWin.isDestroyed()) return;
  const display = pickProjectorDisplay();
  if (display) {
    projectorWin.setFullScreen(false);
    projectorWin.setBounds(display.bounds);
    projectorWin.setFullScreen(true);
  } else {
    // No projector connected yet: a window on the laptop screen you can drag across.
    projectorWin.setFullScreen(false);
    projectorWin.setBounds({ width: 960, height: 540, x: 60, y: 60 });
  }
}

function createWindows() {
  const webPreferences = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false };

  operatorWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Bible AI Projector — Operator',
    backgroundColor: '#14161a',
    webPreferences: { ...webPreferences, backgroundThrottling: false },
  });
  operatorWin.loadURL(
    process.env.BIBLE_AI_BENCH
      ? `app://bible/src/renderer/dev-bench.html?${process.env.BIBLE_AI_BENCH}`
      : 'app://bible/src/renderer/operator.html'
  );
  if (SELFTEST.length) {
    operatorWin.webContents.on('console-message', (e) => console.log('[operator]', e.message));
  }
  operatorWin.on('closed', () => {
    operatorWin = null;
    if (projectorWin && !projectorWin.isDestroyed()) projectorWin.close();
  });

  projectorWin = new BrowserWindow({
    width: 960,
    height: 540,
    title: 'Bible AI Projector — Screen',
    backgroundColor: '#000000',
    frame: false,
    autoHideMenuBar: true,
    webPreferences,
  });
  projectorWin.loadURL('app://bible/src/renderer/projector.html');
  projectorWin.on('closed', () => (projectorWin = null));
  projectorWin.webContents.on('did-finish-load', () => {
    placeProjector();
    pushState();
  });
}

function registerIpc() {
  ipcMain.handle('get-state', () => publicState());
  ipcMain.handle('get-chapter', (_e, { book, chapter }) => {
    if (!bible.verseCount(book, chapter)) return null;
    return {
      book,
      chapter,
      name: bible.books[book].name,
      chapterCount: bible.chapterCount(book),
      verses: bible.books[book].chapters[chapter - 1].map((text, i) => ({ verse: i + 1, text })),
    };
  });
  ipcMain.handle('get-books', () => bible.books.map((b) => ({ index: b.index, name: b.name, chapters: b.chapters.length })));

  ipcMain.handle('search', (_e, query) => {
    const q = String(query || '').trim();
    if (!q) return { refs: [], hits: [] };
    const refs = parseReferences(q, bible, { mode: 'typed' })
      .filter((r) => r.kind === 'reference')
      .map((r) => {
        const ref = { book: r.book, chapter: r.chapter, verse: r.verse || 1, verseEnd: r.verseEnd || r.verse || 1 };
        return { ref, label: bible.label(ref), text: bible.text(ref.book, ref.chapter, ref.verse) };
      });
    const hits = matcher.search(q, 30).map((h) => {
      const ref = { book: h.book, chapter: h.chapter, verse: h.verse, verseEnd: h.verse };
      return { ref, label: bible.label(ref), text: h.text };
    });
    return { refs, hits };
  });

  ipcMain.handle('show', (_e, ref) => show(ref, 'manual'));
  ipcMain.handle('step', (_e, delta) => {
    if (!state.ref) return false;
    const next = bible.step(state.ref, delta);
    return next ? show(next, 'step') : false;
  });
  ipcMain.handle('blank', (_e, on) => {
    state.blank = on === undefined ? !state.blank : !!on;
    pushState();
  });
  ipcMain.handle('clear', (_e, on) => {
    state.clear = on === undefined ? !state.clear : !!on;
    pushState();
  });
  ipcMain.handle('set-settings', (_e, patch) => {
    const before = settings.projectorDisplayId;
    settings = { ...settings, ...patch };
    detector.detectQuotes = settings.detectQuotes;
    saveSettings();
    if (patch.projectorDisplayId !== undefined && patch.projectorDisplayId !== before) placeProjector();
    pushState();
    return settings;
  });
  ipcMain.handle('projector-fullscreen', () => placeProjector());
  ipcMain.handle('list-backgrounds', () => listBackgrounds());
  ipcMain.handle('check-update', () => updater.check(true));
  ipcMain.handle('install-update', () => updater.install());
  ipcMain.handle('add-background', async () => {
    const res = await dialog.showOpenDialog(operatorWin, {
      title: 'Choose a background picture',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    fs.mkdirSync(userBgDir(), { recursive: true });
    let last = null;
    for (const src of res.filePaths) {
      const name = `${Date.now()}-${path.basename(src).replace(/[^\w.\- ]+/g, '_')}`;
      fs.copyFileSync(src, path.join(userBgDir(), name));
      last = `user:${name}`;
    }
    settings.background = last;
    saveSettings();
    pushState();
    return listBackgrounds();
  });
  ipcMain.handle('remove-background', (_e, id) => {
    if (!String(id).startsWith('user:')) return listBackgrounds();
    const file = path.join(userBgDir(), path.basename(id.slice(5)));
    try {
      fs.unlinkSync(file);
    } catch {}
    if (settings.background === id) settings.background = DEFAULT_SETTINGS.background;
    saveSettings();
    pushState();
    return listBackgrounds();
  });
  ipcMain.handle('selftest-done', async (_e, report) => {
    console.log('[selftest] report', JSON.stringify(report));
    const out = process.env.BIBLE_AI_SELFTEST_OUT || app.getPath('temp');
    if (projectorWin && !projectorWin.isDestroyed()) {
      const dom = await projectorWin.webContents.executeJavaScript(
        `[document.querySelector('.slide')?.className, document.querySelector('.slide-body')?.className, document.querySelector('.slide-text')?.style.fontSize, innerWidth + 'x' + innerHeight, (document.querySelector('.slide-text')?.textContent || '').slice(0, 50), document.visibilityState].join(' | ')`
      );
      console.log('[selftest] projector', dom, 'bounds', JSON.stringify(projectorWin.getBounds()), 'fullscreen', projectorWin.isFullScreen());
    }
    for (const [name, w] of [['operator', operatorWin], ['projector', projectorWin]]) {
      if (!w || w.isDestroyed()) continue;
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.join(out, `selftest-${name}.png`), img.toPNG());
    }
    console.log('[selftest] screenshots saved to', out);
    setTimeout(() => app.quit(), 300);
  });

  // Speech: the operator window transcribes audio and sends text here.
  ipcMain.handle('transcript', (_e, text) => {
    const decisions = detector.pushAll(text);
    if (!decisions.length) return [];
    const events = decisions.map((d) => ({ ...d, autoProjected: settings.autoProject }));
    if (settings.autoProject) events.forEach((d) => show(d.ref, d.source, { heard: d.heard }));
    else detector.setCurrent(state.ref); // keep context on what is actually showing
    events.forEach((e) => broadcast('detection', e));
    return events;
  });
}

function serveFile(request) {
  const url = new URL(request.url);
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (rel.startsWith('selftest/') && SELFTEST[Number(rel.slice(9))]) {
    return net.fetch(pathToFileURL(SELFTEST[Number(rel.slice(9))]).toString());
  }
  if (rel.startsWith('user-backgrounds/')) {
    const file = path.join(userBgDir(), path.basename(rel));
    if (!IMAGE_EXT.test(file) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  }
  let file = path.normalize(path.join(ROOT, rel));
  const allowed = SERVED.some((dir) => file.startsWith(path.join(ROOT, dir) + path.sep));
  // Packaged builds keep large binary files outside the asar archive.
  const unpacked = file.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  if (unpacked !== file && fs.existsSync(unpacked)) file = unpacked;
  if (!allowed || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString()).then((res) => {
    const headers = new Headers(res.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    const ext = path.extname(file);
    const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' };
    if (types[ext]) headers.set('Content-Type', types[ext]);
    headers.set('Content-Length', String(fs.statSync(file).size));
    return new Response(res.body, { status: res.status, headers });
  });
}

app.whenReady().then(async () => {
  bible = Bible.loadDefault();
  matcher = new QuoteMatcher(bible);
  detector = new Detector(bible, { quoteMatcher: matcher });
  loadSettings();

  protocol.handle('app', serveFile);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  if (process.platform === 'darwin') {
    try {
      await systemPreferences.askForMediaAccess('microphone');
    } catch {}
  }

  updater = new Updater((status) => broadcast('update', status));
  registerIpc();
  createWindows();
  updater.start();
  screen.on('display-added', () => {
    placeProjector();
    pushState();
  });
  screen.on('display-removed', () => {
    placeProjector();
    pushState();
  });
});

app.on('window-all-closed', () => app.quit());
