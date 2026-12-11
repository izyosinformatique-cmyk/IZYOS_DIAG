// Test pavé tactile : couverture de la surface, clics, double-clic, défilements, zoom, glisser
import { checklist, checklistResult } from '../ui.js';
import { PLATFORM } from '../tests.js';

const GX = 12, GY = 7;
const GESTURES = [
  ['move', 'Déplacement (70 % de la zone)'], ['left', 'Clic gauche'], ['right', 'Clic droit'], ['dbl', 'Double-clic'],
  ['vscroll', 'Défilement vertical (2 doigts)'], ['hscroll', 'Défilement horizontal'], ['zoom', 'Zoom (pincer)'], ['drag', 'Glisser (clic maintenu)'],
];
const REQUIRED = ['move', 'left', 'right', 'vscroll'];
const ITEMS = [
  { key: 'buttons', label: 'Boutons physiques (si présents) : clic franc', opts: ['ok', 'warn', 'fail', 'na'], defect: 'Boutons du pavé tactile défectueux' },
  { key: 'surface', label: 'Surface : glisse sans accroche, pas de saut du curseur', defect: 'Surface / suivi du pavé tactile défectueux' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.cells = d.cells || [];
    d.gestures = d.gestures || {};
    d.checks = d.checks || {};
    el.innerHTML = `
      <div class="card">
        <p class="muted">Utilisez <b>uniquement le pavé tactile</b> dans la zone ci-dessous : balayez toute la surface, cliquez (gauche, droit, double), faites défiler à deux doigts, pincez pour zoomer et glissez avec clic maintenu.</p>
        <div class="tp-zone" id="tp"><canvas id="tp-c"></canvas><div class="tp-hint">Zone de test du pavé tactile</div></div>
        <div class="chips" id="tp-g"></div>
        <p class="muted small">Un geste non détecté mais qui fonctionne ailleurs (ex. zoom dans une photo) ? Cliquez sur sa pastille pour le valider à la main ; un 2e clic le marque « non testable » (il ne compte plus). Test à la souris (PC fixe, pavé absent) : « Mode souris » écarte le pincement et les défilements à deux doigts.${PLATFORM === 'linux' ? ' <b>Sous Linux (X11 : Mint, Ubuntu en session Xorg…), le pincement n\'est pas transmis aux pages web</b> : testez le zoom dans le visionneur d\'images, puis cliquez sur « Zoom (pincer) ».' : ''}</p>
        <div class="row wrap gap"><button class="btn ghost" id="tp-reset">↺ Réinitialiser</button><button class="btn ghost" id="tp-mouse">🖱️ Mode souris</button></div>
      </div>
      <div class="card"><h4>Validation</h4><div id="tp-ck"></div></div>`;
    const zone = el.querySelector('#tp'), cv = el.querySelector('#tp-c'), g = cv.getContext('2d');
    let last = null, dragging = false, downAt = null;
    const resize = () => { cv.width = zone.clientWidth; cv.height = zone.clientHeight; paintGrid(); };
    const paintGrid = () => {
      g.clearRect(0, 0, cv.width, cv.height);
      const cw = cv.width / GX, ch = cv.height / GY;
      g.fillStyle = 'rgba(0,176,240,.18)';
      d.cells.forEach(k => { const x = k % GX, y = Math.floor(k / GX); g.fillRect(x * cw + 1, y * ch + 1, cw - 2, ch - 2); });
      g.strokeStyle = 'rgba(0,32,96,.08)';
      for (let i = 1; i < GX; i++) { g.beginPath(); g.moveTo(i * cw, 0); g.lineTo(i * cw, cv.height); g.stroke(); }
      for (let j = 1; j < GY; j++) { g.beginPath(); g.moveTo(0, j * ch); g.lineTo(cv.width, j * ch); g.stroke(); }
    };
    const chips = () => {
      const cov = Math.round((d.cells.length / (GX * GY)) * 100);
      el.querySelector('#tp-g').innerHTML = GESTURES.map(([k, l]) => { const v = d.gestures[k]; return `<span class="chip click ${v === 'na' ? 'na' : v ? 'ok' : ''}" data-g="${k}" title="Clic : valider à la main → non testable → annuler"${v === 'na' ? ' style="opacity:.55;text-decoration:line-through"' : ''}>${v === 'na' ? '–' : v ? '✓' : '○'} ${l}${k === 'move' ? ` (${cov} %)` : ''}${v === 'manual' ? ' (manuel)' : v === 'na' ? ' (non testable)' : ''}</span>`; }).join('');
    };
    const mark = k => { if (!d.gestures[k] || d.gestures[k] === 'na') { d.gestures[k] = true; chips(); evaluate(); ctx.save(); } };
    const evaluate = () => {
      const r = checklistResult(ITEMS, d.checks);
      const na = GESTURES.filter(([k]) => d.gestures[k] === 'na').length;
      const done = GESTURES.filter(([k]) => d.gestures[k] && d.gestures[k] !== 'na').length;
      const miss = REQUIRED.filter(k => !d.gestures[k]);
      const defects = [...r.defects];
      if (!Object.keys(d.gestures).length && !r.status) return;
      let st = r.status === 'fail' ? 'fail' : miss.length ? 'warn' : (r.status || 'ok');
      if (miss.length) defects.push({ text: `Gestes non validés : ${miss.map(k => GESTURES.find(x => x[0] === k)[1]).join(', ')}` });
      ctx.suggest(st, `${done}/${GESTURES.length - na} gestes détectés${na ? ` (${na} non testable${na > 1 ? 's' : ''})` : ''} · couverture ${Math.round((d.cells.length / (GX * GY)) * 100)} %`, defects);
    };
    zone.addEventListener('pointermove', e => {
      const rc = zone.getBoundingClientRect();
      const sc = rc.width / (zone.clientWidth || rc.width) || 1; // zoom de l'interface
      const x = (e.clientX - rc.left) / sc, y = (e.clientY - rc.top) / sc;
      const k = Math.min(GY - 1, Math.floor((y / rc.height) * GY)) * GX + Math.min(GX - 1, Math.floor((x / rc.width) * GX));
      if (k >= 0 && !d.cells.includes(k)) { d.cells.push(k); paintGrid(); chips(); if (d.cells.length >= GX * GY * 0.7) mark('move'); }
      if (last) { g.strokeStyle = dragging ? '#002060' : '#00B0F0'; g.lineWidth = dragging ? 4 : 2; g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(x, y); g.stroke(); }
      last = { x, y };
      if (dragging && downAt && Math.hypot(x * sc - downAt.x, y * sc - downAt.y) > 80) mark('drag');
    });
    zone.addEventListener('pointerleave', () => { last = null; });
    zone.addEventListener('pointerdown', e => { const rc = zone.getBoundingClientRect(); if (e.button === 0) { dragging = true; downAt = { x: e.clientX - rc.left, y: e.clientY - rc.top }; } });
    window.addEventListener('pointerup', function up() { dragging = false; });
    zone.addEventListener('click', () => mark('left'));
    zone.addEventListener('dblclick', () => mark('dbl'));
    zone.addEventListener('contextmenu', e => { e.preventDefault(); mark('right'); });
    zone.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey) return mark('zoom');
      if (Math.abs(e.deltaY) > 0) mark('vscroll');
      if (Math.abs(e.deltaX) > 0 || (e.shiftKey && e.deltaY)) mark('hscroll');
    }, { passive: false });
    el.querySelector('#tp-g').onclick = e => {
      const c = e.target.closest('[data-g]'); if (!c || c.dataset.g === 'move') return;
      const k = c.dataset.g;
      if (!d.gestures[k]) d.gestures[k] = 'manual'; else if (d.gestures[k] !== 'na') d.gestures[k] = 'na'; else delete d.gestures[k];
      chips(); evaluate(); ctx.save();
    };
    el.querySelector('#tp-reset').onclick = () => { d.cells = []; d.gestures = {}; resize(); chips(); ctx.save(); };
    el.querySelector('#tp-mouse').onclick = () => { for (const k of ['zoom', 'hscroll', 'vscroll']) if (!d.gestures[k] || d.gestures[k] === 'manual') d.gestures[k] = 'na'; chips(); evaluate(); ctx.save(); };
    checklist(el.querySelector('#tp-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    const ro = new ResizeObserver(resize); ro.observe(zone);
    chips();
    return () => ro.disconnect();
  },
};
