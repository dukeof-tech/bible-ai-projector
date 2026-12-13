import { renderSlide } from './slide.js';
import { SpeechListener } from './speech.js';

const api = window.api;
const $ = (id) => document.getElementById(id);

let state = null;
let books = [];
let chapterView = null; // {book, chapter, verses}
let anchorVerse = null; // for shift-click ranges
let results = [];
let selected = 0;
const speech = new SpeechListener();

// ---------------------------------------------------------------- state
function applyState(s) {
  state = s;
  const st = s.settings;
  $('autoProject').checked = st.autoProject;
  $('detectQuotes').checked = st.detectQuotes;
  $('themeSelect').value = st.theme;
  $('verseNumbers').checked = st.showVerseNumbers;
  $('deviceSelect').value = st.device;
  $('motion').checked = st.motion !== false;
  markBackgrounds();

  // Live header
  const showing = s.passage && !s.blank && !s.clear;
  $('livePill').classList.toggle('off', !showing);
  $('livePill').textContent = s.blank ? 'BLANK' : s.clear ? 'CLEARED' : showing ? 'ON SCREEN' : 'IDLE';
  $('liveLabel').textContent = s.passage ? s.passage.reference : 'Nothing yet';
  const last = s.history[0];
  const voice = last && ['reference', 'relative', 'quote', 'next', 'previous'].includes(last.source);
  $('liveSource').textContent = last ? (voice ? `by voice · ${sourceName(last.source)}` : 'by operator') : '';
  $('liveSource').classList.toggle('voice', !!voice);
  $('blankBtn').classList.toggle('active', s.blank);
  $('clearBtn').classList.toggle('active', s.clear);

  renderSlide($('preview'), s);
  fitPreview();

  // Follow the live verse in the chapter list.
  if (s.ref && (!chapterView || chapterView.book !== s.ref.book || chapterView.chapter !== s.ref.chapter)) {
    loadChapter(s.ref.book, s.ref.chapter);
  } else {
    markChapter();
  }
  renderHistory();
  renderDisplays();
}

function sourceName(src) {
  return { reference: 'reference', relative: 'verse number', quote: 'quote', next: '"next verse"', previous: '"previous verse"' }[src] || src;
}

function fitPreview() {
  const wrap = $('previewWrap');
  const scale = wrap.clientWidth / 1920;
  $('previewStage').style.transform = `scale(${scale})`;
}
new ResizeObserver(fitPreview).observe($('previewWrap'));

// ---------------------------------------------------------------- chapter list
async function loadChapter(book, chapter) {
  const data = await api.invoke('get-chapter', { book, chapter });
  if (!data) return;
  chapterView = data;
  $('chapterTitle').textContent = `${data.name} ${data.chapter}`;
  const ol = $('chapter');
  ol.innerHTML = '';
  data.verses.forEach((v) => {
    const li = document.createElement('li');
    li.dataset.verse = v.verse;
    li.innerHTML = `<span class="n">${v.verse}</span><span></span>`;
    li.lastChild.textContent = v.text;
    li.addEventListener('click', (e) => {
      let from = v.verse;
      let to = v.verse;
      if (e.shiftKey && anchorVerse) {
        from = Math.min(anchorVerse, v.verse);
        to = Math.max(anchorVerse, v.verse);
      } else {
        anchorVerse = v.verse;
      }
      api.invoke('show', { book, chapter, verse: from, verseEnd: to });
    });
    ol.appendChild(li);
  });
  $('bookSelect').value = book;
  fillChapters(book, chapter);
  markChapter(true);
}

function markChapter(scroll) {
  if (!chapterView) return;
  const r = state && state.ref;
  let first = null;
  for (const li of $('chapter').children) {
    const v = Number(li.dataset.verse);
    const on = r && r.book === chapterView.book && r.chapter === chapterView.chapter && v >= r.verse && v <= (r.verseEnd || r.verse);
    if (on && !li.classList.contains('on') && !first) first = li;
    li.classList.toggle('on', !!on);
  }
  if (first || scroll) (first || $('chapter').querySelector('.on'))?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function fillChapters(book, chapter) {
  const sel = $('chapterSelect');
  const count = books[book]?.chapters || 0;
  if (sel.dataset.book !== String(book)) {
    sel.innerHTML = '';
    for (let c = 1; c <= count; c++) sel.add(new Option(`Chapter ${c}`, c));
    sel.dataset.book = book;
  }
  sel.value = chapter;
}

// ---------------------------------------------------------------- search
let searchTimer;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && results[selected]) {
    api.invoke('show', results[selected].ref);
    e.preventDefault();
  } else if (e.key === 'ArrowDown') {
    selected = Math.min(results.length - 1, selected + 1);
    markResult();
    e.preventDefault();
  } else if (e.key === 'ArrowUp') {
    selected = Math.max(0, selected - 1);
    markResult();
    e.preventDefault();
  } else if (e.key === 'Escape') {
    $('search').value = '';
    $('search').blur();
    runSearch();
  }
});

async function runSearch() {
  const q = $('search').value.trim();
  const box = $('results');
  if (!q) {
    results = [];
    box.innerHTML = '<div class="hint">Type a reference (<b>Rom 8:28</b>, <b>1 cor 13 4-7</b>) or words from a verse (<b>lamp unto my feet</b>), then press <b>Enter</b> to show the first result.</div>';
    return;
  }
  const { refs, hits } = await api.invoke('search', q);
  results = [...refs, ...hits.filter((h) => !refs.some((r) => r.label === h.label))];
  selected = 0;
  box.innerHTML = '';
  if (!results.length) {
    box.innerHTML = '<div class="hint">No verses found.</div>';
    return;
  }
  const group = (title) => {
    const g = document.createElement('div');
    g.className = 'result-group';
    g.textContent = title;
    box.appendChild(g);
  };
  results.forEach((r, i) => {
    if (i === 0 && refs.length) group('Reference');
    if (i === refs.length) group('Verses containing these words');
    const el = document.createElement('div');
    el.className = 'result';
    el.innerHTML = '<div class="ref"></div><div class="txt"></div>';
    el.firstChild.textContent = r.label;
    el.lastChild.textContent = r.text;
    el.addEventListener('click', () => api.invoke('show', r.ref));
    el.addEventListener('mouseenter', () => {
      selected = i;
      markResult();
    });
    box.appendChild(el);
  });
  markResult();
}

function markResult() {
  [...$('results').querySelectorAll('.result')].forEach((el, i) => el.classList.toggle('sel', i === selected));
}

// ---------------------------------------------------------------- browse
async function initBooks() {
  books = await api.invoke('get-books');
  const sel = $('bookSelect');
  books.forEach((b) => sel.add(new Option(b.name, b.index)));
  sel.addEventListener('change', () => loadChapter(Number(sel.value), 1));
  $('chapterSelect').addEventListener('change', () => loadChapter(Number(sel.value), Number($('chapterSelect').value)));
  if (!chapterView) loadChapter(42, 1); // John 1 until something is shown
}

// ---------------------------------------------------------------- feed & history
function addHeard(text, detection) {
  const feed = $('heard');
  feed.querySelector('.hint')?.remove();
  const item = document.createElement('div');
  item.className = 'heard-item';
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  item.innerHTML = `<span class="t">${time}</span><span class="x"></span>`;
  item.querySelector('.x').textContent = text;
  feed.appendChild(item);
  while (feed.children.length > 200) feed.firstChild.remove();
  feed.scrollTop = feed.scrollHeight;
  return item;
}

function markDetection(item, d) {
  item.classList.add('hit');
  const badge = document.createElement('div');
  badge.className = 'badge' + (d.autoProjected ? '' : ' suggest');
  badge.textContent = d.autoProjected ? `▶ Showed ${d.label} (${sourceName(d.source)})` : `Suggest: ${d.label} — click to show`;
  badge.addEventListener('click', () => api.invoke('show', d.ref));
  item.appendChild(badge);
  $('heard').scrollTop = $('heard').scrollHeight;
}

function renderHistory() {
  const box = $('history');
  box.innerHTML = '';
  if (!state.history.length) {
    box.innerHTML = '<div class="hint">Verses shown during this service appear here.</div>';
    return;
  }
  state.history.forEach((h) => {
    const el = document.createElement('div');
    el.className = 'hist-item';
    el.innerHTML = '<span class="l"></span><span class="src"></span>';
    el.firstChild.textContent = h.label;
    el.lastChild.textContent = `${h.source === 'manual' || h.source === 'step' ? 'operator' : 'voice'} · ${new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    el.addEventListener('click', () => api.invoke('show', h.ref));
    box.appendChild(el);
  });
}

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $('heard').classList.toggle('hidden', t.dataset.tab !== 'heard');
    $('history').classList.toggle('hidden', t.dataset.tab !== 'history');
  })
);

// ---------------------------------------------------------------- speech
function setStatus(text, error) {
  $('status').textContent = text;
  $('status').title = text;
  $('status').classList.toggle('error', !!error);
}

speech.addEventListener('status', (e) => {
  setStatus(e.detail.message);
  if (e.detail.state === 'ready' && state.selfTest?.length) runSelfTest();
  if (e.detail.state === 'ready') {
    $('micBtn').disabled = false;
    $('micLabel').textContent = speech.listening ? 'Listening' : 'Start listening';
  }
});
speech.addEventListener('error', (e) => setStatus(`Speech error: ${e.detail.message}`, true));
speech.addEventListener('listening', (e) => {
  $('micBtn').classList.toggle('on', e.detail.on);
  $('micLabel').textContent = e.detail.on ? 'Listening — stop' : 'Start listening';
  setStatus(e.detail.on ? 'Listening…' : 'Microphone off');
  if (!e.detail.on) $('meterFill').style.width = '0';
});

let levelFrame = 0;
speech.addEventListener('level', (e) => {
  if (++levelFrame % 2) return;
  const toPct = (v) => Math.min(100, Math.sqrt(v / 0.25) * 100);
  $('meterFill').style.width = `${toPct(e.detail.rms)}%`;
  $('meterFill').classList.toggle('speaking', e.detail.speaking);
  $('meterThresh').style.left = `${toPct(e.detail.threshold)}%`;
});

let pendingItem = null;
speech.addEventListener('speech', (e) => {
  if (e.detail.on && !pendingItem) {
    pendingItem = addHeard('…');
    pendingItem.classList.add('pending');
  }
});

speech.addEventListener('timing', (e) => {
  const rtf = e.detail.ms / 1000 / e.detail.seconds;
  if (speech.listening) setStatus(`Listening · ${e.detail.seconds.toFixed(1)} s of speech read in ${(e.detail.ms / 1000).toFixed(1)} s${rtf > 0.9 ? ' (laptop is busy — close other programs)' : ''}`);
});

speech.addEventListener('text', async (e) => {
  const item = pendingItem || addHeard('');
  pendingItem = null;
  item.classList.remove('pending');
  item.querySelector('.x').textContent = e.detail.text;
  $('heard').scrollTop = $('heard').scrollHeight;
  const detections = await api.invoke('transcript', e.detail.text);
  detections.forEach((d) => markDetection(item, d));
});

async function toggleMic() {
  if (!speech.ready) return;
  try {
    if (speech.listening) await speech.stop();
    else await speech.start(state.settings.micDeviceId);
  } catch (err) {
    setStatus(`Microphone error: ${err.message}. Check microphone permission for this app.`, true);
  }
}
$('micBtn').addEventListener('click', toggleMic);

async function listMics() {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const sel = $('micSelect');
    const current = state.settings.micDeviceId;
    sel.innerHTML = '';
    sel.add(new Option('Default microphone', ''));
    devices.forEach((d, i) => {
      if (d.deviceId === 'default') return;
      sel.add(new Option(d.label || `Microphone ${i + 1}`, d.deviceId));
    });
    sel.value = [...sel.options].some((o) => o.value === current) ? current : '';
  } catch {}
}
$('micSelect').addEventListener('change', async () => {
  await api.invoke('set-settings', { micDeviceId: $('micSelect').value });
  if (speech.listening) await speech.start($('micSelect').value);
});
navigator.mediaDevices.addEventListener('devicechange', listMics);

// ---------------------------------------------------------------- controls
$('prevBtn').addEventListener('click', () => api.invoke('step', -1));
$('nextBtn').addEventListener('click', () => api.invoke('step', 1));
$('blankBtn').addEventListener('click', () => api.invoke('blank'));
$('clearBtn').addEventListener('click', () => api.invoke('clear'));
const font = (d) => api.invoke('set-settings', { fontScale: Math.max(0.6, Math.min(1.6, +(state.settings.fontScale + d).toFixed(2))) });
$('smallerBtn').addEventListener('click', () => font(-0.1));
$('biggerBtn').addEventListener('click', () => font(0.1));
$('autoProject').addEventListener('change', (e) => api.invoke('set-settings', { autoProject: e.target.checked }));
$('detectQuotes').addEventListener('change', (e) => api.invoke('set-settings', { detectQuotes: e.target.checked }));

$('settingsBtn').addEventListener('click', async () => {
  renderBackgrounds(await api.invoke('list-backgrounds'));
  $('settings').showModal();
});
$('motion').addEventListener('change', (e) => api.invoke('set-settings', { motion: e.target.checked }));

function renderBackgrounds(list) {
  const grid = $('bgGrid');
  grid.innerHTML = '';
  const tile = (cls, id, label, thumb) => {
    const el = document.createElement('div');
    el.className = `bg-tile ${cls}`;
    el.dataset.id = id;
    if (thumb) el.style.backgroundImage = `url("${thumb}")`;
    const span = document.createElement('span');
    span.textContent = label;
    el.appendChild(span);
    grid.appendChild(el);
    return el;
  };
  list.forEach((b) => {
    const el = tile('', b.id, b.name, b.thumb);
    el.addEventListener('click', () => api.invoke('set-settings', { background: b.id }));
    if (b.user) {
      const del = document.createElement('button');
      del.className = 'del';
      del.type = 'button';
      del.title = 'Remove this picture';
      del.textContent = '×';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        renderBackgrounds(await api.invoke('remove-background', b.id));
      });
      el.appendChild(del);
    }
  });
  tile('none', 'none', 'No picture').addEventListener('click', () => api.invoke('set-settings', { background: 'none' }));
  tile('add', '', '+ Add your own picture…').addEventListener('click', async () => {
    const updated = await api.invoke('add-background');
    if (updated) renderBackgrounds(updated);
  });
  markBackgrounds();
}

function markBackgrounds() {
  if (!state) return;
  for (const el of $('bgGrid').children) el.classList.toggle('on', el.dataset.id === (state.settings.background || 'none'));
}
$('themeSelect').addEventListener('change', (e) => api.invoke('set-settings', { theme: e.target.value }));
$('verseNumbers').addEventListener('change', (e) => api.invoke('set-settings', { showVerseNumbers: e.target.checked }));
$('displaySelect').addEventListener('change', (e) => api.invoke('set-settings', { projectorDisplayId: e.target.value ? Number(e.target.value) : null }));
$('deviceSelect').addEventListener('change', async (e) => {
  await api.invoke('set-settings', { device: e.target.value });
  const wasListening = speech.listening;
  if (wasListening) await speech.stop();
  $('micBtn').disabled = true;
  speech.loadModel({ modelId: state.model, device: e.target.value });
});

function renderDisplays() {
  const sel = $('displaySelect');
  const value = state.settings.projectorDisplayId ? String(state.settings.projectorDisplayId) : '';
  sel.innerHTML = '';
  sel.add(new Option('Automatic (second screen if connected)', ''));
  state.displays.forEach((d) => sel.add(new Option(d.label, d.id)));
  sel.value = value;
  $('modelInfo').textContent = state.model ? `Speech model: ${state.model.split('/').pop()} — runs offline on this laptop.` : 'Speech model not installed.';
}

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || $('settings').open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowright' || k === 'arrowdown' || k === ' ') api.invoke('step', 1);
  else if (k === 'arrowleft' || k === 'arrowup') api.invoke('step', -1);
  else if (k === 'b') api.invoke('blank');
  else if (k === 'c') api.invoke('clear');
  else if (k === 'm') toggleMic();
  else if (k === '/') $('search').focus();
  else if (k === '+' || k === '=') font(0.1);
  else if (k === '-') font(-0.1);
  else return;
  e.preventDefault();
});

// ---------------------------------------------------------------- updates
let updateDismissed = null;
function renderUpdate(u) {
  if (!u) return;
  const bar = $('updateBar');
  const isMac = navigator.platform.toLowerCase().includes('mac');
  let text = '';
  let action = '';
  if (u.state === 'ready') {
    text = `Version ${u.version} is ready. It will install automatically when you close the app.`;
    action = 'Restart and update now';
  } else if (u.state === 'available') {
    text = `Version ${u.version} of Bible AI Projector is available.`;
    action = isMac ? 'Download update' : 'Get update';
  }
  const show = !!text && updateDismissed !== `${u.state}:${u.version}`;
  bar.classList.toggle('hidden', !show);
  if (show) {
    $('updateText').textContent = text;
    $('updateAction').textContent = action;
  }
  const info = {
    checking: 'Checking for updates…',
    none: 'You have the latest version.',
    downloading: `Downloading version ${u.version}… ${u.progress || 0}%`,
    ready: `Version ${u.version} will install when you close the app.`,
    available: `Version ${u.version} is available.`,
    error: u.message,
    dev: u.message,
  }[u.state];
  $('updateInfo').textContent = info || '';
  $('versionInfo').textContent = `Version ${u.current}`;
}
$('updateAction').addEventListener('click', () => {
  if (state.update?.state === 'ready' && !confirm('The app will close, update and reopen. Do this only when no verse needs to be on screen. Continue?')) return;
  api.invoke('install-update');
});
$('updateDismiss').addEventListener('click', () => {
  updateDismissed = `${state.update.state}:${state.update.version}`;
  $('updateBar').classList.add('hidden');
});
$('checkUpdateBtn').addEventListener('click', async () => renderUpdate(await api.invoke('check-update')));
api.on('update', (u) => {
  if (state) state.update = u;
  renderUpdate(u);
});

// ---------------------------------------------------------------- start
api.on('state', applyState);
api.on('detection', () => {}); // shown via the transcript reply
(async () => {
  applyState(await api.invoke('get-state'));
  renderUpdate(state.update);
  await initBooks();
  await listMics();
  if (state.model) {
    speech.loadModel({ modelId: state.model, device: state.settings.device });
  } else {
    setStatus('Speech model not installed — run "npm run download-model" once with internet.', true);
    $('micLabel').textContent = 'Voice unavailable';
  }
})();

// ---------------------------------------------------------------- developer self-test
// Feeds recorded audio through the same pipeline as the microphone.
async function runSelfTest() {
  const report = { transcripts: [], detections: [], timings: [] };
  speech.addEventListener('text', (e) => report.transcripts.push(e.detail.text));
  speech.addEventListener('timing', (e) => report.timings.push([e.detail.seconds, e.detail.ms]));
  api.on('state', (s) => console.log('[state]', s.passage ? s.passage.reference : '-'));
  const ctx = new AudioContext({ sampleRate: 16000 });
  for (const url of state.selfTest) {
    const buf = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const pcm = buf.getChannelData(0);
    console.log('[selftest] feeding', url, (pcm.length / 16000).toFixed(1), 's');
    speech.listening = true;
    for (let i = 0; i + 480 <= pcm.length; i += 480) {
      speech._onFrame(pcm.slice(i, i + 480));
      if (i % (480 * 33) === 0) await new Promise((r) => setTimeout(r, 1000 * 33 * 0.03 * 0.5)); // ~2x real time
    }
    for (let i = 0; i < 40; i++) speech._onFrame(new Float32Array(480));
  }
  const t0 = Date.now();
  while ((speech.busy || speech.queue.length) && Date.now() - t0 < 120000) await new Promise((r) => setTimeout(r, 250));
  await new Promise((r) => setTimeout(r, 1500));
  report.history = state.history.map((h) => `${h.label} [${h.source}]`).reverse();
  report.update = state.update;
  if (state.selfTestSettings) {
    $('settingsBtn').click();
    await new Promise((r) => setTimeout(r, 1200));
  }
  await api.invoke('selftest-done', report);
}
