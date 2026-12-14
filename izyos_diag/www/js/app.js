// IZYOS Diagnostic — application principale
import { $, $$, esc, api, pill, toast, modal, sleep, cpuWork, fmtNum, pollJob } from './ui.js';
import {
  TESTS, TEST_BY_ID, STATUS, setPlatform, PLATFORM, DECISIONS, KINDS, testMode, pcName, decisionOf, FORMS, applicable, computeScore, mergeSettings, defaultSettings,
  evalDevices, evalMemory, evalStorage, evalBattery, evalThermal, evalNetwork, evalActivation, evalPerf, evalSecurity, evalUpdates, presaleItems, isInternal, gpuKind, fmtGHz, fmtCache, fmtDate, fmtMin,
} from './tests.js';
import { buildReport, reportFileName } from './report.js';
import { CHANGELOG } from './changelog.js';
import screen from './modules/screen.js';
import keyboard from './modules/keyboard.js';
import audio from './modules/audio.js';
import microphone from './modules/microphone.js';
import charger from './modules/charger.js';
import webcam from './modules/webcam.js';
import touchpad from './modules/touchpad.js';
import ports from './modules/ports.js';
import cooling from './modules/cooling.js';
import cosmetic from './modules/cosmetic.js';

const MODULES = { screen, keyboard, audio, microphone, webcam, touchpad, ports, charger, cooling };
const DESCR = {
  screen: 'Couleurs plein écran, pixels morts, luminosité, dégradés et contraste.',
  keyboard: 'Chaque touche est détectée physiquement. Repérez les touches défectueuses, les rebonds et le rétroéclairage.',
  touchpad: 'Surface, clics, défilement à deux doigts, zoom et glisser-déposer détectés automatiquement.',
  audio: 'Haut-parleurs à 3 volumes, gauche / droite, balayage pour détecter les grésillements + analyse automatique.',
  microphone: 'Niveau capté en direct, enregistrement et réécoute.',
  webcam: 'Aperçu en direct, résolution et détection d\'image noire ou figée.',
  ports: 'Détection réelle des branchements USB-A, USB-C, sortie vidéo et Ethernet.',
  cooling: 'Charge processeur 100 % et suivi des températures / fréquences pour juger le refroidissement.',
  charger: 'Branchez puis débranchez le chargeur : le passage secteur / batterie et la vitesse de charge sont détectés automatiquement.',
};

const K = d => `kind=${(d && d.kind) || 'refurb'}`;
const S = { homeKind: null, histKind: 'all', starting: false, settings: defaultSettings(), config: {}, sys: null, sysPromise: null, diags: [], diag: null, view: 'home', step: 'ident', cleanup: null, autoRunning: false, prev: null };
const main = () => $('#main');

// ------------------------------------------------------------------ persistance
let saveTimer = 0;
// champ référence : « Fiche d'intervention » pour les PC clients, référence / lot sinon
const REF_LABEL = k => k === 'repair' ? 'Fiche d\'intervention' : 'Référence interne / lot';
const REF_HINT = k => k === 'repair' ? 'FIxxxx-xxxx' : 'Fournisseurs, clients…';
function summaryOf(d) {
  const sc = computeScore(d, S.settings);
  return {
    id: d.id, createdAt: d.createdAt, updatedAt: d.updatedAt, completedAt: d.completedAt || null,
    serial: d.serial, manufacturer: d.system?.manufacturer || '', model: d.system?.model || '', formFactor: d.formFactor,
    technician: d.technician, phase: d.phase, previousId: d.previousId || null, ref: d.ref || '',
    kind: d.kind || 'refurb', customer: d.customer?.name || '', issue: d.issue || '',
    score: sc.score, coverage: sc.coverage, decision: d.finalDecision || sc.decision, cosmetic: sc.cosmetic ? sc.cosmetic.text : null,
    report: d.report || null, done: !!d.completedAt,
  };
}
async function saveNow() {
  const d = S.diag; if (!d) return;
  d.updatedAt = new Date().toISOString();
  try {
    const w = await api.post(`/api/diag?id=${d.id}&${K(d)}`, d);
    const sm = summaryOf(d);
    await api.post(`/api/diag/summary?id=${d.id}&${K(d)}`, sm);
    const i = S.diags.findIndex(x => x.id === d.id);
    if (i >= 0) S.diags[i] = sm; else S.diags.unshift(sm);
    $('#savestate') && ($('#savestate').textContent = w && w.pending ? `Gardé sur le PC ${new Date().toLocaleTimeString('fr-FR')} (envoi au NAS au retour du réseau)` : `Enregistré ${new Date().toLocaleTimeString('fr-FR')}`);
  } catch (e) { toast(`Enregistrement impossible : ${e.message}`, 'error'); }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 600); refreshSide(); }
async function saveSettings() { await api.post('/api/settings', S.settings); }
async function loadDiags() { try { S.diags = (await api.get('/api/diags')).map(x => ({ ...x, kind: x.kind || 'refurb' })).filter(x => x.kind !== 'test' || testMode()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')); } catch { S.diags = []; } }
const newId = () => { const n = new Date(); const p = x => String(x).padStart(2, '0'); return `DG${n.getFullYear()}${p(n.getMonth() + 1)}${p(n.getDate())}-${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`; };
const fmtDay = iso => { if (!iso) return ''; const [y, m, j] = String(iso).split('-'); return j ? `${j}/${m}/${y}` : iso; };
const appVersion = () => S.config.version ? `v${S.config.version} du ${fmtDay(S.config.date)}` : '';

// ------------------------------------------------------------------ zoom (écrans Windows à 125 % / 150 %)
const ZOOM_KEY = 'izyosZoom';
const zoomPref = () => { try { return localStorage.getItem(ZOOM_KEY) || 'auto'; } catch { return 'auto'; } };
function autoZoom() {
  // l'interface est prévue pour ~1300 × 720 px : on réduit si la fenêtre est plus petite
  return Math.max(0.5, Math.min(1, window.innerWidth / 1300, window.innerHeight / 720));
}
function applyZoom() {
  const pref = zoomPref();
  const z = pref === 'auto' ? autoZoom() : Math.max(0.5, Math.min(1.5, +pref || 1));
  document.documentElement.style.setProperty('--zoom', z);
  document.body.classList.toggle('zoomed', Math.abs(z - 1) > 0.001);
  document.body.classList.toggle('narrow', window.innerWidth / z < 1100);
  const v = $('#zoom-val'); if (v) v.textContent = `${pref === 'auto' ? 'Auto ' : ''}${Math.round(z * 100)} %`;
  window.dispatchEvent(new Event('izyos-zoom'));
}
function setZoom(dir) {
  let cur = zoomPref() === 'auto' ? autoZoom() : +zoomPref();
  if (dir === 'auto') { try { localStorage.setItem(ZOOM_KEY, 'auto'); } catch { /* */ } return applyZoom(); }
  cur = Math.round((cur + (dir === '+' ? 0.1 : -0.1)) * 10) / 10;
  cur = Math.max(0.5, Math.min(1.5, cur));
  try { localStorage.setItem(ZOOM_KEY, String(cur)); } catch { /* */ }
  applyZoom();
}
window.addEventListener('resize', () => applyZoom());

// ------------------------------------------------------------------ notes de version
function showChangelog() {
  const html = CHANGELOG.map((v, i) => `<div class="cl-ver ${i === 0 ? 'cur' : ''}"><h4>Version ${esc(v.version)} <small>du ${esc(v.date)}</small>${i === 0 ? ' <span class="tag">actuelle</span>' : ''}</h4><ul>${v.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('');
  try { localStorage.setItem('izyosSeenVersion', CHANGELOG[0].version); } catch { /* */ }
  return modal({ title: 'Notes de version — IZYOS Diagnostic', html: `<div class="changelog">${html}</div>`, buttons: [{ label: 'Fermer', value: null }] });
}
function changelogIfNew() {
  let seen = null; try { seen = localStorage.getItem('izyosSeenVersion'); } catch { /* */ }
  if (seen !== CHANGELOG[0].version) setTimeout(showChangelog, 600);
}

// ------------------------------------------------------------------ plein écran
const autoFs = () => { try { return localStorage.getItem('izyosAutoFs') !== '0'; } catch { return true; } };
// Fenêtre propre de l'application (Windows) : le plein écran est celui de la fenêtre, piloté par le moteur.
// L'API plein écran du navigateur est redirigée pour que les tests (écran…) fonctionnent sans changement.
const isNative = () => !!(S.config && S.config.native && window.pywebview && window.pywebview.api);
(() => {
  let full = false;
  const nativeOk = () => !!(window.pywebview && window.pywebview.api && window.pywebview.api.fullscreen);
  const fire = () => document.dispatchEvent(new Event('fullscreenchange'));
  const origReq = Element.prototype.requestFullscreen, origExit = document.exitFullscreen && document.exitFullscreen.bind(document);
  const origEl = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement');
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => (nativeOk() ? (full ? document.documentElement : null) : origEl.get.call(document)) });
  Element.prototype.requestFullscreen = function (...a) {
    if (!nativeOk()) return origReq.apply(this, a);
    return window.pywebview.api.fullscreen(true).then(v => { full = !!v; fire(); });
  };
  document.exitFullscreen = () => {
    if (!nativeOk()) return origExit ? origExit() : Promise.resolve();
    return window.pywebview.api.fullscreen(false).then(v => { full = !!v; fire(); });
  };
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && full && nativeOk()) document.exitFullscreen(); }, true);
})();
function enterFullscreen() { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); }
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else enterFullscreen(); }
document.addEventListener('fullscreenchange', () => {
  const b = $('#fs-btn'); if (b) b.innerHTML = document.fullscreenElement ? '🗗 Fenêtre' : '⛶ Plein écran';
});
const activeTechs = () => S.settings.technicians.filter(t => t.active !== false);

// ------------------------------------------------------------------ navigation
function cleanup() { S.manualTok = null; if (S.cleanup) { try { S.cleanup(); } catch { /* */ } S.cleanup = null; } }
function go(view, step) {
  cleanup();
  const m = main(); m.onclick = null; m.oninput = null; m.onchange = null;
  S.view = view; if (step) S.step = step;
  $$('#topnav [data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === view || (view === 'diag' && b.dataset.go === 'home')));
  ({ home: renderHome, diag: renderDiag, history: renderHistory, settings: renderSettings })[view]();
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------ accueil
function renderHome() {
  const sys = S.sys;
  const techOpts = activeTechs().map(t => `<option ${S.lastTech === t.name ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const mine = sys ? S.diags.filter(x => x.serial && x.serial === sys.serial) : [];
  const running = mine.find(x => !x.done);
  const open = S.diag || null; // diagnostic ouvert (même terminé) : retour direct sans passer par le moteur
  main().innerHTML = `
    ${S.config.dataWarning ? `<div class="alert warn data-warn">⚠ ${esc(S.config.dataWarning)} Les diagnostics de cette session ne seront pas sur le NAS : relancez l'application quand le réseau est disponible.</div>` : ''}
    ${open ? `<div class="back-diag"><span>📋 Diagnostic ouvert : <b>${esc(pcName(open.system?.manufacturer, open.system?.model))}</b> — S/N ${esc(open.serial || '—')} · ${esc(KINDS[open.kind || 'refurb'].short)}</span><button class="btn primary" id="h-back">↩ Revenir au diagnostic</button></div>` : ''}
    <section class="hero">
      <div class="hero-l">
        <h1>Diagnostic &amp; reconditionnement</h1>
        <p>Identification automatique, tests matériels réels, contrôle esthétique, notation sur 100 et rapport PDF.</p>
        <div class="kind-title">Type de diagnostic <em>— à choisir avant chaque diagnostic</em></div>
        <div class="kind-choice ${testMode() ? 'three' : ''}" id="h-kind">${Object.entries(KINDS).filter(([, v]) => !v.hidden || testMode()).map(([k, v]) => `<button type="button" class="kind ${S.homeKind === k ? 'on' : ''}" data-kind="${k}"><i class="k-check"></i><span class="k-ic">${v.icon}</span><b>${v.label}</b><small>${v.hint}</small></button>`).join('')}</div>
        <div class="hero-form">
          <label>Technicien<select id="h-tech">${techOpts || '<option value="">— Ajoutez un technicien dans Paramètres —</option>'}</select></label>
          <label><span id="h-ref-l">${REF_LABEL(S.homeKind)}</span><input id="h-ref" placeholder="${REF_HINT(S.homeKind)}"></label>
        </div>
        <div class="hero-form repair-fields" id="h-repair" ${S.homeKind === 'repair' ? '' : 'hidden'}>
          <label>Nom du client<input id="h-cust" placeholder="Nom, prénom ou société"></label>
          <label class="wide">Panne signalée par le client<input id="h-issue" placeholder="ex. surchauffe, s'éteint tout seul, écran noir…"></label>
        </div>
        <button class="btn-launch" id="h-go"><span>▶</span> LANCER UN DIAGNOSTIC COMPLET</button>
        ${running ? `<button class="btn ghost light" id="h-resume">↻ Reprendre le diagnostic en cours de ce PC (${esc(fmtDate(running.updatedAt))})</button>` : ''}
        ${S.config.isAdmin === false ? `<div class="alert warn">⚠ Le moteur ne tourne pas en administrateur : SMART, batterie, températures et benchmarks seront limités. Relancez l'application et ${PLATFORM === 'windows' ? 'acceptez la demande d\'autorisation de Windows' : 'saisissez le mot de passe administrateur'}.</div>` : ''}
      </div>
      <div class="hero-r card" id="h-pc">${sys ? pcCard(sys, mine) : '<div class="loading"><i class="spin"></i> Identification de ce PC…</div>'}</div>
    </section>
    <section class="card">
      <div class="row between"><h3>Derniers diagnostics</h3><button class="btn ghost" data-go="history">Tout l'historique →</button></div>
      ${historyTable(S.diags.slice(0, 6))}
    </section>`;
  $('#h-kind').onclick = e => {
    const b = e.target.closest('[data-kind]'); if (!b) return;
    S.homeKind = b.dataset.kind;
    $$('#h-kind .kind').forEach(x => x.classList.toggle('on', x === b));
    $('#h-kind').classList.remove('need');
    const rep = S.homeKind === 'repair';
    $('#h-repair').hidden = !rep;
    $('#h-ref-l').textContent = REF_LABEL(S.homeKind);
    $('#h-ref').placeholder = REF_HINT(S.homeKind);
  };
  $('#h-go').onclick = () => startDiagnostic();
  if (open) $('#h-back').onclick = () => go('diag');
  if (running) $('#h-resume').onclick = () => openDiag(running.id, running.kind);
  bindHistoryActions(main());
  main().querySelector('[data-go="history"]').onclick = () => go('history');
}
function pcCard(sys, mine) {
  const cpu = (sys.cpu || [])[0] || {};
  return `<div class="pc-head"><span class="pc-ic">${sys.formFactor === 'laptop' ? '💻' : sys.formFactor === 'aio' ? '🖥️' : '🖥'}</span>
      <div><small>CE PC</small><b>${esc(pcName(sys.manufacturer, sys.model))}</b><span>S/N ${esc(sys.serial || '—')}${sys.serialValid ? '' : ' <em class="txt-warn">(non renseigné)</em>'}</span></div></div>
    <dl class="spec">
      <dt>Processeur</dt><dd>${esc(cpu.name || '—')}</dd>
      <dt>Mémoire</dt><dd>${sys.ram ? `${sys.ram.totalGB} Go ${esc((sys.ram.modules[0] || {}).type || '')}` : '—'}</dd>
      <dt>Stockage</dt><dd>${esc((sys.disks || []).map(d => `${d.sizeGB} Go ${d.mediaType || ''}`).join(' + ') || '—')}</dd>
      <dt>Système</dt><dd>${esc(sys.os?.caption || '—')} ${esc(sys.os?.displayVersion || '')}</dd>
    </dl>
    ${mine.length ? `<div class="alert info">Ce PC a déjà ${mine.length} diagnostic(s). Dernier : ${esc(KINDS[mine[0].kind]?.short || '')} — ${mine[0].score}/100 — ${esc(decisionOf(mine[0].decision, mine[0].kind).label)} (${esc(fmtDate(mine[0].updatedAt))}).</div>` : ''}`;
}

// ------------------------------------------------------------------ démarrage d'un diagnostic
async function startDiagnostic(opts = {}) {
  if (S.starting) return;
  const kind = opts.kind || S.homeKind;
  if (!kind) {
    toast('Choisissez d\'abord le type : « PC à reconditionner » ou « PC client à réparer ».', 'error', 5000);
    const k = $('#h-kind'); if (k) { k.classList.remove('need'); void k.offsetWidth; k.classList.add('need'); }
    return;
  }
  const tech = $('#h-tech')?.value || opts.technician || '';
  if (!tech) {
    const t = await pickTechnician(); if (!t) return;
    return startDiagnostic({ ...opts, kind, technician: t });
  }
  S.starting = true;
  try { await startDiagnosticRun(opts, kind, tech); } finally { S.starting = false; }
}
async function startDiagnosticRun(opts, kind, tech) {
  S.lastTech = tech;
  const val = id => ($(id)?.value || '').trim();
  const d = {
    id: newId(), version: 2, kind, createdAt: new Date().toISOString(), updatedAt: null, completedAt: null,
    customer: kind === 'repair' ? { name: val('#h-cust') || opts.customer?.name || '' } : null,
    issue: kind === 'repair' ? (val('#h-issue') || opts.issue || '') : '',
    technician: tech, ref: val('#h-ref') || opts.ref || '', phase: opts.previousId ? 'after_repair' : 'initial', previousId: opts.previousId || null,
    system: null, serial: '', formFactor: 'laptop', tests: {}, cosmetic: { items: {}, photos: [] }, notes: '', finalDecision: null, decisionNote: '',
  };
  S.diag = d; S.prev = null; S.homeKind = null;
  go('diag', 'ident');
  try {
    if (!S.sys) { setIdentLoading(true); S.sys = await (S.sysPromise || api.get('/api/system')); }
    d.system = S.sys; d.serial = S.sys.serialValid ? S.sys.serial : ''; d.formFactor = S.sys.formFactor || 'desktop';
  } catch (e) { toast(`Identification impossible : ${e.message}`, 'error'); d.system = {}; }
  // historique de ce PC → contrôle après réparation ?
  if (!d.previousId && d.serial) {
    const prev = S.diags.filter(x => x.serial === d.serial && x.id !== d.id && x.kind === d.kind);
    if (prev.length) {
      const last = prev[0];
      const ans = await modal({
        title: 'Ce PC est déjà connu',
        html: `<p>${prev.length} diagnostic(s) existe(nt) pour le n° de série <b>${esc(d.serial)}</b>. Le dernier date du ${esc(fmtDate(last.updatedAt))} (score ${last.score}/100, ${esc(decisionOf(last.decision, last.kind).label)}).</p><p>S'agit-il d'un <b>contrôle après réparation</b> ? Le rapport comparera alors les résultats avant / après.</p>`,
        buttons: [{ label: 'Non, nouveau diagnostic', value: 'new', cls: 'ghost' }, { label: 'Oui, contrôle après réparation', value: 'after' }],
      });
      if (ans === 'after') { d.previousId = last.id; d.phase = 'after_repair'; }
    }
  }
  if (d.previousId) { try { S.prev = await api.get(`/api/diag?id=${d.previousId}&${K(d)}`); } catch { S.prev = null; } }
  await saveNow();
  S.step = d.serial ? 'auto' : 'ident';
  if (!d.serial) toast('N° de série absent du BIOS : saisissez celui de l\'étiquette. Les tests automatiques démarrent.', 'info', 6000);
  renderDiag();
  runAutoTests();
}
function pickTechnician() {
  const t = activeTechs();
  if (!t.length) { toast('Ajoutez d\'abord un technicien dans les paramètres.', 'error'); go('settings'); return Promise.resolve(null); }
  return modal({ title: 'Technicien', html: `<label>Qui réalise le diagnostic ?<select id="m-tech">${t.map(x => `<option>${esc(x.name)}</option>`).join('')}</select></label>`, buttons: [{ label: 'Annuler', value: null, cls: 'ghost' }, { label: 'Continuer', value: w => w.querySelector('#m-tech').value }] });
}
async function openDiag(id, kind) {
  try {
    kind = kind || (S.diags.find(x => x.id === id) || {}).kind || 'refurb';
    S.diag = await api.get(`/api/diag?id=${id}&kind=${kind}`);
    S.diag.kind = S.diag.kind || kind;
    S.prev = S.diag.previousId ? await api.get(`/api/diag?id=${S.diag.previousId}&${K(S.diag)}`).catch(() => null) : null;
    go('diag', S.diag.completedAt ? 'results' : 'auto');
  } catch (e) { toast(`Ouverture impossible : ${e.message}`, 'error'); }
}
function setIdentLoading(on) { const p = $('#panel'); if (on && p) p.innerHTML = '<div class="card loading big"><i class="spin"></i> Identification du matériel (WMI)…</div>'; }

// ------------------------------------------------------------------ tests automatiques
const AUTO = [
  { id: 'devices', run: async () => evalDevices(await api.get('/api/devices')) },
  { id: 'storage', run: async () => { const r = await api.get('/api/storage'); return { ...evalStorage(r), details: { raw: r } }; } },
  { id: 'battery', run: async d => { const r = await api.get('/api/battery'); return { ...evalBattery(r, d.formFactor, S.settings), details: { raw: r } }; } },
  { id: 'thermal', run: async () => evalThermal(await api.get('/api/thermal')) },
  { id: 'network', run: async d => { const r = await api.get('/api/network'); return { ...evalNetwork(r, d.formFactor), details: { raw: r } }; } },
  {
    id: 'memory', solo: true, run: async (d, step) => {
      const m = await api.get('/api/memtest').catch(() => null);
      // test rapide par le moteur : écriture puis relecture de 5 motifs sur une partie de la mémoire libre
      let q = null;
      try {
        step('Test rapide de la mémoire vive (écriture / relecture, ~30 s)…');
        const { job } = await api.post('/api/ramtest?mb=2048');
        q = await pollJob(job, { every: 1000, timeoutS: 240, onTick: (st, s) => step(`Test rapide de la mémoire vive : ${st.stage || '…'} (${s} s)`) });
      } catch (e) { q = { error: e.message }; }
      return evalMemory(m, d.system, q);
    },
  },
  { id: 'activation', run: async () => evalActivation(await api.get('/api/activation')) },
  { id: 'security', run: async d => evalSecurity(await api.get('/api/security'), d.kind) },
  { id: 'updates', run: async (d, step) => { step(`Recherche des mises à jour ${PLATFORM === 'mac' ? 'macOS' : PLATFORM === 'linux' ? 'du système' : 'Windows'} (jusqu'à 45 s)…`); return evalUpdates(await api.get('/api/updates')); } },
  {
    id: 'perf', solo: true, run: async (d, step) => {
      const p = { threads: navigator.hardwareConcurrency || 4 };
      // score processeur mesuré par le moteur (compression + empreinte SHA-256), comparable d'un PC à l'autre
      try {
        const { job } = await api.post('/api/cpubench');
        const c = await pollJob(job, { every: 700, timeoutS: 60, onTick: st => step(st.stage === 'cpuN' ? `Processeur (tous les cœurs)…` : 'Processeur (1 cœur)…') });
        Object.assign(p, { cpuSingle: c.cpuSingle, cpuMulti: c.cpuMulti, threads: c.threads || p.threads, cpuEngine: 2 });
      } catch {
        step('Processeur (1 cœur)…'); p.cpuSingle = Math.round((await cpuWork(1, 3000).promise) / 3);
        step(`Processeur (${p.threads} threads)…`); p.cpuMulti = Math.round((await cpuWork(p.threads, 3000).promise) / 3);
      }
      const STAGE = { mem: 'Mémoire', read: 'Disque — lecture', write: 'Disque — écriture', random: 'Disque — accès aléatoires' };
      const tool = PLATFORM === 'windows' ? 'winsat' : 'moteur';
      step(`Mémoire et disque (${tool}, ~1 min)…`);
      try {
        const { job } = await api.post('/api/bench/start');
        const r = await pollJob(job, { every: 1500, timeoutS: 300, onTick: (st, s) => step(`${STAGE[st.stage] || 'Mesure'} (${tool})… ${s} s`) });
        p.memMBs = r.memMBs; p.diskRead = r.readMBs; p.diskWrite = r.writeMBs; p.diskRandom = r.randomReadMBs;
        if (r.diskEngine) p.diskEngine = r.diskEngine;
        if (r.readMBs == null) p.diskError = r.raw || r.error || 'mesure indisponible (droits administrateur ?)';
      } catch (e) { p.diskError = e.message; }
      return evalPerf(p, d.system);
    },
  },
];

async function runAutoTests(only = null) {
  if (S.autoRunning) return toast('Tests automatiques déjà en cours…');
  const d = S.diag; if (!d) return;
  S.autoRunning = true;
  const list = AUTO.filter(a => applicable(TEST_BY_ID[a.id], d.formFactor) && (!only || only.includes(a.id)));
  for (const a of TESTS.filter(t => t.type === 'auto' && !applicable(t, d.formFactor))) d.tests[a.id] = { status: 'na', summary: `Non applicable (${FORMS[d.formFactor]})`, auto: true };
  for (const a of list) d.tests[a.id] = { ...(d.tests[a.id] || {}), status: 'running', summary: 'En attente…', auto: true };
  // fréquence maximale réellement atteinte (turbo) : relevée pendant les tests, surtout le benchmark
  let peakBusy = false;
  const peakTimer = setInterval(async () => {
    if (peakBusy || S.diag !== d) return; peakBusy = true;
    try { const t = await api.get('/api/thermal'); if (t.cpuMHz && t.cpuMHz > (d.system.cpuPeakMHz || 0) && t.cpuMHz < 7000) { d.system.cpuPeakMHz = t.cpuMHz; const el = $('#cfg-peak'); if (el) el.textContent = `max mesurée ${fmtGHz(t.cpuMHz)}`; } } catch { /* */ }
    peakBusy = false;
  }, 2000);
  if (S.view === 'diag' && S.step === 'auto') renderPanel();
  refreshSide();
  const runOne = async a => {
    if (S.diag !== d) return;
    const cur = d.tests[a.id];
    cur.summary = 'Test en cours…'; cur.active = true; updateAutoRow(a.id);
    try {
      const r = await a.run(d, txt => { cur.summary = txt; updateAutoRow(a.id); });
      d.tests[a.id] = { status: r.status, summary: r.summary, defects: r.defects || [], measures: r.measures || {}, details: r.details || {}, auto: true, ts: new Date().toISOString() };
    } catch (e) {
      d.tests[a.id] = { status: 'untested', summary: `Erreur : ${e.message}`, defects: [], auto: true, ts: new Date().toISOString() };
    }
    updateAutoRow(a.id); refreshSide(); save();
  };
  // tests légers en parallèle (4 à la fois), puis mémoire et benchmark seuls (mesures non faussées)
  const light = list.filter(a => !a.solo), solo = list.filter(a => a.solo);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, light.length) }, async () => { while (next < light.length) await runOne(light[next++]); }));
  for (const a of solo) await runOne(a);
  clearInterval(peakTimer);
  S.autoRunning = false;
  refreshSide();
  if (S.diag === d) {
    toast('Tests automatiques terminés', 'success');
    if (S.view === 'diag' && S.step === 'auto') renderPanel();
  }
}
function updateAutoRow(id) {
  const row = document.querySelector(`[data-auto="${id}"]`); if (!row || !S.diag) return;
  const r = S.diag.tests[id] || {};
  row.querySelector('.st').innerHTML = pill(r.status || 'untested');
  row.querySelector('.sum').textContent = r.summary || '';
}

// ------------------------------------------------------------------ écran diagnostic
function renderDiag() {
  const d = S.diag; if (!d) return go('home');
  main().innerHTML = `
    <div class="diag">
      <aside class="side" id="side"></aside>
      <section class="panel" id="panel"></section>
    </div>`;
  refreshSide(); renderPanel();
}
function manualList() { return TESTS.filter(t => t.type === 'manual' && applicable(t, S.diag.formFactor)); }
function refreshSide() {
  const side = $('#side'); const d = S.diag; if (!side || !d) return;
  const sc = computeScore(d, S.settings);
  const sys = d.system || {};
  const dot = st => `<i class="sd ${(STATUS[st] || STATUS.untested).cls}"></i>`;
  const autoSt = TESTS.filter(t => t.type === 'auto' && applicable(t, d.formFactor)).map(t => (d.tests[t.id] || {}).status || 'untested');
  const autoDone = autoSt.filter(s => s !== 'untested' && s !== 'running').length;
  const cosDone = Object.keys(d.cosmetic?.items || {}).length;
  side.innerHTML = `
    <div class="side-kind ${d.kind === 'repair' || d.kind === 'test' ? d.kind : ''}">${KINDS[d.kind || 'refurb'].icon} ${esc(KINDS[d.kind || 'refurb'].label)}</div>
    <div class="side-pc"><small>${esc(FORMS[d.formFactor] || '')}${d.phase === 'after_repair' ? ' · après réparation' : ''}</small><b>${esc(pcName(sys.manufacturer, sys.model) || 'PC')}</b><span>S/N ${esc(d.serial || '—')}</span>${d.kind === 'repair' && d.customer?.name ? `<span>Client : ${esc(d.customer.name)}</span>` : ''}<span>👤 ${esc(d.technician)}</span></div>
    <div class="side-score"><div class="ring" style="--p:${sc.score}"><b>${sc.score}</b><small>/100</small></div>
      <div><span class="pill ${decisionOf(sc.decision, d.kind).cls}">${esc(decisionOf(sc.decision, d.kind).label)}</span><div class="muted small">Progression ${sc.coverage} %</div>
      <div class="progress thin"><div style="width:${sc.coverage}%"></div></div></div></div>
    <nav class="steps">
      <button data-step="ident" class="${S.step === 'ident' ? 'on' : ''}"><span class="n">1</span>Identification ${dot(d.system ? 'ok' : 'untested')}</button>
      <button data-step="auto" class="${S.step === 'auto' ? 'on' : ''}"><span class="n">2</span>Tests automatiques <em>${S.autoRunning ? '<i class="spin"></i>' : `${autoDone}/${autoSt.length}`}</em></button>
      <div class="sub">${TESTS.filter(t => t.type === 'auto' && applicable(t, d.formFactor)).map(t => `<button data-step="auto" class="mini">${dot((d.tests[t.id] || {}).status)}${esc(t.label)}</button>`).join('')}</div>
      <div class="lbl"><span class="n">3</span>Tests manuels</div>
      <div class="sub">${manualList().map(t => `<button data-step="m:${t.id}" class="mini ${S.step === 'm:' + t.id ? 'on' : ''}">${dot((d.tests[t.id] || {}).status)}${t.icon} ${esc(t.label)}</button>`).join('')}</div>
      <button data-step="cosmetic" class="${S.step === 'cosmetic' ? 'on' : ''}"><span class="n">4</span>Contrôle esthétique <em>${cosDone ? `${cosDone}` : ''}</em></button>
      <button data-step="results" class="${S.step === 'results' ? 'on' : ''}"><span class="n">5</span>Résultats &amp; rapport</button>
    </nav>
    <div class="muted small" id="savestate"></div>`;
  side.onclick = e => { const b = e.target.closest('[data-step]'); if (!b) return; cleanup(); S.step = b.dataset.step; refreshSide(); renderPanel(); };
}
function renderPanel() {
  cleanup();
  const p = $('#panel'); if (!p) return;
  const st = S.step;
  if (st === 'ident') return renderIdent(p);
  if (st === 'auto') return renderAuto(p);
  if (st === 'cosmetic') return renderCosmetic(p);
  if (st === 'results') return renderResults(p);
  if (st.startsWith('m:')) return renderManual(p, st.slice(2));
}
function nextStepAfter(step) {
  const order = ['ident', 'auto', ...manualList().map(t => 'm:' + t.id), 'cosmetic', 'results'];
  return order[Math.min(order.length - 1, order.indexOf(step) + 1)];
}
function goStep(step) { cleanup(); S.step = step; refreshSide(); renderPanel(); $('#panel')?.scrollIntoView({ block: 'start' }); }

// ---- 1. identification
function renderIdent(p) {
  const d = S.diag, s = d.system;
  if (!s) { p.innerHTML = '<div class="card loading big"><i class="spin"></i> Identification du matériel…</div>'; return; }
  const cpu = s.cpu || [], gpu = s.gpu || [], ram = s.ram || { modules: [] };
  const R = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  p.innerHTML = `
    <div class="panel-head"><div><h2>1. Identification du PC</h2><p class="muted">Lu automatiquement ${PLATFORM === 'mac' ? 'via system_profiler / ioreg' : PLATFORM === 'linux' ? 'via sysfs, lsblk, dmidecode et smartctl' : 'via WMI / CIM'} sur ce poste (${esc(s.computerName || '')}).${(s.limited || []).length ? ` <span class="txt-warn">Sans droits administrateur : ${esc(s.limited.join(', '))} non lus.</span>` : ''}</p></div>
      <button class="btn primary" id="id-next">Tests automatiques →</button></div>
    <div class="card form-grid">
      <label>N° de série ${s.serialValid ? '' : '<em class="txt-warn">— non programmé dans le BIOS, saisissez-le (étiquette)</em>'}<input id="id-serial" value="${esc(d.serial)}" placeholder="N° de série étiquette"></label>
      <label>Type d'appareil<select id="id-form">${Object.entries(FORMS).map(([k, v]) => `<option value="${k}" ${d.formFactor === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Type de diagnostic<input value="${esc(KINDS[d.kind || 'refurb'].label)}" disabled></label>
      <label>${REF_LABEL(d.kind)}<input id="id-ref" value="${esc(d.ref || '')}" placeholder="${REF_HINT(d.kind)}"></label>
      ${d.kind === 'repair' ? `<label>Nom du client<input id="id-cust" value="${esc(d.customer?.name || '')}"></label>
      <label>Panne signalée<input id="id-issue" value="${esc(d.issue || '')}"></label>` : ''}
      <label>Technicien<select id="id-tech">${S.settings.technicians.map(t => `<option ${t.name === d.technician ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <label>Phase<select id="id-phase"><option value="initial" ${d.phase === 'initial' ? 'selected' : ''}>Diagnostic initial (avant réparation)</option><option value="after_repair" ${d.phase === 'after_repair' ? 'selected' : ''}>Contrôle après réparation</option></select></label>
      <label>Comparer avec<select id="id-prev"><option value="">— aucun —</option>${S.diags.filter(x => x.id !== d.id && x.kind === (d.kind || 'refurb') && (!d.serial || x.serial === d.serial)).map(x => `<option value="${x.id}" ${x.id === d.previousId ? 'selected' : ''}>${esc(fmtDate(x.updatedAt))} — ${x.score}/100 — ${esc(x.technician || '')}</option>`).join('')}</select></label>
    </div>
    <div class="grid2">
      <div class="card"><h4>Système</h4><table class="spec-t">
        ${R('Fabricant', esc(s.manufacturer))}${R('Modèle', esc(s.model))}${s.family ? R('Gamme', esc(s.family)) : ''}${s.sku ? R('Référence (SKU)', esc(s.sku)) : ''}
        ${R('N° de série BIOS', esc(s.serial || '—'))}
        ${R('Système', `${esc(s.os?.caption)} ${esc(s.os?.displayVersion || '')}<br><small>build ${esc(s.os?.build)} · ${esc(s.os?.arch)} · installé le ${esc(s.os?.installDate)}</small>`)}
        ${R('BIOS', `${esc(s.bios?.manufacturer)} ${esc(s.bios?.version)}<br><small>${esc(s.bios?.date)} · ${s.bios?.uefi ? 'UEFI' : 'Legacy'}</small>`)}
        ${R('Carte mère', `${esc(s.board?.manufacturer)} ${esc(s.board?.product)}${s.board?.serial ? `<br><small>S/N ${esc(s.board.serial)}</small>` : ''}`)}
        ${R('TPM / Secure Boot', `${esc(s.tpm || 'Absent')} / ${esc(s.secureBoot)}`)}
      </table></div>
      <div class="card"><h4>Composants</h4><table class="spec-t">
        ${cpu.map(c => R('Processeur', `${esc(c.name)}<br><small>${c.cores} cœurs / ${c.threads} threads · base ${fmtGHz(c.maxMHz)}${s.cpuPeakMHz ? ` · max mesurée ${fmtGHz(s.cpuPeakMHz)}` : ''}</small>`)).join('')}
        ${gpu.map(g => R('Graphique', `${esc(g.name)}<br><small>${esc(gpuKind(g, d.formFactor).label)} · ${g.vramMB ? (g.vramMB >= 1024 ? (g.vramMB / 1024).toFixed(0) + ' Go' : g.vramMB + ' Mo') : ''} · pilote ${esc(g.driver)}${g.resolution ? ` · ${esc(g.resolution)}` : ''}</small>`)).join('')}
        ${R('Mémoire vive', `<b>${ram.totalGB} Go</b> ${ram.slots ? `(${ram.modules.length}/${ram.slots} emplacements)` : ''}<br>${ram.modules.map(m => `<small>${esc(m.slot)} : ${m.sizeGB} Go ${esc(m.type)} ${m.configuredSpeed || m.speed || ''} MHz ${esc(m.manufacturer)} ${esc(m.partNumber)}</small>`).join('<br>')}`)}
        ${(s.disks || []).map(k => R('Stockage', `${esc(k.model)}<br><small>${k.sizeGB} Go · ${esc(k.mediaType)} · ${esc(k.bus)} · S/N ${esc(k.serial)}</small>`)).join('')}
      </table></div>
    </div>`;
  const bind = (id, fn) => { p.querySelector(id).onchange = e => { fn(e.target.value); save(); }; };
  p.querySelector('#id-serial').oninput = e => { d.serial = e.target.value.trim(); save(); };
  bind('#id-form', v => { d.formFactor = v; for (const t of TESTS) { const r = d.tests[t.id]; if (!applicable(t, v) && (!r || r.status === 'untested')) d.tests[t.id] = { status: 'na', summary: `Non applicable (${FORMS[v]})` }; else if (applicable(t, v) && r && r.status === 'na' && /Non applicable/.test(r.summary || '')) delete d.tests[t.id]; } refreshSide(); });
  bind('#id-ref', v => { d.ref = v; });
  if (d.kind === 'repair') {
    d.customer = d.customer || {};
    p.querySelector('#id-cust').oninput = e => { d.customer.name = e.target.value; save(); };
    p.querySelector('#id-issue').oninput = e => { d.issue = e.target.value; save(); };
  }
  bind('#id-tech', v => { d.technician = v; });
  bind('#id-phase', v => { d.phase = v; });
  bind('#id-prev', async v => { d.previousId = v || null; S.prev = v ? await api.get(`/api/diag?id=${v}&${K(d)}`).catch(() => null) : null; if (v) d.phase = 'after_repair'; });
  p.querySelector('#id-next').onclick = () => { goStep('auto'); if (!Object.keys(d.tests).some(k => TEST_BY_ID[k]?.type === 'auto')) runAutoTests(); };
}

// ---- 2. tests automatiques
// carte « Configuration du PC » en tête des tests automatiques : processeur, graphique, mémoire, stockage, écran
function configCard(d) {
  const sys = d.system || {}; const cpu = sys.cpu || []; const gpu = sys.gpu || [];
  const ram = sys.ram || {}; const mods = ram.modules || [];
  const ramType = [...new Set(mods.map(m => m.type).filter(Boolean))].join('/');
  const ramMHz = Math.max(0, ...mods.map(m => m.configuredSpeed || m.speed || 0));
  const disks = (sys.disks || []).filter(k => isInternal(k) && !k.removable && k.sizeGB > 0);
  const scr = gpu.find(g => g.resolution);
  const line = (k, v) => v ? `<div class="cfg-row"><span>${k}</span><div>${v}</div></div>` : '';
  return `<div class="card cfg" id="cfg-card"><h4>💻 Configuration du PC</h4>
    ${cpu.map(c => line('Processeur', `<b>${esc(c.name)}</b><small>${c.cores ?? '?'} cœurs / ${c.threads ?? '?'} threads${c.maxMHz ? ` · fréquence de base ${fmtGHz(c.maxMHz)}` : ''}${c.turboMHz ? ` · turbo jusqu'à ${fmtGHz(c.turboMHz)}` : ''} · <span id="cfg-peak">${d.system?.cpuPeakMHz ? `max mesurée ${fmtGHz(d.system.cpuPeakMHz)}` : 'max mesurée pendant le benchmark'}</span>${c.l2KB || c.l3KB ? ` · cache ${[c.l2KB ? `L2 ${fmtCache(c.l2KB)}` : '', c.l3KB ? `L3 ${fmtCache(c.l3KB)}` : ''].filter(Boolean).join(' / ')}` : ''}${c.virtualization ? ' · virtualisation activée' : ''}</small>`)).join('')}
    ${gpu.map(g => { const k = gpuKind(g, d.formFactor); return line('Graphique', `<b>${esc(g.name)}</b> <span class="chip ${k.kind === 'dedicated' ? 'ok' : k.kind === 'none' ? 'warn' : ''}">${esc(k.label || 'type inconnu')}</span><small>${g.vramMB ? `${g.vramMB >= 1024 ? Math.round(g.vramMB / 1024) + ' Go' : g.vramMB + ' Mo'} ${k.kind === 'integrated' ? 'partagés' : 'de mémoire vidéo'} · ` : ''}pilote ${esc(g.driver || '—')}${g.driverDate ? ` du ${esc(String(g.driverDate).slice(0, 10))}` : ''}</small>`); }).join('')}
    ${line('Mémoire', ram.totalGB ? `<b>${ram.totalGB} Go${ramType ? ' ' + esc(ramType) : ''}${ramMHz ? ` ${ramMHz} MHz` : ''}</b><small>${mods.length} barrette(s)${ram.slots ? ` · ${mods.length}/${ram.slots} emplacements occupés` : ''}${mods.length ? ' · ' + mods.map(m => `${m.sizeGB} Go`).join(' + ') : ''}</small>` : '')}
    ${line('Stockage', disks.map(k => `<b>${esc(k.model || '')}</b> <small style="display:inline">${k.sizeGB} Go ${esc(k.mediaType || '')} ${esc(k.bus || '')}</small>`).join('<br>'))}
    ${line('Écran', scr ? `<b>${esc(scr.resolution)}</b>${scr.refresh ? ` <small style="display:inline">${scr.refresh} Hz</small>` : ''}` : '')}
  </div>`;
}
function renderAuto(p) {
  const d = S.diag;
  const list = TESTS.filter(t => t.type === 'auto');
  const notRun = !list.some(t => d.tests[t.id]);
  p.innerHTML = `
    <div class="panel-head"><div><h2>2. Tests automatiques</h2><p class="muted">${S.autoRunning ? 'En cours — vous pouvez commencer les tests manuels pendant ce temps.' : 'Mesures réelles lues sur le matériel.'}</p></div>
      <div class="row gap">${notRun || !S.autoRunning ? `<button class="btn" id="au-run">${notRun ? '▶ Lancer' : '↻ Tout relancer'}</button>` : ''}<button class="btn primary" id="au-next">Tests manuels →</button></div></div>
    ${configCard(d)}
    <div class="card auto-list">
      ${list.map(t => { const r = d.tests[t.id] || { status: 'untested' }; return `
        <div class="auto-row" data-auto="${t.id}">
          <div class="ic">${t.icon}</div>
          <div class="txt"><b>${esc(t.label)}</b><div class="sum">${esc(r.summary || (applicable(t, d.formFactor) ? 'Pas encore lancé' : 'Non applicable'))}</div></div>
          <div class="st">${pill(r.status || 'untested')}</div>
          <div class="act">${t.id === 'network' && wifiNeedsUnplug(r) && !S.autoRunning ? '<button class="btn sm" data-wifinocable="1" title="Certains BIOS coupent le Wi-Fi tant que le câble réseau est branché">📶 Tester sans câble</button>' : ''}${applicable(t, d.formFactor) && !S.autoRunning ? `<button class="btn ghost sm" data-rerun="${t.id}">↻</button>` : ''}${(r.defects || []).length || r.details?.raw || r.measures ? `<button class="btn ghost sm" data-more="${t.id}">Détails</button>` : ''}</div>
        </div><div class="auto-more" id="more-${t.id}" hidden></div>`; }).join('')}
    </div>
    ${PLATFORM !== 'windows' ? `<div class="card"><h4>Mémoire vive — test approfondi</h4><p class="muted">La capacité, le type et la fréquence sont lus automatiquement. Test approfondi facultatif : ${PLATFORM === 'mac' ? '<b>Diagnostics Apple</b> au démarrage (maintenir le bouton marche sur Apple Silicon, touche D sur Mac Intel)' : '<b>memtest86+</b> depuis le menu de démarrage (GRUB)'} ; notez le résultat dans les observations.</p></div>` : `<div class="card"><h4>Mémoire vive — test approfondi</h4>
      <p class="muted">La capacité, le type et la fréquence sont lus automatiquement. Le test approfondi (recherche d'erreurs) est facultatif : Windows ne peut le faire qu'au démarrage. Planifiez le test : le PC redémarre, puis relancez IZYOS Diagnostic et <b>reprenez ce diagnostic</b> depuis l'accueil : le résultat est lu automatiquement dans le journal Windows.</p>
      <button class="btn" id="au-mem">🧠 Planifier le test mémoire Windows (redémarrage)</button></div>`}`;
  p.querySelector('#au-next').onclick = () => goStep(nextStepAfter('auto'));
  const run = p.querySelector('#au-run'); if (run) run.onclick = () => runAutoTests();
  const memBtn = p.querySelector('#au-mem'); if (memBtn) memBtn.onclick = async () => { await saveNow(); api.post('/api/memtest/schedule').then(() => toast('Choisissez « Redémarrer maintenant et rechercher les problèmes »')).catch(e => toast(e.message, 'error')); };
  p.onclick = e => {
    if (e.target.closest('[data-wifinocable]')) return wifiWithoutCable();
    const rr = e.target.closest('[data-rerun]'); if (rr) return runAutoTests([rr.dataset.rerun]);
    const m = e.target.closest('[data-more]'); if (!m) return;
    const box = p.querySelector(`#more-${m.dataset.more}`); box.hidden = !box.hidden;
    if (!box.hidden) box.innerHTML = autoDetails(m.dataset.more);
  };
}
// Wi-Fi coupé par le BIOS quand le câble est branché : test guidé câble débranché
function wifiNeedsUnplug(r) {
  const w = r?.measures?.wifi; if (!w || !w.present || w.connected) return false;
  return !!w.lanSwitch || !(w.networksVisible > 0);
}
async function wifiWithoutCable() {
  const d = S.diag; if (!d || S.wifiGuided) return;
  S.wifiGuided = true; S.autoRunning = true;
  const prev = (d.tests.network && d.tests.network.details && d.tests.network.details.raw) || null;
  const cur = d.tests.network = { ...(d.tests.network || {}), status: 'running', auto: true };
  const say = txt => { cur.summary = txt; updateAutoRow('network'); };
  if (S.step === 'auto') renderPanel();
  // une seule lecture Wi-Fi à la fois, jamais plus de 30 s : l'arrêt à 2 min est garanti
  const quick = () => Promise.race([api.get('/api/network/wifi'), sleep(30000).then(() => null)]).catch(() => null);
  const LIMIT = 120000, t0 = Date.now(); let got = null, last = null, sawUnplug = false;
  try {
    say('➜ Débranchez maintenant le câble réseau : le Wi-Fi est testé automatiquement (2 min au plus)…');
    while ((Date.now() - t0) < LIMIT && S.diag === d) {
      await sleep(2000);
      const r = await quick();
      if (!r) { say(`Recherche des réseaux Wi-Fi… (${Math.round((Date.now() - t0) / 1000)} s)`); continue; }
      last = r;
      const w = r.wifi || {};
      const ethUp = (r.ethernet || []).some(x => x.status === 'Up');
      if (!ethUp) sawUnplug = true;
      if (!ethUp && r.internet && w.present && !w.connected) { w.connected = true; w.ssid = w.ssid || 'connexion Internet par le Wi-Fi'; }
      if (w.connected || w.networksVisible > 0) { got = r; break; }
      const left = Math.max(0, Math.round((LIMIT - (Date.now() - t0)) / 1000));
      say(ethUp ? `➜ Débranchez le câble réseau (encore branché) — ${left} s restantes…`
        : `Câble débranché — recherche des réseaux Wi-Fi… (${left} s restantes)${w.radioOff ? ' · radio Wi-Fi coupée (touche Wi-Fi / mode avion ?)' : !w.enabled ? ' · carte Wi-Fi désactivée' : ''}`);
    }
    const res = got || last;
    if (res) {
      const raw = { ...(prev || {}), ...res, bluetooth: (prev && prev.bluetooth) || res.bluetooth, internet: prev ? prev.internet : res.internet };
      const ev = evalNetwork(raw, d.formFactor);
      let summary = ev.summary + (got ? ' (testé câble débranché)' : '');
      const defects = ev.defects || [];
      if (!got) {
        summary = `Aucun réseau Wi-Fi trouvé en 2 min${sawUnplug ? ' câble débranché' : ' (le câble n\'a pas été débranché)'} · ${ev.summary}`;
        if (sawUnplug && !defects.some(x => /Wi-Fi/.test(x.text))) defects.push({ text: 'Wi-Fi : aucun réseau détecté câble débranché (antenne ou carte ?)', critical: false });
      }
      d.tests.network = { status: got ? ev.status : (sawUnplug ? (ev.status === 'fail' ? 'fail' : 'warn') : 'untested'), summary, defects, measures: ev.measures || {}, details: { raw, unplugged: sawUnplug }, auto: true, ts: new Date().toISOString() };
    } else d.tests.network = { ...cur, status: 'untested', summary: 'Test Wi-Fi sans câble : la carte Wi-Fi n\'a pas répondu en 2 min' };
    updateAutoRow('network'); refreshSide();
    toast(got ? `Wi-Fi OK : ${got.wifi.networksVisible || 1} réseau(x). Rebranchez le câble réseau : le diagnostic sera enregistré sur le NAS.`
      : 'Test Wi-Fi terminé. Rebranchez le câble réseau : le diagnostic sera enregistré sur le NAS.', got ? 'success' : 'info', 10000);
  } finally {
    S.wifiGuided = false; S.autoRunning = false;
    save(); if (S.view === 'diag' && S.step === 'auto') renderPanel();
  }
}
function autoDetails(id) {
  const r = S.diag.tests[id] || {}; const m = r.measures || {}; const raw = r.details?.raw || {};
  let h = (r.defects || []).length ? `<ul class="defs">${r.defects.map(x => `<li class="${x.critical ? 'txt-fail' : ''}">${esc(x.text)}${x.critical ? ' (bloquant)' : ''}</li>`).join('')}</ul>` : '';
  if (id === 'battery' && m.batteries) h += `<table class="tbl small"><tr><th>Batterie</th><th>Chimie</th><th>Capacité d'origine</th><th>Capacité actuelle</th><th>Santé</th><th>Cycles</th></tr>${m.batteries.map(b => `<tr><td>${esc(b.manufacturer)} ${esc(b.id)}</td><td>${esc(b.chemistry)}</td><td>${fmtNum(b.designMWh)} mWh</td><td>${fmtNum(b.fullMWh)} mWh</td><td>${b.designMWh ? fmtNum((b.fullMWh / b.designMWh) * 100, 1) + ' %' : '—'}</td><td>${b.cycles ?? '—'}</td></tr>`).join('')}</table>
    <p class="small muted">Charge actuelle ${m.chargePercent ?? '—'} % · ${raw.powerOnline ? 'sur secteur' : 'sur batterie'}${raw.charging ? ' (en charge)' : ''} · autonomie estimée ${fmtMin(m.autonomyMin)} (${esc(m.autonomySource)})</p>`;
  if (id === 'memory') {
    const mods = (S.diag.system?.ram?.modules) || [];
    if (mods.length) h += `<table class="tbl small"><tr><th>Emplacement</th><th>Capacité</th><th>Type</th><th>Fréquence</th><th>Fabricant</th><th>Référence</th></tr>${mods.map(x => `<tr><td>${esc(x.slot)}</td><td>${x.sizeGB} Go</td><td>${esc(x.type)}</td><td>${x.configuredSpeed || x.speed || '—'} MHz${x.speed && x.configuredSpeed && x.speed !== x.configuredSpeed ? ` <small class="muted">(max ${x.speed})</small>` : ''}</td><td>${esc(x.manufacturer)}</td><td>${esc(x.partNumber)}</td></tr>`).join('')}</table>
      <p class="small muted">${m.visibleGB ? `Mémoire utilisable par Windows : ${m.visibleGB} Go` : ''}${m.slots ? ` · ${mods.length}/${m.slots} emplacements occupés` : ''}</p>`;
  }
  if (id === 'storage' && raw.disks) h += `<table class="tbl small"><tr><th>Disque</th><th>Type</th><th>État</th><th>Usure</th><th>Temp.</th><th>Heures</th><th>Démarrages</th><th>Écrit</th><th>Coupures</th><th>Erreurs non corr.</th></tr>${raw.disks.map(k => `<tr><td>${esc(k.model)} (${k.sizeGB} Go)</td><td>${esc(k.mediaType)} ${esc(k.bus)}</td><td>${esc(k.health)}</td><td>${k.wear != null ? k.wear + ' %' : '—'}</td><td>${k.temperature != null ? k.temperature + ' °C' : '—'}</td><td>${fmtNum(k.powerOnHours)}</td><td>${fmtNum(k.powerCycles)}</td><td>${k.writtenTB != null ? fmtNum(k.writtenTB, 2) + ' To' : '—'}</td><td>${fmtNum(k.unsafeShutdowns)}</td><td>${(k.readErrorsUncorrected ?? '—')} / ${(k.writeErrorsUncorrected ?? '—')}</td></tr>`).join('')}</table>
    ${(raw.volumes || []).map(v => `<span class="chip">${esc(v.letter)} ${v.freeGB} / ${v.sizeGB} Go libres</span>`).join(' ')}`;
  if (id === 'network' && raw.adapters) h += `<table class="tbl small"><tr><th>Carte</th><th>Type</th><th>État</th><th>Vitesse</th></tr>${raw.adapters.map(a => `<tr><td>${esc(a.description)}</td><td>${esc(a.type)}</td><td>${esc(a.status)}</td><td>${esc(a.speed)}</td></tr>`).join('')}</table>
    <p class="small muted">Bluetooth : ${(raw.bluetooth?.devices || []).map(x => esc(x.name)).join(', ') || 'aucun périphérique'} · <a href="#" onclick="fetch('/api/open?what=bluetooth',{method:'POST'});return false">ouvrir les paramètres Bluetooth</a> pour un test d'appairage.</p>`;
  if (id === 'security' && m.vendor != null) h += `<table class="tbl small">
    <tr><td>${m.platform === 'mac' ? 'Mot de passe programme interne' : 'Mot de passe BIOS'}</td><td>${m.biosPassword?.state === 'set' ? `<b class="txt-warn">présent</b> — ${esc((m.biosPassword.items || []).join(', '))}` : m.biosPassword?.state === 'none' ? 'aucun' : 'non vérifiable sur ce modèle'}</td></tr>
    <tr><td>${m.platform === 'mac' ? 'Verrouillage d\'activation (Localiser)' : 'Antivol BIOS (Absolute / Computrace)'}</td><td>${m.antitheft?.state === 'on' ? '<b class="txt-fail">ACTIF</b>' : m.antitheft?.state === 'off' ? 'désactivé' : 'non vérifiable sur ce modèle'}${(m.antitheft?.items || []).length ? `<br><small class="muted">${esc(m.antitheft.items.join(' · '))}</small>` : ''}</td></tr>
    ${m.platform ? '' : `<tr><td>Autopilot</td><td>${m.autopilot?.assigned ? `<b class="txt-fail">enregistré (${esc(m.autopilot.tenant)})</b>` : 'aucun profil'}</td></tr>`}
    <tr><td>Gestion à distance (MDM)</td><td>${m.mdm?.enrolled ? `<b class="txt-fail">${esc((m.mdm.providers || []).join(', '))}</b>` : 'aucune'}</td></tr>
    <tr><td>Entra ID / domaine</td><td>${m.join?.azure || m.join?.domain ? esc([m.join.azure ? `Entra ID ${m.join.tenant || ''}` : '', m.join.domain ? `domaine ${m.join.domainName || ''}` : ''].filter(Boolean).join(' · ')) : 'non'}</td></tr>
    <tr><td>${m.platform ? `${esc(m.encryption?.name || '')} (chiffrement)` : 'BitLocker (disque système)'}</td><td>${m.platform ? (m.encryption?.on ? 'actif' : m.encryption?.on === false ? 'désactivé' : 'inconnu') : m.bitlocker?.protection === 1 ? 'actif' : m.bitlocker?.protection === 0 ? (m.bitlocker.encryption ? `chiffré ${m.bitlocker.percent ?? ''} %, protection suspendue` : 'désactivé') : 'inconnu'}</td></tr>
    <tr><td>Secure Boot / TPM</td><td>${esc({ on: 'actif', off: 'désactivé', legacy: 'BIOS Legacy' }[m.secureBoot] || 'inconnu')} · TPM ${esc(m.tpm || 'absent')}</td></tr></table>
    ${(m.extra || []).length ? `<p class="small txt-warn">${esc(m.extra.join(' · '))}</p>` : ''}
    <p class="small muted">${m.platform === 'mac' ? 'Le verrouillage d\'activation et le MDM sont aussi contrôlés dans le test « Verrouillage d\'activation & MDM ».' : m.platform === 'linux' ? 'Sous Linux, le mot de passe BIOS et l\'antivol constructeur ne sont pas lisibles : vérifiez-les dans le BIOS (F1 / F2 / F10 au démarrage).' : ''}</p>
    <p class="small muted" ${m.platform ? 'hidden' : ''}>Autopilot n'est visible ici que si le PC a déjà reçu son profil ; un PC enregistré par une entreprise peut aussi se bloquer au premier démarrage connecté à Internet.</p>`;
  if (id === 'updates' && (m.build || m.platform)) h += `${(m.pendingTitles || []).length ? `<ul class="small">${m.pendingTitles.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <p class="small muted">${m.lastSearch ? `Dernière recherche Windows Update : ${esc(m.lastSearch)}. ` : ''}${m.pendingError ? `(${esc(m.pendingError)}) ` : ''}${m.supportUrl ? `<a href="${esc(m.supportUrl)}" target="_blank">${m.platform === 'mac' ? 'Vérifier la garantie et les infos du Mac sur le site Apple' : 'Pilotes et BIOS sur le site du constructeur (n° de série prérempli)'}</a>` : ''}</p>
    ${(m.win11Checks || []).length ? `<table class="tbl small"><tr><th>Compatibilité Windows 11</th><th></th></tr>${m.win11Checks.map(c => `<tr><td>${esc(c.name)}</td><td>${c.ok === true ? '✅' : c.ok === false ? '❌' : '❔'} ${esc(c.value)}</td></tr>`).join('')}</table>` : ''}`;
  if (id === 'devices') h += `<p class="small"><a href="#" onclick="fetch('/api/open?what=devmgmt',{method:'POST'});return false">Ouvrir le Gestionnaire de périphériques</a></p>`;
  if (id === 'thermal' && (m.zones || m.sensors)) h += `<p class="small">${[...(m.zones || []).map(z => `${esc(z.name)} : ${z.celsius} °C`), ...(m.sensors || []).map(z => `${esc(z.name)} : ${z.celsius} °C`)].join(' · ')}</p>`;
  return h || '<p class="muted small">Pas de détail supplémentaire.</p>';
}

// ---- 3. tests manuels
function renderManual(p, id) {
  const d = S.diag; const t = TEST_BY_ID[id];
  const r = d.tests[id] = d.tests[id] || { status: 'untested', details: {}, defects: [], notes: '' };
  r.details = r.details || {};
  const list = manualList(); const i = list.findIndex(x => x.id === id);
  p.innerHTML = `
    <div class="panel-head"><div><h2>${t.icon} ${esc(t.label)} <small class="muted">— test ${i + 1}/${list.length}</small></h2><p class="muted">${esc(DESCR[id] || '')}</p></div>
      <div id="m-pill">${pill(r.status)}</div></div>
    <div id="m-body"></div>
    <div class="card verdict">
      <div class="sugg" id="m-sugg"></div>
      <div class="vbtns">
        <button class="vb ok" data-v="ok">✓ Conforme</button><button class="vb warn" data-v="warn">⚠ À surveiller</button>
        <button class="vb fail" data-v="fail">✗ Défectueux</button><button class="vb na" data-v="na">N/A</button><button class="vb untested" data-v="untested">↺ Non testé</button>
      </div>
      <textarea id="m-notes" placeholder="Observations du technicien (facultatif)">${esc(r.notes || '')}</textarea>
      <div class="row between"><button class="btn ghost" id="m-prev">← Précédent</button><button class="btn primary" id="m-next">${i === list.length - 1 ? 'Contrôle esthétique →' : 'Test suivant →'}</button></div>
    </div>`;
  // jeton de page : un test resté actif en arrière-plan (caméra, micro…) ne doit jamais écrire dans un autre test
  const tok = S.manualTok = {};
  const current = () => S.manualTok === tok && S.diag === d && S.step === 'm:' + id;
  const paintVerdict = () => {
    if (!current()) return;
    $('#m-pill').innerHTML = pill(r.status);
    $('#m-sugg').innerHTML = r.suggested ? `Suggestion automatique : ${pill(r.suggested)} <span class="muted">${esc(r.summary || '')}</span>${r.manual && r.status !== r.suggested ? ' <em class="muted">— résultat forcé par le technicien</em>' : ''}` : '<span class="muted">Réalisez le test : le résultat est proposé automatiquement, vous le validez ou le corrigez.</span>';
    $$('.vb', p).forEach(b => b.classList.toggle('on', b.dataset.v === r.status));
  };
  const ctx = {
    diag: d, result: r, settings: S.settings, form: d.formFactor, save,
    suggest(status, summary, defects) {
      if (!current()) return;
      r.suggested = status; r.summary = summary; r.defects = defects || [];
      if (!r.manual) r.status = status;
      r.ts = new Date().toISOString();
      paintVerdict(); refreshSide();
    },
  };
  S.cleanup = MODULES[id].render($('#m-body'), ctx) || null;
  paintVerdict();
  $$('.vb', p).forEach(b => (b.onclick = () => {
    const v = b.dataset.v;
    if (v === 'untested') { r.manual = false; r.status = r.suggested || 'untested'; if (!r.suggested) r.summary = ''; }
    else { r.status = v; r.manual = v !== r.suggested; if (!r.summary) r.summary = `${STATUS[v].label} (validation technicien)`; }
    r.ts = new Date().toISOString(); paintVerdict(); save();
  }));
  $('#m-notes').oninput = e => { r.notes = e.target.value; save(); };
  $('#m-prev').onclick = () => { const o = ['ident', 'auto', ...list.map(x => 'm:' + x.id)]; goStep(o[o.indexOf('m:' + id) - 1]); };
  $('#m-next').onclick = () => goStep(nextStepAfter('m:' + id));
}

// ---- 4. esthétique
function renderCosmetic(p) {
  p.innerHTML = `<div class="panel-head"><div><h2>4. Contrôle esthétique</h2><p class="muted">Indiquez l'état de chaque élément : bon, usé ou abîmé.</p></div><button class="btn primary" id="cs-next">Résultats →</button></div><div id="cs-body"></div>`;
  S.cleanup = cosmetic.render($('#cs-body'), { diag: S.diag, form: S.diag.formFactor, save });
  $('#cs-next').onclick = () => goStep('results');
}

// ---- 5. résultats
function renderResults(p) {
  const d = S.diag; const sc = computeScore(d, S.settings);
  const allowed = sc.blockers.length || sc.missing.length ? ['repair', 'parts', 'incomplete'] : ['ok', 'reserve', 'repair', 'parts'];
  if (d.finalDecision && !allowed.includes(d.finalDecision)) d.finalDecision = null;
  const fd = d.finalDecision || sc.decision;
  const prevSc = S.prev ? computeScore(S.prev, S.settings) : null;
  p.innerHTML = `
    <div class="panel-head"><div><h2>5. Résultats &amp; rapport</h2><p class="muted">Score calculé sur les tests réalisés, pondéré par importance. Une panne bloquante empêche toute validation.</p></div></div>
    <div class="res-top">
      <div class="card score-card"><div class="ring big" style="--p:${sc.score}"><b>${sc.score}</b><small>/100</small></div>
        <div><div class="muted">Couverture ${sc.coverage} % (${sc.done}/${sc.total} tests)</div>${sc.cosmetic ? `<div class="muted small">État : ${esc(sc.cosmetic.text)}</div>` : ''}
        ${prevSc ? `<div class="muted small">Avant réparation : ${prevSc.score}/100 → <b class="${sc.score >= prevSc.score ? 'txt-ok' : 'txt-fail'}">${sc.score - prevSc.score >= 0 ? '+' : ''}${sc.score - prevSc.score} pts</b></div>` : ''}</div></div>
      <div class="card decision-card ${decisionOf(fd, d.kind).cls}">
        <small>Décision automatique</small><b>${esc(decisionOf(sc.decision, d.kind).label)}</b>
        ${sc.blockers.map(b => `<div class="blocker">⛔ ${esc(b)}</div>`).join('')}
        ${sc.missing.length ? `<div class="blocker">⚠ Tests obligatoires manquants : ${esc(sc.missing.join(', '))}</div>` : ''}
        <label>Décision finale<select id="rs-dec">${allowed.map(k => `<option value="${k}" ${fd === k ? 'selected' : ''}>${esc(decisionOf(k, d.kind).label)}</option>`).join('')}</select></label>
        <input id="rs-decnote" placeholder="${d.kind === 'repair' ? 'Commentaire (ex. devis remplacement écran à envoyer au client)' : 'Commentaire de décision (ex. batterie à remplacer avant vente)'}" value="${esc(d.decisionNote || '')}">
      </div>
    </div>
    <div class="card"><h4>Résultats par test</h4>
      <table class="tbl res"><thead><tr><th>Test</th><th>Statut</th><th>Détail</th>${S.prev ? '<th>Avant</th>' : ''}</tr></thead><tbody>
      ${sc.rows.map(x => `<tr class="click" data-open="${x.test.type === 'manual' ? 'm:' + x.test.id : 'auto'}"><td>${x.test.icon} ${esc(x.test.label)}${x.cfg.critical ? ' <span class="crit" title="Test bloquant">●</span>' : ''}${x.cfg.required ? ' <span class="req" title="Obligatoire">*</span>' : ''}</td><td>${pill(x.status)}</td><td class="small">${esc(x.result.summary || '')}</td>${S.prev ? `<td>${pill((S.prev.tests?.[x.test.id] || {}).status || 'untested')}</td>` : ''}</tr>`).join('')}
      </tbody></table>
      <p class="muted small"><span class="crit">●</span> bloquant si défectueux · <span class="req">*</span> obligatoire pour valider</p></div>
    <div class="card"><h4>Défauts détectés (${sc.defects.length})</h4>
      ${sc.defects.length ? `<ul class="defs">${sc.defects.map(x => `<li class="${x.status === 'fail' ? 'txt-fail' : 'txt-warn'}"><b>${esc(x.test)}</b> — ${esc(x.text)}${x.critical ? ' <b>(bloquant)</b>' : ''}</li>`).join('')}</ul>` : '<p class="txt-ok">Aucun défaut détecté.</p>'}</div>
    ${d.kind !== 'repair' ? presaleCard(d) : ''}
    <div class="card"><h4>Observations générales</h4><textarea id="rs-notes" rows="3" placeholder="Travaux réalisés, pièces remplacées, remarques pour la vente…">${esc(d.notes || '')}</textarea></div>
    <div class="card actions-card">
      <button class="btn" id="rs-preview">👁 Aperçu du rapport</button>
      <button class="btn-launch small" id="rs-pdf">📄 GÉNÉRER LE RAPPORT PDF</button>
      ${d.report ? `<button class="btn" id="rs-open">Ouvrir le dernier rapport</button>` : ''}
      <button class="btn ghost" id="rs-folder">📁 Dossier des rapports</button>
      ${S.printable && S.printable.id === d.id ? `<button class="btn ghost" id="rs-print" title="À utiliser seulement si le PDF automatique a échoué">🖨 Version imprimable</button>` : ''}
      <button class="btn ghost" id="rs-home">Terminer et revenir à l'accueil</button>
      <div class="muted small">${d.report ? `Dernier rapport : ${esc(d.report.name)} (${esc(fmtDate(d.report.at))})` : ''}</div>
    </div>`;
  p.querySelector('#rs-dec').onchange = e => { d.finalDecision = e.target.value === sc.decision ? null : e.target.value; save(); renderResults(p); };
  p.querySelector('#rs-decnote').oninput = e => { d.decisionNote = e.target.value; save(); };
  p.querySelector('#rs-notes').oninput = e => { d.notes = e.target.value; save(); };
  const ps = p.querySelector('#rs-presale');
  if (ps) ps.onclick = e => {
    const b = e.target.closest('[data-ps]'); if (!b) return;
    d.presale = d.presale || {};
    const k = b.dataset.ps, v = b.dataset.v;
    d.presale[k] = d.presale[k] === v ? undefined : v;
    if (d.presale[k] === undefined) delete d.presale[k];
    save(); ps.outerHTML = presaleCard(d); renderResults(p);
  };
  p.querySelector('#rs-pdf').onclick = () => generateReport();
  p.querySelector('#rs-preview').onclick = () => previewReport(d);
  if (S.pdfBusy === d.id) pdfButton('Génération du PDF…');
  const pr = p.querySelector('#rs-print');
  if (pr) pr.onclick = () => {
    if (isNative()) api.post(`/api/open?what=printable&f=${encodeURIComponent(S.printable.url.split('f=')[1] || '')}`).catch(e => toast(e.message, 'error'));
    else {
      const w = window.open(S.printable.url, '_blank');
      if (w) w.addEventListener('load', () => setTimeout(() => w.print(), 400));
    }
    toast(`${PLATFORM === 'mac' ? 'Choisissez « PDF › Enregistrer au format PDF »' : PLATFORM === 'linux' ? 'Choisissez « Imprimer dans un fichier (PDF) »' : 'Choisissez « Microsoft Print to PDF »'} et enregistrez sous ${S.printable.name} dans le dossier des rapports.`, 'info', 9000);
  };
  p.querySelector('#rs-folder').onclick = () => api.post(`/api/open?what=reports&${K(d)}`).catch(e => toast(e.message, 'error'));
  p.querySelector('#rs-home').onclick = async () => { if (!d.completedAt) d.completedAt = new Date().toISOString(); await saveNow(); S.diag = null; go('home'); };
  const op = p.querySelector('#rs-open'); if (op) op.onclick = () => openReport(d.report);
  p.querySelector('table.res').onclick = e => { const tr = e.target.closest('[data-open]'); if (tr) goStep(tr.dataset.open); };
}
function presaleCard(d) {
  const items = presaleItems(d.formFactor); const st = d.presale || {};
  const done = items.filter(x => st[x.key]).length;
  return `<div class="card" id="rs-presale"><div class="row between"><h4>Préparation à la vente</h4><span class="chip ${done === items.length ? 'ok' : ''}">${done}/${items.length}</span></div>
    <p class="muted small">Liste de fin avant de mettre le PC en vente (hors notation, reprise dans le rapport).</p>
    <table class="tbl ps">${items.map(x => `<tr><td>${esc(x.label)}${x.optional ? ' <small class="muted">(si besoin)</small>' : ''}</td>
      <td class="nowrap"><button class="ck ok ${st[x.key] === 'done' ? 'on' : ''}" data-ps="${x.key}" data-v="done">✓ Fait</button><button class="ck na ${st[x.key] === 'na' ? 'on' : ''}" data-ps="${x.key}" data-v="na">N/A</button></td></tr>`).join('')}</table></div>`;
}
function pdfButton(txt) { const b = $('#rs-pdf'); if (!b) return; b.disabled = !!txt; b.innerHTML = txt ? `<i class="spin"></i> ${esc(txt)}` : '📄 GÉNÉRER LE RAPPORT PDF'; }
/** Aperçu du rapport tel qu'il sera imprimé, sans rien enregistrer */
async function previewReport(diag) {
  const html = buildReport(diag, S.settings, S.prev, appVersion())
    .replaceAll('__WWW__/', `${location.origin}/`).replaceAll('__DATA__/', `${location.origin}/data/`);
  const shown = modal({ title: 'Aperçu du rapport', html: '<iframe class="report-preview" title="Aperçu du rapport"></iframe><p class="muted small">Rien n\'est enregistré : fermez pour corriger le diagnostic, ou générez le PDF.</p>',
    buttons: [{ label: 'Fermer', value: false, cls: 'ghost' }, { label: '📄 Générer le PDF', value: true }] });
  const box = document.querySelector('.modal-wrap:last-child .modal');
  if (box) box.classList.add('wide');
  const fr = document.querySelector('.report-preview');
  if (fr) fr.srcdoc = html;
  if (await shown) generateReport(diag);
}
async function generateReport(diag = S.diag, prev = S.prev) {
  if (S.pdfBusy) return;
  S.pdfBusy = diag.id; pdfButton('Génération du PDF…');
  try {
    if (!diag.completedAt) diag.completedAt = new Date().toISOString();
    const name = reportFileName(diag, new Date());
    const html = buildReport(diag, S.settings, prev, appVersion());
    // un seul PDF par diagnostic : l'ancien rapport de ce diagnostic est remplacé
    const replace = diag.report && diag.report.name ? `&replace=${encodeURIComponent(diag.report.name)}` : '';
    let r = await api.post(`/api/report?id=${diag.id}&${K(diag)}&name=${encodeURIComponent(name)}${replace}`, html, 'text/html; charset=utf-8');
    if (r.job) r = await pollJob(r.job, { every: 800, timeoutS: 150, onTick: (st, s) => pdfButton(`Génération du PDF… ${s} s`) });
    if (r.ok) {
      diag.report = { name: `${name}.pdf`, url: r.pdf, at: new Date().toISOString(), pdf: true };
      if (S.diag === diag) await saveNow(); else { await api.post(`/api/diag?id=${diag.id}&${K(diag)}`, diag); await api.post(`/api/diag/summary?id=${diag.id}&${K(diag)}`, summaryOf(diag)); }
      toast(r.pending ? `Rapport ${name}.pdf gardé sur le PC : il sera copié dans le dossier des rapports au retour du réseau.` : `Rapport enregistré dans le dossier des rapports : ${name}.pdf`, r.pending ? 'info' : 'success', 8000);
    } else {
      // échec : rien n'est ouvert automatiquement ; la version imprimable reste proposée par un bouton
      S.printable = r.printable ? { url: r.printable, name: `${name}.pdf`, id: diag.id } : null;
      toast(`${r.error || 'PDF non généré'} Réessayez, ou utilisez le bouton « Version imprimable ».`, 'error', 9000);
    }
  } catch (e) { toast(`Rapport : ${e.message}`, 'error'); }
  S.pdfBusy = null; pdfButton(null);
  if (S.view === 'diag' && S.step === 'results' && S.diag === diag) renderPanel();
}
function openReport(rep, kind) {
  if (!rep) return;
  const w = isNative() ? null : window.open(rep.url + '?t=' + Date.now(), '_blank');
  if (!w) api.post(`/api/open?what=file&kind=${kind || (/reparations-clients/.test(rep.url) ? 'repair' : /tests-diag/.test(rep.url) ? 'test' : 'refurb')}&name=${encodeURIComponent(rep.name)}`).catch(() => {});
}

// ------------------------------------------------------------------ historique
function historyTable(list) {
  if (!list.length) return '<p class="muted">Aucun diagnostic enregistré pour l\'instant.</p>';
  return `<table class="tbl hist"><thead><tr><th>Date</th><th>Type</th><th>Appareil</th><th>N° de série</th><th>Technicien</th><th>Phase</th><th>Score</th><th>Décision</th><th></th></tr></thead><tbody>
    ${list.map(x => `<tr><td>${esc(fmtDate(x.updatedAt || x.createdAt))}</td><td><span class="kchip ${x.kind}">${KINDS[x.kind]?.icon || ''} ${esc(KINDS[x.kind]?.short || '')}</span></td><td>${esc(pcName(x.manufacturer, x.model))}${x.customer ? `<br><small>Client : ${esc(x.customer)}</small>` : ''}${x.ref ? `<br><small class="muted">${esc(x.ref)}</small>` : ''}</td><td>${esc(x.serial || '—')}</td><td>${esc(x.technician || '')}</td>
      <td>${x.phase === 'after_repair' ? 'Après réparation' : 'Initial'}${x.done ? '' : ' <span class="chip warn">en cours</span>'}</td><td><b>${x.score}</b>/100</td>
      <td><span class="pill ${decisionOf(x.decision, x.kind).cls}">${esc(decisionOf(x.decision, x.kind).label)}</span></td>
      <td class="acts"><button class="btn ghost sm" data-h-open="${x.id}">${x.done ? 'Ouvrir' : 'Reprendre'}</button>${x.report ? `<button class="btn ghost sm" data-h-pdf="${x.id}">PDF</button>` : ''}<button class="btn ghost sm" data-h-after="${x.id}" title="Nouveau contrôle après réparation">↻ Après répa.</button><button class="btn ghost sm danger" data-h-del="${x.id}">✕</button></td></tr>`).join('')}
    </tbody></table>`;
}
// Un seul gestionnaire par écran (affecté, pas ajouté) : évite les actions et boîtes de dialogue en double
function bindHistoryActions(root) {
  root.onclick = async e => {
    const b = e.target.closest('[data-h-open],[data-h-pdf],[data-h-after],[data-h-del]'); if (!b) return;
    if (b.dataset.hOpen) return openDiag(b.dataset.hOpen);
    if (b.dataset.hPdf) { const x = S.diags.find(y => y.id === b.dataset.hPdf); return openReport(x.report, x.kind); }
    if (b.dataset.hAfter) {
      const x = S.diags.find(y => y.id === b.dataset.hAfter);
      if (S.sys && x.serial && S.sys.serial !== x.serial) {
        const ok = await modal({ title: 'N° de série différent', html: `<p>Le diagnostic choisi concerne le S/N <b>${esc(x.serial)}</b>, mais ce poste est <b>${esc(S.sys.serial)}</b>. Le contrôle après réparation doit être lancé <b>sur le PC concerné</b>.</p>`, buttons: [{ label: 'Annuler', value: false, cls: 'ghost' }, { label: 'Continuer quand même', value: true }] });
        if (!ok) return;
      }
      const tech = S.lastTech || (await pickTechnician()); if (!tech) return;
      let full = null; try { full = await api.get(`/api/diag?id=${x.id}&kind=${x.kind}`); } catch { /* */ }
      return startDiagnostic({ previousId: x.id, kind: x.kind, technician: tech, ref: x.ref, customer: full?.customer, issue: full?.issue });
    }
    if (b.dataset.hDel) {
      const ok = await modal({ title: 'Supprimer ce diagnostic ?', html: '<p>Le diagnostic et ses photos seront supprimés définitivement (les rapports PDF déjà générés sont conservés).</p>', buttons: [{ label: 'Annuler', value: false, cls: 'ghost' }, { label: 'Supprimer', value: true, cls: 'danger' }] });
      if (!ok) return;
      const x = S.diags.find(y => y.id === b.dataset.hDel);
      await api.post(`/api/diag/delete?id=${b.dataset.hDel}&kind=${x?.kind || 'refurb'}`);
      S.diags = S.diags.filter(y => y.id !== b.dataset.hDel);
      go(S.view);
    }
  };
}
function renderHistory() {
  main().innerHTML = `
    <section class="card">
      <div class="row between wrap"><h2>Historique des diagnostics</h2>
        <div class="seg" id="hs-kind">${[['all', 'Tous'], ['refurb', '♻️ Reconditionnement'], ['repair', '🛠️ Réparations clients'], ...(testMode() ? [['test', '🧪 Test diag']] : [])].map(([k, l]) => `<button data-k="${k}" class="${S.histKind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="row gap"><input id="hs-q" placeholder="Rechercher : n° de série, modèle, client, référence, technicien…" class="search"><button class="btn ghost" id="hs-csv">⬇ Export CSV</button><button class="btn ghost" id="hs-folder">📁 Rapports</button></div></div>
      <div class="kpis" id="hs-kpi"></div>
      <div id="hs-table"></div>
    </section>`;
  const paint = () => {
    const q = $('#hs-q').value.toLowerCase();
    const list = S.diags.filter(x => (S.histKind === 'all' ? x.kind !== 'test' : x.kind === S.histKind) && (!q || [x.serial, x.model, x.manufacturer, x.ref, x.customer, x.technician, x.id].join(' ').toLowerCase().includes(q)));
    $('#hs-table').innerHTML = historyTable(list);
    const n = list.length, ok = list.filter(x => x.decision === 'ok' || x.decision === 'reserve').length;
    $('#hs-kpi').innerHTML = `<div><span>Diagnostics</span><b>${n}</b></div><div><span>Validés</span><b>${ok}</b></div><div><span>Score moyen</span><b>${n ? Math.round(list.reduce((a, x) => a + (x.score || 0), 0) / n) : '—'}</b></div><div><span>Après réparation</span><b>${list.filter(x => x.phase === 'after_repair').length}</b></div>`;
  };
  $('#hs-q').oninput = paint;
  $('#hs-kind').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; S.histKind = b.dataset.k; $$('#hs-kind button').forEach(x => x.classList.toggle('on', x === b)); paint(); };
  $('#hs-folder').onclick = () => api.post(`/api/open?what=reports&kind=${S.histKind === 'repair' || S.histKind === 'test' ? S.histKind : 'refurb'}`);
  $('#hs-csv').onclick = () => {
    const cols = ['id', 'kind', 'updatedAt', 'manufacturer', 'model', 'serial', 'customer', 'issue', 'ref', 'technician', 'phase', 'score', 'coverage', 'cosmetic', 'decision'];
    const rows = S.diags.filter(x => S.histKind === 'all' ? x.kind !== 'test' : x.kind === S.histKind);
    const val = (x, c) => c === 'decision' ? decisionOf(x[c], x.kind).label : c === 'kind' ? KINDS[x[c]]?.short : x[c];
    const csv = [cols.join(';'), ...rows.map(x => cols.map(c => `"${String(val(x, c) ?? '').replace(/"/g, '""')}"`).join(';'))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `historique_diagnostics_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  bindHistoryActions(main());
  paint();
}

// ------------------------------------------------------------------ paramètres
function renderSettings() {
  const s = S.settings;
  main().innerHTML = `
    <section class="card">
      <div class="row between"><h2>Paramètres</h2><button class="btn primary" id="st-save">💾 Enregistrer</button></div>
      <div class="grid2">
        <div><h4>Techniciens</h4><div id="st-techs"></div><button class="btn ghost" id="st-addtech">+ Ajouter un technicien</button></div>
        <div><h4>Magasin (en-tête du rapport)</h4><div class="form-grid one">
          ${[['name', 'Nom commercial'], ['legal', 'Raison sociale'], ['address', 'Adresse'], ['phone', 'Téléphone'], ['email', 'E-mail'], ['web', 'Site web'], ['siret', 'SIRET'], ['slogan', 'Signature']].map(([k, l]) => `<label>${l}<input data-shop="${k}" value="${esc(s.shop[k] || '')}"></label>`).join('')}
          <label>Logo (PNG) <input type="file" accept="image/png,image/jpeg" id="st-logo"></label>
          ${s.hasLogo ? `<img src="/data/logo.png?t=${Date.now()}" class="logo-prev">` : '<span class="muted small">Sans logo personnalisé, le rapport affiche le logo IZYOS.</span>'}
        </div></div>
      </div>
      <div class="grid2">
        <div><h4>Seuils de décision</h4><div class="form-grid">
          <label>Score mini « Validé » <input type="number" data-th="validate" value="${s.thresholds.validate}"></label>
          <label>Score mini « Avec réserves » <input type="number" data-th="reserve" value="${s.thresholds.reserve}"></label>
          <label>Batterie défectueuse sous (%) <input type="number" data-bat="fail" value="${s.battery.fail}"></label>
          <label>Batterie à surveiller sous (%) <input type="number" data-bat="warn" value="${s.battery.warn}"></label>
          <label>Cycles max batterie <input type="number" data-bat="cycles" value="${s.battery.cycles}"></label>
          <label>Clavier par défaut <select id="st-kb"><option value="azerty" ${s.keyboardLayout === 'azerty' ? 'selected' : ''}>AZERTY</option><option value="qwerty" ${s.keyboardLayout === 'qwerty' ? 'selected' : ''}>QWERTY</option></select></label>
          <label>Durée du test de charge (s) <input type="number" id="st-stress" value="${s.stressSeconds}"></label>
        </div></div>
        <div><h4>Dossier des données</h4>
          <p class="muted small">Diagnostics, photos et rapports. ${PLATFORM === 'windows' ? 'Indiquez un partage réseau (ex. <code>\\\\192.168.10.2\\diagnostics</code>) pour centraliser l\'historique de tous les postes de l\'atelier.' : `Sous ${PLATFORM === 'mac' ? 'macOS' : 'Linux'}, montez d'abord le partage du NAS puis indiquez son chemin (ex. <code>${PLATFORM === 'mac' ? '/Volumes/diagnostics' : '/mnt/nas/diagnostics'}</code>).`}</p>
          <div class="row gap"><input id="st-dir" value="${esc(S.config.dataDir || '')}" class="grow"><button class="btn" id="st-dirsave">Appliquer</button></div>
          <h4 style="margin-top:20px">Affichage</h4>
          <label class="switch"><input type="checkbox" id="st-autofs" ${autoFs() ? 'checked' : ''}> Passer en plein écran au déverrouillage (sur ce poste)</label>
          <p class="muted small">Alt+Tab et la touche Windows permettent toujours d'aller sur d'autres fenêtres. Bouton « ⛶ » en haut ou touche F11 pour basculer.</p>
          <p class="muted small">Zoom : boutons <b>− / +</b> en haut à droite (clic sur la valeur = automatique). Le mode Auto adapte l'affichage aux écrans réglés en 125 % / 150 % dans Windows.</p>
          <button class="btn ghost" id="st-notes">📝 Notes de version</button>
          <p class="muted small"><b>IZYOS Diagnostic ${esc(appVersion())}</b> · PowerShell ${esc(S.config.ps || '')} · ${S.config.isAdmin ? 'administrateur ✓' : 'sans droits administrateur ⚠'} · navigateur : ${esc(S.config.browser || 'introuvable')}</p>
          <button class="btn ghost" id="st-open">📁 Ouvrir le dossier des données</button>
          <h4 style="margin-top:20px">Mot de passe de l'application</h4>
          <div class="form-grid">
            <label>Actuel<input type="text" class="pw" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" id="pw-old"></label>
            <label>Nouveau<input type="text" class="pw" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" id="pw-new"></label>
            <label>Confirmation<input type="text" class="pw" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" id="pw-new2"></label>
          </div>
          <button class="btn" id="pw-save" style="margin-top:10px">🔑 Changer le mot de passe</button>
          <p class="muted small">Le mot de passe est commun à tous les postes qui utilisent ce dossier de données.</p>
        </div>
      </div>
      <h4>Pondération et criticité des tests</h4>
      <table class="tbl"><thead><tr><th>Test</th><th>Appareils</th><th>Poids</th><th>Bloquant si défectueux</th><th>Obligatoire pour valider</th></tr></thead><tbody>
        ${TESTS.map(t => `<tr><td>${t.icon} ${esc(t.label)}</td><td class="small">${t.forms.map(f => FORMS[f]).join(', ')}</td><td><input type="number" min="0" max="50" class="num" data-tw="${t.id}" value="${s.tests[t.id].weight}"></td><td><input type="checkbox" data-tc="${t.id}" ${s.tests[t.id].critical ? 'checked' : ''}></td><td><input type="checkbox" data-tr="${t.id}" ${s.tests[t.id].required ? 'checked' : ''}></td></tr>`).join('')}
      </tbody></table>
      <button class="btn ghost" id="st-reset">Rétablir les valeurs par défaut des tests</button>
    </section>`;
  const techs = () => {
    $('#st-techs').innerHTML = s.technicians.map((t, i) => `<div class="row gap tech"><input data-tn="${i}" value="${esc(t.name)}" placeholder="Nom"><label class="switch"><input type="checkbox" data-ta="${i}" ${t.active !== false ? 'checked' : ''}> actif</label><button class="btn ghost sm danger" data-td="${i}">✕</button></div>`).join('') || '<p class="muted">Aucun technicien.</p>';
  };
  techs();
  const m = main();
  m.oninput = e => {
    const t = e.target;
    if (t.dataset.shop) s.shop[t.dataset.shop] = t.value;
    if (t.dataset.th) s.thresholds[t.dataset.th] = +t.value;
    if (t.dataset.bat) s.battery[t.dataset.bat] = +t.value;
    if (t.dataset.tw) s.tests[t.dataset.tw].weight = +t.value;
    if (t.dataset.tn) s.technicians[+t.dataset.tn].name = t.value;
    if (t.id === 'st-stress') s.stressSeconds = +t.value;
  };
  m.onchange = async e => {
    const t = e.target;
    if (t.dataset.tc) s.tests[t.dataset.tc].critical = t.checked;
    if (t.dataset.tr) s.tests[t.dataset.tr].required = t.checked;
    if (t.dataset.ta) s.technicians[+t.dataset.ta].active = t.checked;
    if (t.id === 'st-kb') s.keyboardLayout = t.value;
    if (t.id === 'st-autofs') { try { localStorage.setItem('izyosAutoFs', t.checked ? '1' : '0'); } catch { /* */ } }
    if (t.id === 'st-logo' && t.files[0]) { await api.post('/api/logo', t.files[0], t.files[0].type); s.hasLogo = true; await saveSettings(); toast('Logo enregistré', 'success'); renderSettings(); }
  };
  m.onclick = async e => {
    const t = e.target;
    if (t.dataset.td) { s.technicians.splice(+t.dataset.td, 1); techs(); }
    if (t.id === 'st-addtech') { s.technicians.push({ id: 't' + Date.now(), name: '', active: true }); techs(); m.querySelector(`[data-tn="${s.technicians.length - 1}"]`).focus(); }
    if (t.id === 'st-save') { s.technicians = s.technicians.filter(x => x.name.trim()); await saveSettings(); toast('Paramètres enregistrés', 'success'); }
    if (t.id === 'st-reset') { s.tests = defaultSettings().tests; renderSettings(); }
    if (t.id === 'st-open') api.post('/api/open?what=data');
    if (t.id === 'st-notes') showChangelog();
    if (t.id === 'pw-save') {
      const n1 = $('#pw-new').value, n2 = $('#pw-new2').value;
      if (n1 !== n2) return toast('Les deux nouveaux mots de passe ne correspondent pas.', 'error');
      try { await api.post('/api/password', { old: $('#pw-old').value, new: n1 }); toast('Mot de passe modifié', 'success'); ['#pw-old', '#pw-new', '#pw-new2'].forEach(x => ($(x).value = '')); }
      catch (err) { toast(err.message, 'error'); }
    }
    if (t.id === 'st-dirsave') {
      try { const r = await api.post('/api/config', { dataDir: $('#st-dir').value.trim() }); S.config.dataDir = r.dataDir; toast('Dossier des données appliqué', 'success'); await init(true); go('settings'); }
      catch (err) { toast(err.message, 'error', 6000); }
    }
  };
}

// ------------------------------------------------------------------ init
async function init(reload = false) {
  try { S.config = await api.get('/api/config'); } catch { $('#main').innerHTML = '<div class="card alert warn">Moteur IZYOS Diagnostic injoignable. Relancez l\'application IZYOS Diagnostic.</div>'; return false; }
  try { S.settings = mergeSettings(await api.get('/api/settings')); } catch { S.settings = defaultSettings(); }
  if (!reload) { try { const r = await api.get('/api/settings'); if (!r) await saveSettings(); } catch { /* */ } }
  await loadDiags();
  setPlatform(S.config.platform || 'windows');
  const PLAT = { windows: '', linux: '🐧 Linux', mac: ' macOS' }[S.config.platform || 'windows'];
  $('#ver').innerHTML = `v${esc(S.config.version)}<small>${esc(fmtDay(S.config.date))}${PLAT ? ` · ${PLAT}` : ''}</small>`;
  return true;
}
// ------------------------------------------------------------------ verrouillage par mot de passe
let started = false;
function showLock(msg = '') {
  if ($('#lock')) return;
  cleanup();
  const w = document.createElement('div');
  w.id = 'lock';
  w.innerHTML = `<form class="lock-box" autocomplete="off">
      <div class="wordmark"><img src="img/logo-izyos.png" alt="IZYOS"><small>DIAGNOSTIC</small></div>
      <p>Application protégée. Saisissez le mot de passe pour continuer.</p>
      <input type="text" class="pw" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" id="lock-pw" placeholder="Mot de passe" autofocus>
      <button class="btn-launch small" type="submit">🔓 Déverrouiller</button>
      <div class="lock-err" id="lock-err">${esc(msg)}</div>
    </form>`;
  document.body.appendChild(w);
  const inp = w.querySelector('#lock-pw'); setTimeout(() => inp.focus(), 50);
  w.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    if (autoFs()) enterFullscreen();
    const btn = w.querySelector('button'); btn.disabled = true; $('#lock-err').textContent = '';
    try {
      const r = await api.post('/api/login', { password: inp.value });
      if (r && r.ok) { w.remove(); if (!started) start(); else go(S.view === 'diag' && S.diag ? 'diag' : S.view); return; }
    } catch (err) { $('#lock-err').textContent = err.message; }
    btn.disabled = false; inp.value = ''; inp.focus();
  };
}
window.addEventListener('izyos-locked', () => showLock('Session expirée : saisissez à nouveau le mot de passe.'));
async function lockNow() {
  if (S.diag) await saveNow();
  try { await api.post('/api/logout'); } catch { /* */ }
  showLock();
}

async function start() {
  started = true;
  if (!(await init())) return;
  go('home');
  changelogIfNew();
  S.sysPromise = api.get('/api/system');
  S.sysPromise.then(s => { S.sys = s; if (S.view === 'home') renderHome(); }).catch(e => { const c = $('#h-pc'); if (c) c.innerHTML = `<div class="alert warn">Identification impossible : ${esc(e.message)}</div>`; });
}

// signal de présence vers le moteur (il s'arrête quand la fenêtre est fermée)
setInterval(() => { fetch('/api/ping', { cache: 'no-store' }).catch(() => {}); }, 20000);
window.addEventListener('pagehide', () => { try { navigator.sendBeacon('/api/bye'); } catch { /* */ } });

document.addEventListener('DOMContentLoaded', async () => {
  applyZoom();
  $('#zoom').onclick = e => { const b = e.target.closest('[data-z]'); if (b) setZoom(b.dataset.z); };
  $('#ver').onclick = () => showChangelog();
  // mode caché « Test diag » : Ctrl + Maj + D (mémorisé sur ce PC seulement)
  document.addEventListener('keydown', async e => {
    if (!(e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd'))) return;
    e.preventDefault();
    const on = !testMode();
    try { localStorage.setItem('izyos-testmode', on ? '1' : '0'); } catch { /* */ }
    if (!on && S.homeKind === 'test') S.homeKind = null;
    if (!on && S.histKind === 'test') S.histKind = 'all';
    toast(on ? '🧪 Mode « Test diag » activé sur ce PC' : 'Mode « Test diag » désactivé', 'info');
    await loadDiags();
    if (S.view === 'home' || S.view === 'history') go(S.view);
  });
  $('#topnav').onclick = e => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    if (b.dataset.go === 'quit') return quit();
    if (b.dataset.go === 'lock') return lockNow();
    if (b.dataset.go === 'fs') return toggleFullscreen();
    if (b.dataset.go === 'home' && S.view === 'diag' && S.diag) { saveNow(); }
    go(b.dataset.go);
  };
  let auth = false;
  try { auth = (await (await fetch('/api/session', { cache: 'no-store' })).json()).authenticated; } catch { $('#main').innerHTML = '<div class="card alert warn">Moteur IZYOS Diagnostic injoignable. Relancez l\'application IZYOS Diagnostic.</div>'; return; }
  if (auth) start(); else showLock();
});
async function quit() {
  const ok = await modal({ title: 'Quitter IZYOS Diagnostic ?', html: '<p>Le diagnostic en cours est enregistré et pourra être repris.</p>', buttons: [{ label: 'Annuler', value: false, cls: 'ghost' }, { label: 'Quitter', value: true }] });
  if (!ok) return;
  cleanup();
  if (S.diag) await saveNow();
  try { await api.post('/api/shutdown'); } catch { /* */ }
  if (isNative()) { try { await window.pywebview.api.quit(); } catch { /* */ } }
  document.body.innerHTML = '<div class="bye"><div class="wordmark"><img src="img/logo-izyos.png" alt="IZYOS"></div><p>Vous pouvez fermer cette fenêtre.</p></div>';
  setTimeout(() => window.close(), 300);
}
window.addEventListener('beforeunload', () => { if (S.diag) saveNow(); });
