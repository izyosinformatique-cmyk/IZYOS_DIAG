// Utilitaires d'interface et accès au moteur local
import { STATUS } from './tests.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const api = {
  async get(path) {
    const r = await fetch(path, { cache: 'no-store' });
    if (r.status === 401) { window.dispatchEvent(new Event('izyos-locked')); throw new Error('Application verrouillée'); }
    if (!r.ok) throw new Error(`${path} : HTTP ${r.status}`);
    return r.json();
  },
  async post(path, body, type = 'application/json') {
    const opt = { method: 'POST', headers: { 'Content-Type': type }, body: body == null ? '' : (typeof body === 'string' || body instanceof Blob ? body : JSON.stringify(body)) };
    const r = await fetch(path, opt);
    if (r.status === 401 && path !== '/api/login') { window.dispatchEvent(new Event('izyos-locked')); throw new Error('Application verrouillée'); }
    let j = null; try { j = await r.json(); } catch { /* vide */ }
    if (!r.ok) throw new Error((j && j.error) || `${path} : HTTP ${r.status}`);
    return j;
  },
};

/** Suit une tâche longue du moteur (PDF, benchmark) sans le bloquer */
export async function pollJob(id, { every = 1000, onTick = null, timeoutS = 300 } = {}) {
  const t0 = Date.now();
  for (;;) {
    await sleep(every);
    let st;
    try { st = await api.get(`/api/job?id=${encodeURIComponent(id)}`); }
    catch (e) { if (/verrouill/i.test(e.message)) throw e; st = null; }
    if (st && st.done) return st;
    onTick && onTick(st || {}, Math.round((Date.now() - t0) / 1000));
    if ((Date.now() - t0) / 1000 > timeoutS) throw new Error('délai dépassé');
  }
}

export function pill(status, extra = '') {
  const s = STATUS[status] || STATUS.untested;
  return `<span class="pill ${s.cls}">${status === 'running' ? '<i class="spin"></i>' : '<i class="dot"></i>'}${esc(s.label)}${extra ? ` <small>${esc(extra)}</small>` : ''}</span>`;
}

export function toast(msg, type = 'info', ms = 3500) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${type}`; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
}

let closeCurrentModal = null;
export function modal({ title, html, buttons = [{ label: 'Fermer', value: null }] }) {
  if (closeCurrentModal) closeCurrentModal(null); // jamais deux fenêtres superposées
  return new Promise(resolve => {
    let done = false;
    const finish = val => { if (done) return; done = true; closeCurrentModal = null; wrap.remove(); resolve(val); };
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><div class="modal-body">${html}</div><div class="modal-actions">${buttons.map((b, i) => `<button class="btn ${b.cls || (i === buttons.length - 1 ? 'primary' : 'ghost')}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(wrap);
    closeCurrentModal = finish;
    wrap.querySelectorAll('[data-i]').forEach(b => {
      b.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        const btn = buttons[+b.dataset.i];
        finish(typeof btn.value === 'function' ? btn.value(wrap) : btn.value);
      }, { once: true });
    });
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') finish(null); });
    setTimeout(() => wrap.querySelector('.modal-actions .primary, .modal-actions button:last-child')?.focus(), 30);
  });
}

/**
 * Liste de contrôle à 3/4 états. items: [{key, label, hint, opts}] ; state: objet {key: 'ok'|'warn'|'fail'|'na'}
 */
export function checklist(container, items, state, onChange) {
  const LBL = { ok: '✓ OK', warn: '⚠ Léger', fail: '✗ Défaut', na: 'N/A' };
  container.classList.add('checklist');
  const canAll = items.filter(it => (it.opts || ['ok']).includes('ok')).length >= 2;
  container.innerHTML = (canAll ? `<div class="ck-all"><button class="btn ghost small" data-all="ok" title="Met « OK » sur tous les points pas encore notés ; ceux déjà marqués Léger ou Défaut sont conservés">✓ Tout OK</button></div>` : '') + items.map(it => `
    <div class="ck-row" data-key="${esc(it.key)}">
      <div class="ck-label">${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</div>
      <div class="ck-opts">${(it.opts || ['ok', 'warn', 'fail']).map(o => `<button class="ck ${o} ${state[it.key] === o ? 'on' : ''}" data-v="${o}">${LBL[o]}</button>`).join('')}</div>
    </div>`).join('');
  container.onclick = e => {
    if (e.target.closest('[data-all]')) {
      for (const it of items) if (!state[it.key] && (it.opts || ['ok']).includes('ok')) state[it.key] = 'ok';
      $$('.ck-row', container).forEach(row => $$('button.ck', row).forEach(x => x.classList.toggle('on', x.dataset.v === state[row.dataset.key])));
      onChange && onChange(state);
      return;
    }
    const b = e.target.closest('button.ck'); if (!b) return;
    const key = b.closest('.ck-row').dataset.key;
    state[key] = state[key] === b.dataset.v ? undefined : b.dataset.v;
    if (state[key] === undefined) delete state[key];
    $$('button.ck', b.parentElement).forEach(x => x.classList.toggle('on', x.dataset.v === state[key]));
    onChange && onChange(state);
  };
}

/** Synthèse d'une checklist → {status, defects} */
export function checklistResult(items, state) {
  let status = 'ok', answered = 0; const defects = [];
  for (const it of items) {
    const v = state[it.key];
    if (!v) continue;
    answered++;
    if (v === 'fail') { status = 'fail'; defects.push({ text: it.defect || `${it.label} : défaut` }); }
    else if (v === 'warn') { if (status !== 'fail') status = 'warn'; defects.push({ text: it.defect ? `${it.defect} (léger)` : `${it.label} : défaut léger` }); }
  }
  return { status: answered ? status : null, defects, answered, complete: answered === items.length };
}

export function fmtNum(v, d = 0) { return v == null || isNaN(v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }); }

/** Mini graphique SVG multi-séries */
export function lineChart(series, { w = 640, h = 180, max = null, min = 0, unit = '' } = {}) {
  const all = series.flatMap(s => s.data).filter(v => v != null);
  const hi = max ?? Math.max(10, ...all) * 1.1, lo = min;
  const n = Math.max(2, ...series.map(s => s.data.length));
  const x = i => 36 + (i / (n - 1)) * (w - 46), y = v => 10 + (1 - (v - lo) / (hi - lo)) * (h - 30);
  const grid = [0, 0.25, 0.5, 0.75, 1].map(f => { const v = lo + f * (hi - lo); return `<line x1="36" x2="${w - 10}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="30" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}${unit}</text>`; }).join('');
  const lines = series.map(s => {
    const pts = s.data.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
    return pts ? `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round"/>` : '';
  }).join('');
  const legend = series.map((s, i) => `<g transform="translate(${44 + i * 170},${h - 6})"><rect width="12" height="4" y="-4" fill="${s.color}"/><text x="18" y="0">${esc(s.name)}</text></g>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}">${grid}${lines}${legend}</svg>`;
}

/** Flux en direct du moteur (Server-Sent Events). Renvoie une fonction d'arrêt.
 *  onData(objet, id) à chaque mesure ; onEnd(info) à la fin ; onFail() si le flux ne s'ouvre pas (repli). */
export function liveStream(url, { onData, onEnd, onInfo, onFail } = {}) {
  let es = null, closed = false, fails = 0;
  const open = () => {
    if (closed) return;
    es = new EventSource(url, { withCredentials: true });
    es.onmessage = e => { fails = 0; try { onData && onData(JSON.parse(e.data), e.lastEventId); } catch (err) { console.error(err); } };
    es.addEventListener('info', e => { try { onInfo && onInfo(JSON.parse(e.data)); } catch { /* */ } });
    es.addEventListener('end', e => { closed = true; es.close(); try { onEnd && onEnd(JSON.parse(e.data)); } catch { onEnd && onEnd({}); } });
    es.onerror = () => { if (closed) return; if (++fails >= 4) { closed = true; es.close(); onFail && onFail(); } };
  };
  open();
  return () => { closed = true; if (es) es.close(); };
}

/** Travail CPU dans des Web Workers (benchmark et test de charge) */
const WORKER_SRC = `onmessage=e=>{const end=performance.now()+e.data.ms;let n=0,x=0;while(performance.now()<end){for(let i=1;i<25000;i++){x+=Math.sqrt(i*1.0001)*Math.sin(i)/i;}n++;}postMessage({n:n,x:x});}`;
export function cpuWork(threads, ms) {
  const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'application/javascript' }));
  const workers = [];
  const p = Promise.all(Array.from({ length: threads }, () => new Promise(res => {
    const w = new Worker(url); workers.push(w);
    w.onmessage = e => { res(e.data.n); w.terminate(); };
    w.postMessage({ ms });
  })));
  return { promise: p.then(arr => { URL.revokeObjectURL(url); return arr.reduce((a, b) => a + b, 0); }), stop: () => workers.forEach(w => w.terminate()) };
}
