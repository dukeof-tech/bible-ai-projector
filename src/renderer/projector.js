import { renderSlide } from './slide.js';
  const root = document.getElementById('slide');
  let last = null;
  const draw = (s) => { last = s; renderSlide(root, s); };
  window.api.invoke('get-state').then(draw);
  window.api.on('state', draw);
  window.addEventListener('resize', () => { if (last) { root.dataset.key = ''; renderSlide(root, last); } });
