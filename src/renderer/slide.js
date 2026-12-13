// Draws a verse slide and sizes the text to fill the screen without overflowing.
// Used by the projector window and by the operator's live preview.

export function backgroundUrl(bg) {
  if (!bg || bg === 'none') return null;
  if (bg.startsWith('user:')) return `app://bible/user-backgrounds/${encodeURIComponent(bg.slice(5))}`;
  return `app://bible/src/renderer/backgrounds/${bg}.jpg`;
}

export function renderSlide(root, state) {
  const s = state.settings || {};
  const bgUrl = backgroundUrl(s.background);
  root.className = `slide theme-${s.theme || 'classic'}`;
  root.classList.toggle('has-bg', !!bgUrl);
  root.classList.toggle('motion', !!bgUrl && s.motion !== false);
  root.classList.toggle('is-blank', !!state.blank);
  const hideText = state.blank || state.clear || !state.passage;
  root.classList.toggle('is-empty', hideText);

  let body = root.querySelector('.slide-body');
  if (!body) {
    root.innerHTML =
      '<div class="slide-bg"></div><div class="slide-bg next"></div><div class="slide-scrim"></div>' +
      '<div class="slide-body"><div class="slide-text"></div><div class="slide-ref"></div></div>';
    body = root.querySelector('.slide-body');
  }
  setBackground(root, bgUrl);
  const textEl = root.querySelector('.slide-text');
  const refEl = root.querySelector('.slide-ref');
  const key = hideText ? '' : `${state.passage.reference}|${s.showVerseNumbers}|${s.fontScale}|${s.theme}|${!!bgUrl}`;
  if (root.dataset.key === key) return;
  root.dataset.key = key;

  body.classList.remove('show');
  if (hideText) {
    textEl.textContent = '';
    refEl.textContent = '';
    return;
  }

  const p = state.passage;
  textEl.innerHTML = '';
  p.lines.forEach((line) => {
    const span = document.createElement('span');
    span.className = 'slide-line';
    if (s.showVerseNumbers && p.lines.length > 1) {
      const sup = document.createElement('sup');
      sup.textContent = line.verse;
      span.appendChild(sup);
    }
    span.appendChild(document.createTextNode(line.text + ' '));
    textEl.appendChild(span);
  });
  refEl.textContent = `${p.reference} (${p.translation})`;
  fit(root, textEl, refEl, s.fontScale || 1);
  requestAnimationFrame(() => body.classList.add('show'));
}

function fit(root, textEl, refEl, scale) {
  const W = root.clientWidth;
  const H = root.clientHeight;
  if (!W || !H) return;
  const padX = W * 0.06;
  const padY = H * 0.07;
  root.style.setProperty('--pad-x', `${padX}px`);
  root.style.setProperty('--pad-y', `${padY}px`);
  const refSize = Math.max(14, H * 0.045);
  refEl.style.fontSize = `${refSize}px`;
  const maxH = H - padY * 2 - refSize * 2.2;
  // Largest font that fits, capped so a short verse is not absurdly huge.
  let lo = 12;
  let hi = Math.max(24, H * 0.11 * scale);
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    textEl.style.fontSize = `${mid}px`;
    if (textEl.scrollHeight <= maxH && textEl.scrollWidth <= W - padX * 2 + 1) lo = mid;
    else hi = mid;
  }
  textEl.style.fontSize = `${Math.floor(lo)}px`;
}

// Cross-fades between pictures when the background changes.
function setBackground(root, url) {
  if (root.dataset.bg === (url || '')) return;
  root.dataset.bg = url || '';
  const layers = root.querySelectorAll('.slide-bg');
  const [shown, hidden] = layers[0].classList.contains('on') ? [layers[0], layers[1]] : [layers[1], layers[0]];
  if (!url) {
    shown.classList.remove('on');
    return;
  }
  const img = new Image();
  img.onload = () => {
    if (root.dataset.bg !== url) return;
    hidden.style.backgroundImage = `url("${url}")`;
    hidden.classList.add('on');
    shown.classList.remove('on');
  };
  img.src = url;
}
