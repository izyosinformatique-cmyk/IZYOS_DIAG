// Définition des tests, règles d'évaluation et notation /100
// Système sur lequel tourne le moteur (windows / linux / mac) — fixé au démarrage
export let PLATFORM = 'windows';
export function setPlatform(p) { PLATFORM = p || 'windows'; }

export const FORMS = { laptop: 'PC portable', desktop: 'Unité centrale', aio: 'Tout-en-un' };
const ALL = ['laptop', 'desktop', 'aio'];

export const TESTS = [
  { id: 'devices',    label: 'Périphériques & pilotes',      cat: 'Système',       type: 'auto',   weight: 4,  forms: ALL, critical: false, required: false, icon: '🧩' },
  { id: 'memory',     label: 'Mémoire vive (RAM)',           cat: 'Système',       type: 'auto',   weight: 6,  forms: ALL, critical: true,  required: false, icon: '🧠' },
  { id: 'storage',    label: 'SSD / disque dur (SMART)',     cat: 'Stockage',      type: 'auto',   weight: 12, forms: ALL, critical: true,  required: true,  icon: '💾' },
  { id: 'battery',    label: 'Batterie',                     cat: 'Alimentation',  type: 'auto',   weight: 10, forms: ['laptop'], critical: true, required: true, icon: '🔋' },
  { id: 'thermal',    label: 'Températures au repos',        cat: 'Refroidissement', type: 'auto', weight: 3,  forms: ALL, critical: false, required: false, icon: '🌡️' },
  { id: 'network',    label: 'Wi-Fi & Bluetooth',            cat: 'Réseau',        type: 'auto',   weight: 6,  forms: ALL, critical: true,  required: true,  icon: '📶' },
  { id: 'activation', get label() { return PLATFORM === 'mac' ? 'Verrouillage d\'activation & MDM' : PLATFORM === 'linux' ? 'Clé Windows (BIOS)' : 'Licence Windows'; }, cat: 'Système', type: 'auto', weight: 2, forms: ALL, critical: false, required: false, icon: '🪪' },
  { id: 'perf',       label: 'Benchmark performances',       cat: 'Performances',  type: 'auto',   weight: 4,  forms: ALL, critical: false, required: false, icon: '🚀' },
  { id: 'security',   get label() { return PLATFORM === 'mac' ? 'Sécurité & verrouillages' : 'BIOS & verrouillages'; },         cat: 'Sécurité',      type: 'auto',   weight: 4,  forms: ALL, critical: true,  required: false, icon: '🔐' },
  { id: 'updates',    get label() { return PLATFORM === 'mac' ? 'macOS & mises à jour' : PLATFORM === 'linux' ? 'Système & mises à jour' : 'Windows & mises à jour'; }, cat: 'Système',       type: 'auto',   weight: 2,  forms: ALL, critical: false, required: false, icon: '🔄' },
  { id: 'events',     label: 'Historique des pannes (30 j)', cat: 'Système',       type: 'auto',   weight: 4,  forms: ALL, critical: false, required: false, icon: '📜' },
  { id: 'surface',    label: 'Surface du disque',            cat: 'Stockage',      type: 'auto',   weight: 6,  forms: ALL, critical: true,  required: false, icon: '🧭' },
  { id: 'screen',     label: 'Écran',                        cat: 'Affichage',     type: 'manual', weight: 12, forms: ['laptop', 'aio'], critical: true, required: true, icon: '🖥️' },
  { id: 'keyboard',   label: 'Clavier',                      cat: 'Saisie',        type: 'manual', weight: 10, forms: ['laptop'], critical: true, required: true, icon: '⌨️' },
  { id: 'touchpad',   label: 'Pavé tactile',                 cat: 'Saisie',        type: 'manual', weight: 6,  forms: ['laptop'], critical: true, required: true, icon: '🖱️' },
  { id: 'audio',      label: 'Haut-parleurs',                cat: 'Audio',         type: 'manual', weight: 6,  forms: ALL, critical: false, required: false, icon: '🔊' },
  { id: 'microphone', label: 'Microphone',                   cat: 'Audio',         type: 'manual', weight: 3,  forms: ALL, critical: false, required: false, icon: '🎙️' },
  { id: 'webcam',     label: 'Webcam',                       cat: 'Multimédia',    type: 'manual', weight: 4,  forms: ['laptop', 'aio'], critical: false, required: false, icon: '📷' },
  { id: 'ports',      label: 'Ports & connectiques',         cat: 'Connectique',   type: 'manual', weight: 8,  forms: ALL, critical: false, required: true, icon: '🔌' },
  { id: 'charger',    label: 'Chargeur & charge',            cat: 'Alimentation',  type: 'manual', weight: 6,  forms: ['laptop'], critical: true, required: false, icon: '⚡' },
  { id: 'stability',  label: 'Stabilité processeur + mémoire', cat: 'Performances', type: 'manual', weight: 6, forms: ALL, critical: true, required: false, icon: '🧪' },
  { id: 'gpu',        label: 'Carte graphique (3D)',         cat: 'Affichage',     type: 'manual', weight: 4,  forms: ALL, critical: false, required: false, icon: '🎮' },
  { id: 'cooling',    label: 'Ventilation sous charge',      cat: 'Refroidissement', type: 'manual', weight: 6, forms: ALL, critical: false, required: false, icon: '🌀' },
];
export const TEST_BY_ID = Object.fromEntries(TESTS.map(t => [t.id, t]));

/** Préparation à la vente (PC à reconditionner) : liste de fin, hors notation */
export const PRESALE = [
  { key: 'image', get label() { return PLATFORM === 'mac' ? 'macOS réinstallé (« Effacer contenu et réglages ») et à jour' : PLATFORM === 'linux' ? 'Système installé (image déployée) et à jour' : 'Image Windows déployée (AOMEI) et Windows activé'; } },
  { key: 'account', label: 'Aucune session ni compte de l\'ancien propriétaire (premier démarrage prêt pour le client)' },
  { key: 'data', label: 'Données de l\'ancien propriétaire effacées' },
  { key: 'bios', get label() { return PLATFORM === 'mac' ? 'Localiser / iCloud désactivé, Mac libéré de l\'entreprise (MDM / DEP), mot de passe programme interne retiré' : 'Mot de passe BIOS retiré, antivol désactivé, PC libéré de l\'entreprise (Autopilot / Intune)'; } },
  { key: 'updates', label: 'Windows, pilotes et BIOS à jour' },
  { key: 'clean', label: 'Nettoyage : poussière / ventilation, clavier, écran, coque' },
  { key: 'paste', label: 'Pâte thermique refaite si températures élevées', optional: true },
  { key: 'charger', label: 'Chargeur fourni et testé', forms: ['laptop'] },
  { key: 'label', label: 'Étiquette posée, n° de série noté pour le stock' },
];
export const presaleItems = form => PRESALE.filter(x => !x.forms || x.forms.includes(form || 'desktop'));

export const STATUS = {
  ok:       { label: 'Conforme',       cls: 'ok' },
  warn:     { label: 'À surveiller',   cls: 'warn' },
  fail:     { label: 'Défectueux',     cls: 'fail' },
  untested: { label: 'Non testé',      cls: 'untested' },
  na:       { label: 'Non applicable', cls: 'na' },
  running:  { label: 'En cours…',      cls: 'running' },
};
const RANK = { ok: 0, na: 0, untested: 1, warn: 2, fail: 3 };
export const worst = (...st) => st.filter(Boolean).reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

export const DECISIONS = {
  ok:         { label: 'VALIDÉ POUR LA VENTE',            cls: 'ok' },
  reserve:    { label: 'VALIDÉ AVEC RÉSERVES',            cls: 'warn' },
  repair:     { label: 'NON CONFORME — RÉPARATION REQUISE', cls: 'fail' },
  incomplete: { label: 'DIAGNOSTIC INCOMPLET',            cls: 'untested' },
  parts:      { label: 'PIÈCES DÉTACHÉES / RECYCLAGE',     cls: 'fail' },
};

// Type de diagnostic
export const KINDS = {
  refurb: { label: 'PC à reconditionner', short: 'Reconditionnement', icon: '♻️', hint: 'Reprise / achat, avant remise en vente' },
  repair: { label: 'PC client à réparer', short: 'Réparation client', icon: '🛠️', hint: 'PC apporté par un client — dossier séparé' },
  test: { label: 'Test diag', short: 'Test diag', icon: '🧪', hint: 'Essais de l\'application — dossier séparé, hors historique', hidden: true },
};
/** Mode « Test diag » (caché) : activé sur ce PC uniquement par Ctrl + Maj + D */
export const testMode = () => { try { return localStorage.getItem('izyos-testmode') === '1'; } catch { return false; } };
const REPAIR_LABELS = {
  ok: 'PC EN BON ÉTAT DE FONCTIONNEMENT', reserve: 'FONCTIONNEL AVEC RÉSERVES',
  repair: 'PANNE(S) DÉTECTÉE(S) — RÉPARATION À PRÉVOIR', parts: 'NON RÉPARABLE / NON RENTABLE',
};
/** Libellé et couleur d'une décision selon le type de diagnostic */
export function decisionOf(key, kind) {
  const d = DECISIONS[key] || DECISIONS.incomplete;
  return kind === 'repair' && REPAIR_LABELS[key] ? { ...d, label: REPAIR_LABELS[key] } : d;
}

export function defaultSettings() {
  return {
    shop: {
      name: 'IZYOS Informatique', legal: 'SARL IZYOS INFORMATIQUE',
      address: '17 rue de l\'Amitié, 25000 Besançon', phone: '03 81 88 31 79',
      email: 'contact@izyos.com', web: 'www.izyos.com', siret: '409 546 249 00031',
      slogan: 'Réparez, Réutilisez, Renouvelez',
    },
    technicians: [
      { id: 't1', name: 'Hugo', active: true },
      { id: 't2', name: 'Yvon', active: true },
    ],
    thresholds: { validate: 85, reserve: 65 },
    battery: { fail: 50, warn: 70, cycles: 800 },
    keyboardLayout: 'azerty',
    stressSeconds: 60,
    hasLogo: false,
    tests: Object.fromEntries(TESTS.map(t => [t.id, { weight: t.weight, critical: t.critical, required: t.required }])),
  };
}

export function mergeSettings(s) {
  const d = defaultSettings();
  if (!s || typeof s !== 'object') return d;
  const out = { ...d, ...s, shop: { ...d.shop, ...(s.shop || {}) }, thresholds: { ...d.thresholds, ...(s.thresholds || {}) }, battery: { ...d.battery, ...(s.battery || {}) } };
  out.tests = {};
  for (const t of TESTS) out.tests[t.id] = { ...d.tests[t.id], ...((s.tests || {})[t.id] || {}) };
  if (!Array.isArray(out.technicians)) out.technicians = d.technicians;
  return out;
}

export const applicable = (test, form) => test.forms.includes(form || 'desktop');

// ------------------------------------------------------------------ évaluations automatiques

const D = (text, critical = false) => ({ text, critical });
const r0 = v => (v == null || isNaN(v) ? null : Math.round(v));

export function evalDevices(d, extra = {}) {
  if (!d) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  const sp = (extra.special && extra.special.devices) || [];
  const panels = (extra.panels && extra.panels.panels) || [];
  const spText = sp.length ? ` · ${[...new Set(sp.map(x => x.kind))].join(', ')}` : '';
  const spDef = sp.filter(x => !x.ok).map(x => D(`${x.kind} en erreur : ${x.name}`));
  const extraMeasures = { special: sp, panels };
  if (d.na) return { status: 'na', summary: 'Non applicable sur Mac (pilotes intégrés à macOS)', defects: [], measures: extraMeasures };
  const errs = d.errors || [];
  const disabled = errs.filter(e => e.code === 22);
  const real = errs.filter(e => e.code !== 22);
  const defects = real.map(e => D(`Périphérique en erreur (code ${e.code}${e.code === 28 ? ' – pilote manquant' : ''}) : ${e.name || e.id}`)).concat(spDef.filter(x => !real.some(e => x.text.includes(e.name))));
  let summary = real.length ? `${real.length} périphérique(s) en erreur` : 'Tous les périphériques fonctionnent';
  if (disabled.length) summary += ` · ${disabled.length} désactivé(s)`;
  summary += spText;
  const p = panels.find(x => x.internal) || panels[0];
  if (p) summary += ` · dalle ${panelText(p)}`;
  return { status: real.length || spDef.length ? 'warn' : 'ok', summary, defects, measures: { errors: real.length, disabled: disabled.length, total: d.total, ...extraMeasures } };
}

export function panelText(p) {
  return [p.makerName, p.model || p.productCode, p.sizeInch ? `≈${String(p.sizeInch).replace('.', ',')}"` : '', p.year ? `fabriquée ${p.week ? `sem. ${p.week} ` : ''}${p.year}` : ''].filter(Boolean).join(' ');
}

// Historique des pannes : journaux du système sur 30 jours
export function evalEvents(e) {
  if (!e) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  if (e.na) return { status: 'na', summary: 'Non disponible sur Mac (pas de journal exploitable sans droits étendus)', defects: [] };
  if (e.error && !e.items?.length && !e.bsod && !e.unexpected) return { status: 'untested', summary: `Journaux illisibles : ${e.error}`, defects: [] };
  const defects = []; let st = 'ok';
  const up = s => { if (s === 'fail' || (s === 'warn' && st === 'ok')) st = s; };
  if (e.wheaFatal) { up('fail'); defects.push(D(`${e.wheaFatal} erreur(s) matérielle(s) fatale(s) (processeur, mémoire ou carte mère)`, true)); }
  if (e.bsod >= 3) { up('fail'); defects.push(D(`${e.bsod} écrans bleus en 30 jours (instabilité matérielle ou pilote)`)); }
  else if (e.bsod) { up('warn'); defects.push(D(`${e.bsod} écran(s) bleu(s) en 30 jours`)); }
  if (e.diskErrors >= 10) { up('fail'); defects.push(D(`${e.diskErrors} erreurs disque dans les journaux (disque ou câble défaillant)`)); }
  else if (e.diskErrors) { up('warn'); defects.push(D(`${e.diskErrors} erreur(s) disque dans les journaux`)); }
  if (e.ntfs) { up('warn'); defects.push(D(`${e.ntfs} corruption(s) du système de fichiers`)); }
  if (e.unexpected >= 3) { up('warn'); defects.push(D(`${e.unexpected} arrêts brutaux (coupure, plantage ou batterie vide)`)); }
  if (e.gpuResets >= 3) { up('warn'); defects.push(D(`${e.gpuResets} plantages du pilote graphique`)); }
  if (e.wheaCorrected >= 10) { up('warn'); defects.push(D(`${e.wheaCorrected} erreurs matérielles corrigées (à surveiller)`)); }
  const parts = [];
  if (e.bsod) parts.push(`${e.bsod} écran(s) bleu(s)`);
  if (e.unexpected) parts.push(`${e.unexpected} arrêt(s) brutal(aux)`);
  if (e.wheaFatal || e.wheaCorrected) parts.push(`${e.wheaFatal + e.wheaCorrected} erreur(s) matérielle(s)`);
  if (e.diskErrors) parts.push(`${e.diskErrors} erreur(s) disque`);
  if (e.gpuResets) parts.push(`${e.gpuResets} plantage(s) graphique(s)`);
  const summary = parts.length ? `30 derniers jours : ${parts.join(', ')}` : 'Aucune panne enregistrée sur 30 jours';
  return { status: st, summary, defects, measures: { bsod: e.bsod, unexpected: e.unexpected, wheaFatal: e.wheaFatal, wheaCorrected: e.wheaCorrected, diskErrors: e.diskErrors, ntfs: e.ntfs, gpuResets: e.gpuResets, appCrashes: e.appCrashes, minidumps: e.minidumps }, details: { items: (e.items || []).slice(0, 20) } };
}

// Surface du disque : lectures réparties sur tout le disque
export function evalSurface(r) {
  if (!r || r.error && !r.disks) return { status: 'untested', summary: r ? `Test impossible : ${r.error}` : 'Données indisponibles', defects: [] };
  const disks = r.disks || [];
  if (!disks.length) return { status: 'untested', summary: 'Aucun disque interne testé', defects: [] };
  const defects = []; let st = 'ok'; const parts = [];
  for (const d of disks) {
    if (d.error) { parts.push(`${d.name} : non testé (${d.error})`); if (st === 'ok') st = 'untested'; continue; }
    const n = d.samples.length;
    if (d.errors) { st = 'fail'; defects.push(D(`${d.name} : ${d.errors} zone(s) illisible(s) (secteurs défectueux vers ${d.errorAt.slice(0, 3).join(', ')} Go)`, true)); }
    else if (d.slow > Math.max(2, n * 0.05)) { if (st !== 'fail') st = 'warn'; defects.push(D(`${d.name} : ${d.slow} zone(s) très lente(s) sur ${n} (disque fatigué)`)); }
    parts.push(`${d.name} : ${n} zones lues, ${Math.round(d.medianMBs || 0)} Mo/s (min ${Math.round(d.minMBs || 0)})${d.errors ? `, ${d.errors} illisible(s)` : d.slow ? `, ${d.slow} lente(s)` : ''}`);
  }
  if (st === 'untested' && disks.some(d => !d.error)) st = 'ok';
  return { status: st, summary: parts.join(' · '), defects, measures: { disks: disks.map(d => ({ name: d.name, medianMBs: d.medianMBs, minMBs: d.minMBs, errors: d.errors, slow: d.slow, zones: d.samples?.length })) }, details: { curves: disks.map(d => ({ name: d.name, samples: d.samples })) } };
}

export function evalMemory(m, sys, q = null) {
  const ram = (sys && sys.ram) || {};
  const mods = ram.modules || [];
  // Description : capacité, type, fréquence, barrettes
  const types = [...new Set(mods.map(x => x.type).filter(Boolean))].join('/');
  const freqs = mods.map(x => x.configuredSpeed || x.speed).filter(Boolean);
  const freq = freqs.length ? Math.min(...freqs) : null;
  const sizes = mods.map(x => x.sizeGB);
  let desc = ram.totalGB ? [`${ram.totalGB} Go`, types, freq ? `${freq} MHz` : '',
    mods.length && /soud/i.test(mods[0].slot || '') ? '(mémoire unifiée soudée)' :
    mods.length ? `(${mods.length > 1 && sizes.every(v => v === sizes[0]) ? `${mods.length} × ${sizes[0]} Go` : sizes.map(v => v + ' Go').join(' + ')}${ram.slots ? `, ${mods.length}/${ram.slots} emplacements` : ''})` : ''].filter(Boolean).join(' ') : 'Mémoire non identifiée';
  const brands = mods.filter(x => x.manufacturer || x.partNumber).map(x => [x.manufacturer && !/^(unknown|undefined|0+|[0-9A-F]{4})$/i.test(x.manufacturer) ? x.manufacturer : '', (x.partNumber || '').trim()].filter(Boolean).join(' ')).filter(Boolean);
  const measures = { totalGB: ram.totalGB, visibleGB: ram.visibleGB, type: types, mhz: freq, modules: mods.length, slots: ram.slots, date: m && m.date, parts: brands };
  const uniq = [...new Set(brands)];
  if (uniq.length) desc += ` · ${uniq.join(' + ')}`;
  const defects = []; let st = 'ok';
  if (ram.totalGB && ram.visibleGB && ram.visibleGB < ram.totalGB - Math.max(1, ram.totalGB * 0.15)) {
    st = 'warn'; defects.push(D(`Seulement ${ram.visibleGB} Go utilisables sur ${ram.totalGB} Go installés (barrette mal reconnue ?)`));
  }
  if (freqs.length > 1 && new Set(freqs).size > 1) defects.push(D(`Barrettes de fréquences différentes (${[...new Set(freqs)].join(' / ')} MHz)`));
  if (q && !q.error && q.testedMB) measures.quick = { testedMB: q.testedMB, errors: q.errors, seconds: q.seconds };
  if (q && q.errors > 0) {
    return { status: 'fail', summary: `${desc} · test rapide : ${q.errors} zone(s) en erreur sur ${Math.round(q.testedMB / 102.4) / 10} Go testés`, defects: [D(`Erreurs détectées par le test rapide de la mémoire vive (${q.errors} zone(s) de 4 Ko) : barrette défectueuse`, true), ...defects], measures };
  }
  if (m && m.found && !m.ok) {
    return { status: 'fail', summary: `${desc} · erreurs détectées au test mémoire du ${m.date}`, defects: [D('Erreurs matérielles détectées sur la mémoire vive', true), ...defects], measures };
  }
  let tail;
  const quick = q && !q.error && q.testedMB ? `test rapide OK (${Math.round(q.testedMB / 102.4) / 10} Go, ${q.seconds} s)` : '';
  if (m && m.found) tail = `test mémoire OK (${m.date})`;
  else if (m && m.unsupported) tail = m.mac ? 'test approfondi : Diagnostics Apple au démarrage' : 'test approfondi : memtest86+ au démarrage';
  else tail = 'test mémoire approfondi non réalisé';
  if (quick) tail = m && m.found ? `${quick} · ${tail}` : `${quick} · ${tail.replace('test mémoire approfondi non réalisé', 'test approfondi non réalisé')}`;
  if (!ram.totalGB) return { status: (m && m.found) || quick ? 'ok' : 'untested', summary: `${desc} · ${tail}`, defects, measures };
  return { status: st, summary: `${desc} · ${tail}`, defects, measures };
}

export const isInternal = dk => !/^(USB|SD|MMC|File Backed Virtual|Virtual|iSCSI)$/i.test(dk.bus || '');

/** Usage du disque : heures d'allumage, démarrages, volume écrit */
export function usageText(d) {
  const nf = v => Math.round(v).toLocaleString('fr-FR');
  const u = [];
  if (d.powerOnHours > 0) u.push(`${nf(d.powerOnHours)} h d'utilisation${d.powerOnHours >= 48 ? ` (≈ ${d.powerOnHours >= 8760 ? (d.powerOnHours / 8760).toFixed(1).replace('.', ',') + ' ans' : Math.round(d.powerOnHours / 24) + ' jours'} allumé)` : ''}`);
  if (d.powerCycles > 0) u.push(`${nf(d.powerCycles)} démarrages`);
  if (d.writtenTB > 0) u.push(`${String(d.writtenTB).replace('.', ',')} To écrits`);
  if (d.unsafeShutdowns > 0) u.push(`${nf(d.unsafeShutdowns)} coupures brutales`);
  return u.length ? ` · ${u.join(', ')}` : '';
}

export function evalStorage(s) {
  if (!s) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  const disks = (s.disks || []).filter(isInternal);
  if (s.smartUnavailable) return { status: 'untested', summary: s.error || 'SMART non lu', defects: [], measures: { disks: disks.map(d => ({ model: d.model, sizeGB: d.sizeGB, type: d.mediaType, bus: d.bus })) } };
  if (!disks.length) return { status: 'fail', summary: s.error ? `Lecture impossible : ${s.error}` : 'Aucun disque interne détecté', defects: [D('Aucun disque interne détecté', true)] };
  const defects = []; let st = 'ok'; const parts = [];
  for (const d of disks) {
    const name = `${d.model} (${d.sizeGB} Go)`;
    const life = d.wear != null ? 100 - d.wear : null;
    if (/Unhealthy/i.test(d.health)) { st = worst(st, 'fail'); defects.push(D(`${name} : état SMART défaillant`, true)); }
    else if (/Warning/i.test(d.health)) { st = worst(st, 'warn'); defects.push(D(`${name} : avertissement SMART`)); }
    if (d.wear != null) {
      if (d.wear >= 90) { st = worst(st, 'fail'); defects.push(D(`${name} : usure ${d.wear} % (durée de vie restante ${life} %)`, true)); }
      else if (d.wear >= 70) { st = worst(st, 'warn'); defects.push(D(`${name} : usure avancée ${d.wear} %`)); }
    }
    const unc = (d.readErrorsUncorrected || 0) + (d.writeErrorsUncorrected || 0);
    if (unc > 0) { st = worst(st, unc > 10 ? 'fail' : 'warn'); defects.push(D(`${name} : ${unc} erreur(s) non corrigée(s)`, unc > 10)); }
    if (d.temperature != null && d.temperature >= 70) { st = worst(st, 'warn'); defects.push(D(`${name} : température élevée ${d.temperature} °C`)); }
    if (d.reallocated > 0) { st = worst(st, d.reallocated > 50 ? 'fail' : 'warn'); defects.push(D(`${name} : ${d.reallocated} secteur(s) réalloué(s)`, d.reallocated > 50)); }
    if (d.pending > 0) { st = worst(st, 'warn'); defects.push(D(`${name} : ${d.pending} secteur(s) instable(s) en attente`)); }
    if (d.mediaErrors > 0) { st = worst(st, 'warn'); defects.push(D(`${name} : ${d.mediaErrors} erreur(s) d'intégrité des données`)); }
    const HL = { Healthy: 'état SMART bon', Warning: 'avertissement SMART', Unhealthy: 'état SMART défaillant', Inconnu: 'état non lu' };
    parts.push(`${d.mediaType && d.mediaType !== 'Unspecified' ? d.mediaType : 'Disque'} ${d.sizeGB} Go : ${life != null ? `santé ${life} %` : (HL[d.health] || d.health || '?')}${usageText(d)}`);
  }
  const pf = (s.predictFailure || []).filter(p => p.predict);
  if (pf.length) { st = 'fail'; defects.push(D('Prédiction de panne SMART active', true)); }
  const noRel = disks.every(d => !d.reliability);
  let summary = parts.join(' · ');
  if (noRel) summary += ' · compteurs SMART détaillés non exposés';
  return { status: st, summary, defects, measures: { disks: disks.map(d => ({ model: d.model, sizeGB: d.sizeGB, type: d.mediaType, bus: d.bus, health: d.health, lifePct: d.wear != null ? 100 - d.wear : null, temp: d.temperature, hours: d.powerOnHours, cycles: d.powerCycles, writtenTB: d.writtenTB, unsafe: d.unsafeShutdowns })) } };
}

export function evalBattery(b, form, set) {
  const th = (set && set.battery) || { fail: 50, warn: 70, cycles: 800 };
  if (!b || !b.present) {
    if (form === 'laptop') return { status: 'fail', summary: 'Aucune batterie détectée', defects: [D('Batterie absente ou non reconnue', true)] };
    return { status: 'na', summary: 'Pas de batterie (unité centrale)', defects: [] };
  }
  const bats = b.batteries || [];
  const design = bats.reduce((a, x) => a + (x.designMWh || 0), 0);
  const full = bats.reduce((a, x) => a + (x.fullMWh || 0), 0);
  const cycles = bats.reduce((a, x) => Math.max(a, x.cycles || 0), 0) || null;
  if (!design || !full) return { status: 'warn', summary: 'Batterie détectée mais capacités illisibles', defects: [D('Capacités batterie non lisibles (jauge / firmware)')], measures: { chargePercent: b.chargePercent } };
  const health = Math.round((full / design) * 1000) / 10;
  let st = 'ok'; const defects = [];
  if (health < th.fail) { st = 'fail'; defects.push(D(`Santé batterie ${health} % (seuil ${th.fail} %) — remplacement nécessaire`, true)); }
  else if (health < th.warn) { st = 'warn'; defects.push(D(`Santé batterie ${health} % — usure significative`)); }
  if (health > 110) { st = worst(st, 'warn'); defects.push(D(`Capacité incohérente (${health} %) — jauge à recalibrer`)); }
  if (cycles && cycles > th.cycles) { st = worst(st, 'warn'); defects.push(D(`${cycles} cycles de charge (> ${th.cycles})`)); }
  if (b.powerOnline && !b.charging && (b.chargePercent || 0) < 90 && !b.chargeRateMW) { st = worst(st, 'warn'); defects.push(D('Sur secteur mais ne charge pas (chargeur, connecteur ou seuil de charge constructeur)')); }
  if (b.critical) { st = worst(st, 'warn'); defects.push(D('Batterie signalée en niveau critique')); }
  if (b.condition && /service|replace|poor|remplac|entretien/i.test(b.condition)) { st = worst(st, 'warn'); defects.push(D(`macOS signale la batterie : « ${b.condition} »`)); }
  let autonomy = null, autoSrc = '';
  if (b.runtimeFullMin) { autonomy = b.runtimeFullMin; autoSrc = 'historique d\'utilisation Windows'; }
  else if (b.dischargeRateMW > 500) { autonomy = Math.round((full / b.dischargeRateMW) * 60); autoSrc = 'consommation mesurée'; }
  else { autonomy = Math.round((full / 8000) * 60); autoSrc = 'estimation pour 8 W (bureautique)'; }
  return {
    status: st, defects,
    summary: `Santé ${health} % · ${full.toLocaleString('fr-FR')} / ${design.toLocaleString('fr-FR')} mWh${cycles ? ` · ${cycles} cycles` : ''} · autonomie ≈ ${fmtMin(autonomy)}`,
    measures: { healthPct: health, designMWh: design, fullMWh: full, cycles, autonomyMin: autonomy, autonomySource: autoSrc, chargePercent: b.chargePercent, batteries: bats },
  };
}

export function maxTemp(t) {
  if (!t) return null;
  const pool = [...(t.zones || []).map(z => z.celsius), ...(t.sensors || []).filter(s => /cpu|core|package|tctl|tdie/i.test(s.name + ' ' + s.parent) && !GPU_RX.test(s.name) && !NOT_TEMP.test(s.name)).map(s => s.celsius)];
  return pool.length ? Math.round(Math.max(...pool) * 10) / 10 : null;
}

const GPU_RX = /gpu|nvidia|geforce|radeon|rtx|gtx/i;
/** seuils et écarts publiés comme « températures » (TjMax, critique, alerte) : ce ne sont pas des mesures */
const NOT_TEMP = /distance|tj ?max|critical|warning|limit|seuil/i;
/** Température GPU la plus haute (capteur Lenovo, NVIDIA, LibreHardwareMonitor…) */
export function gpuTemp(t) {
  const pool = ((t && t.sensors) || []).filter(s => GPU_RX.test(`${s.name} ${s.parent}`) && !/cpu|package|tctl|tdie/i.test(s.name) && !NOT_TEMP.test(s.name)).map(s => s.celsius);
  return pool.length ? Math.round(Math.max(...pool) * 10) / 10 : null;
}

export function evalThermal(t) {
  const m = maxTemp(t);
  const g = gpuTemp(t);
  if (m == null) {
    if (t && t.pressure) return { status: /nominal/i.test(t.pressure) ? 'ok' : 'warn', summary: t.speedLimit != null ? `macOS : vitesse processeur autorisée ${t.speedLimit} % (${/nominal/i.test(t.pressure) ? 'pas de bridage thermique' : 'bridage thermique'}) · températures : relancez avec le mot de passe administrateur du Mac` : `Pression thermique macOS : ${t.pressure} (températures non exposées sur Apple Silicon)`, defects: /nominal/i.test(t.pressure) ? [] : [D(`Pression thermique ${t.pressure} au repos`)], measures: { pressure: t.pressure } };
    return { status: 'na', summary: PLATFORM === 'mac' ? 'Températures non lues (lancer avec les droits administrateur)' : `Température processeur non exposée par ${PLATFORM === 'linux' ? 'Linux' : 'Windows'} sur ce modèle${g != null ? ` · GPU ${g} °C` : ''} (voir test de ventilation)`, defects: [], measures: { gpuC: g } };
  }
  let st = 'ok'; const defects = [];
  if (m > 85) { st = 'fail'; defects.push(D(`Température au repos très élevée : ${m} °C`)); }
  else if (m > 70) { st = 'warn'; defects.push(D(`Température au repos élevée : ${m} °C (nettoyage / pâte thermique ?)`)); }
  return { status: st, summary: `Température max au repos : ${m} °C${g != null ? ` · GPU ${g} °C` : ''}${t.fans && t.fans.length ? (Math.max(...t.fans.map(f => f.rpm || 0)) > 0 ? ` · ventilateur ${Math.max(...t.fans.map(f => f.rpm || 0))} tr/min` : ' · ventilateur à l\'arrêt (normal au repos)') : ''}${(t.source || []).length ? ` (source : ${t.source.join(', ')})` : ''}`, defects, measures: { maxC: m, gpuC: g, zones: t.zones, sensors: t.sensors, fans: t.fans } };
}

const fmtD = iso => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : iso; };

/** BIOS & verrouillages : mot de passe BIOS, antivol (Absolute / Computrace), Autopilot / MDM / domaine, BitLocker, Secure Boot, TPM.
 *  PC à reconditionner : un antivol actif ou un rattachement à une entreprise empêche la revente (bloquant).
 *  PC client : simple information. */
export function evalSecurity(s, kind) {
  if (!s) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  const info = kind === 'repair';
  const defects = []; const parts = []; let st = 'ok';
  const add = (level, text, critical = false) => {
    if (info) { parts.push(text); return; }
    defects.push(D(text, critical && level === 'fail')); st = worst(st, level); parts.push(text);
  };
  const at = s.antitheft || {};
  if (at.state === 'on') add('fail', s.platform === 'mac' ? 'Verrouillage d\'activation actif (Localiser / iCloud) : à faire désactiver par l\'ancien propriétaire' : `Antivol actif (Absolute / Computrace)${at.agent ? ' — agent présent dans Windows' : ''} : à faire désactiver par l'ancien propriétaire`, true);
  (s.extra || []).forEach(x => add('warn', x));
  if (s.autopilot?.assigned) add('fail', `PC enregistré dans Autopilot (${s.autopilot.tenant}) : à faire retirer par l'ancien propriétaire`, true);
  if (s.mdm?.enrolled) add('fail', `PC géré à distance (MDM / Intune) : ${(s.mdm.providers || []).join(', ')}`, true);
  if (s.join?.azure || s.join?.domain) add('warn', `Windows lié à une entreprise (${[s.join.azure ? `Entra ID ${s.join.tenant || ''}`.trim() : '', s.join.domain ? `domaine ${s.join.domainName || ''}`.trim() : ''].filter(Boolean).join(', ')}) : réinstaller ou redéployer l'image`);
  const bp = s.biosPassword || {};
  if (bp.state === 'set') add('warn', `${s.platform === 'mac' ? 'Mot de passe programme interne' : 'Mot de passe BIOS'} présent (${(bp.items || []).join(', ')}) : à retirer avant la vente`);
  const bl = s.bitlocker || {};
  if (s.encryption && s.encryption.on && s.platform) add('warn', `${s.encryption.name} actif : ${s.platform === 'mac' ? 'effacer le Mac (Effacer contenu et réglages) avant la vente' : 'réinstaller le système avant la vente'}`);
  if (!s.platform && (bl.protection === 1 || (bl.encryption != null && bl.encryption !== 0))) add('warn', `BitLocker actif sur le disque système${bl.percent != null ? ` (${bl.percent} % chiffré)` : ''} : redéployer l'image ou noter la clé de récupération`);
  if (s.secureBoot === 'off') add('warn', 'Secure Boot désactivé dans le BIOS');
  const nonWin = s.platform === 'mac' || s.platform === 'linux';
  if (s.secureBoot === 'legacy') add('warn', 'BIOS en mode Legacy (pas UEFI) : incompatible Windows 11');
  if (!s.tpm && !nonWin) add('warn', 'Puce TPM absente ou désactivée');
  else if (s.tpm && !String(s.tpm).startsWith('2') && s.platform !== 'mac') add('warn', `TPM ${s.tpm} (Windows 11 demande TPM 2.0)`);
  const ok = [];
  if (at.state === 'off') ok.push(s.platform === 'mac' ? 'verrouillage d\'activation désactivé' : 'antivol désactivé');
  else if (at.state === 'unknown' && !at.agent) ok.push(s.platform === 'linux' ? 'antivol BIOS non vérifiable sous Linux' : 'antivol non vérifiable (BIOS)');
  if (bp.state === 'none') ok.push(s.platform === 'mac' ? 'pas de mot de passe programme interne' : 'pas de mot de passe BIOS');
  else if (bp.state === 'unknown') ok.push(s.platform === 'linux' ? 'mot de passe BIOS non vérifiable sous Linux' : 'mot de passe BIOS non vérifiable');
  if (!s.autopilot?.assigned && !s.mdm?.enrolled && !s.join?.azure && !s.join?.domain) ok.push('aucun rattachement entreprise');
  if (s.secureBoot === 'on') ok.push(s.platform === 'mac' ? 'démarrage sécurisé Apple' : 'Secure Boot actif');
  if (s.tpm) ok.push(s.platform === 'mac' ? s.tpm : `TPM ${s.tpm}`);
  if (!s.isAdmin) ok.push('droits administrateur absents : contrôle incomplet');
  const summary = [...parts, ...(ok.length ? [ok.join(' · ')] : [])].join(' · ');
  return { status: info ? 'ok' : st, summary: summary.charAt(0).toUpperCase() + summary.slice(1), defects, measures: s };
}

/** Windows & mises à jour : support Microsoft, mises à jour en attente, âge du BIOS, compatibilité Windows 11 */
export function evalUpdates(u) {
  if (!u) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  if (u.platform === 'mac' || u.platform === 'linux') {
    const defects = []; const parts = []; let st = 'ok';
    if (u.supported === false) {
      st = 'warn';
      const tip = u.platform !== 'mac' ? ' : installer une version récente'
        : u.latestOs && u.upgradable ? ` : installer ${u.latestOs.label}` : u.latestOs ? ` et ce Mac ne peut pas aller au-delà (${u.latestOs.label})` : ' : installer une version récente si le Mac est compatible';
      defects.push(D(`${u.caption} ne reçoit plus de mises à jour de sécurité${tip}`));
    }
    parts.push(u.osLabel ? `${u.osLabel} (${u.osName})` : (u.caption || u.osName));
    if (u.latestOs) parts.push(u.upgradable ? `peut passer en ${u.latestOs.label} (dernière version compatible avec ce Mac)` : `${u.latestOs.label} : dernière version compatible avec ce Mac`);
    if (u.pending > 0) parts.push(`${u.pending} mise(s) à jour en attente`);
    else if (u.pending === 0) parts.push('aucune mise à jour en attente');
    else if (u.pendingError) parts.push(u.pendingError);
    if (u.biosVersion) parts.push(`${u.platform === 'mac' ? 'programme interne' : 'BIOS'} ${u.biosVersion}${u.biosDate ? ` du ${fmtD(u.biosDate)}` : ''}${u.biosAgeYears >= 4 ? ' (ancien : vérifier une mise à jour)' : ''}`);
    return { status: st, summary: parts.join(' · '), defects, measures: u };
  }
  const defects = []; const parts = []; let st = 'ok';
  const name = `${u.win11 ? 'Windows 11' : 'Windows 10'}${u.displayVersion ? ' ' + u.displayVersion : ''} (build ${u.build}${u.ubr ? '.' + u.ubr : ''})`;
  if (u.supported === false) {
    st = 'warn';
    defects.push(D(u.win11 ? `${name} n'est plus mis à jour depuis le ${fmtD(u.eol)} : installer la dernière version de Windows 11` : `Windows 10 n'est plus mis à jour depuis le ${fmtD(u.eol)}${u.win11Ready ? ' : PC compatible Windows 11, à mettre à niveau' : u.win11Ready === false ? ' : PC non compatible Windows 11' : ''}`));
    parts.push(`${name} — fin de support ${fmtD(u.eol)}`);
  } else parts.push(`${name}${u.eol ? ` — supporté jusqu'au ${fmtD(u.eol)}` : ''}`);
  if (u.pending > 0) parts.push(`${u.pending} mise(s) à jour en attente`);
  else if (u.pending === 0) parts.push('aucune mise à jour en attente');
  if (u.lastUpdate) parts.push(`dernière mise à jour ${fmtD(u.lastUpdate)}`);
  if (u.biosDate) parts.push(`BIOS ${u.biosVersion} du ${fmtD(u.biosDate)}${u.biosAgeYears >= 4 ? ' (ancien : vérifier une mise à jour)' : ''}`);
  parts.push(win11Text(u));
  return { status: st, summary: parts.filter(Boolean).join(' · '), defects, measures: u };
}

/** Compatibilité Windows 11 toujours affichée, avec ce qui la permet ou l'empêche */
export function win11Text(u) {
  const ch = u.win11Checks || [];
  if (!ch.length) return '';
  const find = re => ch.find(c => re.test(c.name)) || {};
  const tpm = find(/TPM/), cpu = find(/Processeur/);
  const cpuName = String(cpu.value || '').replace(/\((R|TM|tm)\)/g, '').replace(/\b(\d+(th|nd|rd|st)) Gen\b/i, '').replace(/\bCPU\b|@.*$|Processor|with Radeon.*$|\s+\d+-Core.*$/gi, '').replace(/\s+/g, ' ').trim();
  const cpuTxt = cpuName ? `processeur ${cpuName}` : 'processeur';
  const ko = ch.filter(c => c.ok === false).map(c => /TPM/.test(c.name) ? (c.value === 'absent' ? 'TPM absent ou désactivé' : `TPM ${c.value} (2.0 requis)`)
    : /Processeur/.test(c.name) ? `${cpuTxt} non pris en charge` : /UEFI/.test(c.name) ? 'démarrage BIOS Legacy (UEFI requis)' : /moire/.test(c.name) ? `mémoire ${c.value} (4 Go requis)` : c.name);
  const unknown = ch.filter(c => c.ok == null).map(c => /Processeur/.test(c.name) ? `${cpuTxt} à vérifier sur la liste Microsoft` : c.name);
  if (ko.length) return `${u.win11 ? 'Windows 11 installé sur un PC non compatible' : 'non compatible Windows 11'} : ${ko.join(', ')}`;
  const ok = `${cpuTxt} pris en charge, TPM ${tpm.value || '2.0'} OK`;
  if (unknown.length) return `compatibilité Windows 11 à confirmer (${unknown.join(', ')}) · TPM ${tpm.ok ? (tpm.value || '2.0') + ' OK' : '?'}`;
  return `compatible Windows 11 (${ok})`;
}

/** Type de puce graphique : intégrée au processeur ou dédiée (puce sur portable, carte sur PC fixe) */
export function gpuKind(g, form) {
  const n = String(g?.name || ''), v = String(g?.vendorId || '').toUpperCase();
  if (/basic display|affichage de base|microsoft basic/i.test(n)) return { kind: 'none', label: 'pilote graphique manquant' };
  if (/^apple\b/i.test(n)) return { kind: 'integrated', label: 'intégrée à la puce Apple' };
  const dedicated = /nvidia|geforce|quadro|rtx|gtx|radeon\s*(rx|pro|r\d)\b|\brx\s*\d|firepro|arc\(tm\)\s*a\d|arc a\d/i.test(n) || v === '10DE';
  if (dedicated) return { kind: 'dedicated', label: form === 'laptop' ? 'puce graphique dédiée' : 'carte graphique dédiée' };
  if (/intel|uhd|iris|hd graphics|radeon\(tm\)|radeon graphics|vega|radeon \d{3}m|arc graphics/i.test(n) || v === '8086' || v === '1002') return { kind: 'integrated', label: 'intégrée au processeur' };
  return { kind: 'unknown', label: '' };
}
export const fmtGHz = mhz => (mhz ? `${(mhz / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} GHz` : '—');
export const fmtCache = kb => (kb ? (kb >= 1024 ? `${(kb / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${kb} Ko`) : '');

/** Nom du PC sans répéter la marque (« HP ZBook… » et non « HP HP ZBook… ») */
export function pcName(manufacturer, model) {
  const m = String(manufacturer || '').trim(), mo = String(model || '').trim();
  if (m && mo.toLowerCase().startsWith(m.toLowerCase())) return mo;
  return `${m} ${mo}`.trim();
}

export function evalNetwork(n, form) {
  if (!n) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  const w = n.wifi || {}; const bt = n.bluetooth || {};
  let ws = 'ok', bs = 'ok'; const defects = []; const parts = [];
  if (!w.present) {
    if (form === 'laptop') { ws = 'fail'; defects.push(D('Aucune carte Wi-Fi détectée', true)); parts.push('Wi-Fi absent'); }
    else { ws = 'na'; parts.push('Pas de Wi-Fi'); }
  } else if (!w.enabled) { ws = 'warn'; defects.push(D('Carte Wi-Fi désactivée')); parts.push('Wi-Fi désactivé'); }
  else if (w.connected) parts.push(`Wi-Fi connecté (${w.ssid}${w.signal != null ? `, ${w.signal} %` : ''})`);
  else if (w.networksVisible > 0) parts.push(`Wi-Fi OK — ${w.networksVisible} réseau(x) visible(s)`);
  else if (w.lanSwitch) { ws = 'warn'; defects.push(D('Wi-Fi non vérifié : coupé par le BIOS tant que le câble réseau est branché — débranchez le câble puis ↻ relancez ce test')); parts.push('Wi-Fi coupé par le BIOS (câble réseau branché)'); }
  else if (w.radioOff) { ws = 'warn'; defects.push(D('Radio Wi-Fi coupée (mode avion / touche Wi-Fi)')); parts.push('Wi-Fi coupé'); }
  else if (w.locationBlocked) { ws = 'warn'; defects.push(D('Wi-Fi non vérifié : Windows bloque la liste des réseaux (Localisation désactivée) — activez Paramètres › Confidentialité › Localisation puis ↻ relancez ce test')); parts.push('Wi-Fi : liste des réseaux bloquée par Windows'); }
  else { ws = 'warn'; defects.push(D('Wi-Fi : aucun réseau détecté (antenne ?)')); parts.push('Wi-Fi : aucun réseau'); }
  const btErr = (bt.devices || []).filter(d => d.error && d.error !== 22);
  if (!bt.present) {
    if (form === 'laptop') { bs = 'warn'; defects.push(D('Bluetooth non détecté')); parts.push('Bluetooth absent'); }
    else { bs = 'na'; parts.push('Pas de Bluetooth'); }
  } else if (btErr.length) { bs = 'warn'; defects.push(D('Bluetooth en erreur (pilote)')); parts.push('Bluetooth en erreur'); }
  else parts.push('Bluetooth OK');
  const eth = (n.ethernet || [])[0];
  if (eth) parts.push(`Ethernet ${eth.media === 'Connected' ? `connecté ${eth.speed}` : 'présent'}`);
  parts.push(n.internet ? 'Internet OK' : 'pas d\'accès Internet');
  let status = worst(ws === 'na' ? 'ok' : ws, bs === 'na' ? 'ok' : bs);
  if (ws === 'na' && bs === 'na' && !eth) status = 'na';
  return { status, summary: parts.join(' · '), defects, measures: { wifi: w, bluetooth: { present: bt.present, devices: (bt.devices || []).length }, ethernet: n.ethernet, internet: n.internet } };
}

export function evalActivation(a) {
  if (!a) return { status: 'untested', summary: 'Données indisponibles', defects: [] };
  if (a.mac) {
    const defects = [];
    if (a.activationLock === true) defects.push(D('Verrouillage d\'activation actif (Localiser / compte iCloud) : Mac non revendable en l\'état', true));
    if (a.mdm === true || a.dep === true) defects.push(D(`Mac inscrit dans une gestion d'entreprise (${a.dep ? 'DEP / Apple Business Manager' : 'MDM'}) : à faire libérer par le propriétaire`, true));
    if (defects.length) return { status: 'fail', summary: defects.map(x => x.text).join(' · '), defects, measures: a };
    if (a.activationLock == null || a.mdm == null) return { status: 'warn', summary: `Statut ${a.activationLock == null ? 'du verrouillage d\'activation' : 'MDM'} non lu — vérifier dans Réglages › Général › Gestion des appareils et Localiser`, defects: [D('Verrouillage d\'activation / MDM non vérifié')], measures: a };
    return { status: 'ok', summary: 'Verrouillage d\'activation désactivé · aucune gestion MDM', defects: [], measures: a };
  }
  if (a.na) return { status: 'na', summary: `Système Linux : licence Windows non contrôlée${a.oemKey ? ` · clé Windows OEM présente dans le BIOS (…${a.oemKeyEnd})` : ''}`, defects: [], measures: a };
  if (a.licensed) return { status: 'ok', summary: `Windows activé${a.channel ? ` (${a.channel})` : ''}${a.oemKey ? ' · clé OEM en BIOS' : ''}`, defects: [], measures: a };
  return { status: 'warn', summary: `Windows non activé${a.oemKey ? ` · clé OEM présente dans le BIOS (…${a.oemKeyEnd})` : ''}`, defects: [D('Windows non activé')], measures: a };
}

export function evalPerf(p, sys) {
  if (!p) return { status: 'untested', summary: 'Non réalisé', defects: [] };
  const defects = []; let st = 'ok'; const parts = [];
  if (p.cpuSingle) parts.push(`${p.cpuEngine ? 'Score CPU' : 'CPU'} ${p.cpuSingle} pts (1 cœur) / ${p.cpuMulti} pts (${p.threads} threads)`);
  if (p.memMBs) parts.push(`RAM ${Math.round(p.memMBs).toLocaleString('fr-FR')} Mo/s`);
  if (p.diskRead != null) parts.push(`Disque ${Math.round(p.diskRead)} Mo/s lecture${p.diskWrite != null ? ` / ${Math.round(p.diskWrite)} Mo/s écriture` : ' (écriture non mesurée)'}`);
  const sysDisk = ((sys && sys.disks) || []).filter(isInternal)[0];
  if (sysDisk && /HDD/i.test(sysDisk.mediaType)) { st = 'warn'; defects.push(D('Disque mécanique (HDD) — passage en SSD recommandé')); }
  else if (p.diskRead != null && p.diskRead < 150) { st = 'warn'; defects.push(D(`Débit disque faible (${Math.round(p.diskRead)} Mo/s)`)); }
  if (p.diskRead == null && p.diskError) parts.push('benchmark disque indisponible');
  const ram = sys && sys.ram && sys.ram.totalGB;
  if (ram && ram < 8) { st = worst(st, 'warn'); defects.push(D(`Mémoire vive limitée (${ram} Go) — 8 Go recommandés`)); }
  return { status: st, summary: parts.join(' · ') || 'Mesures indisponibles', defects, measures: p };
}

// ------------------------------------------------------------------ esthétique

export const COSMETIC_ITEMS = {
  laptop: [
    ['capot', 'Coque — capot écran'], ['dessous', 'Coque — dessous'], ['dalle', 'Écran (dalle)'], ['contour', 'Contour d\'écran'],
    ['charnieres', 'Charnières'], ['clavier', 'Clavier'], ['touchpad', 'Touchpad'], ['repose', 'Repose-poignets'],
    ['connectiques', 'Connectiques'], ['rayures', 'Rayures'], ['chocs', 'Traces de chocs / bosses'], ['patins', 'Patins / pieds'], ['general', 'État général / propreté'],
  ],
  desktop: [
    ['boitier', 'Boîtier'], ['facade', 'Façade'], ['connectiques', 'Connectiques'], ['rayures', 'Rayures'],
    ['chocs', 'Traces de chocs / bosses'], ['pieds', 'Pieds / support'], ['general', 'État général / propreté'],
  ],
  aio: [
    ['dalle', 'Écran (dalle)'], ['contour', 'Contour d\'écran'], ['dos', 'Coque arrière'], ['pied', 'Pied / charnière'],
    ['connectiques', 'Connectiques'], ['rayures', 'Rayures'], ['chocs', 'Traces de chocs / bosses'], ['general', 'État général / propreté'],
  ],
};
export const COSMETIC_STATES = {
  ok: { label: 'Bon', cls: 'ok' },
  light: { label: 'Usé', cls: 'warn' },
  worn: { label: 'Abîmé', cls: 'fail' },
};
// anciens diagnostics (versions précédentes) : usure marquée / cassé → Usé, N/A ignoré
export const cosState = st => (st === 'marked' || st === 'broken') ? 'worn' : st === 'na' ? null : st;
export function cosmeticSummary(items) {
  const n = { ok: 0, light: 0, worn: 0 };
  for (const v of Object.values(items || {})) { const k = cosState(v.state); if (k) n[k]++; }
  const total = n.ok + n.light + n.worn;
  return total ? { ...n, total, text: `${n.ok} bon · ${n.light} usé · ${n.worn} abîmé` } : null;
}

// ------------------------------------------------------------------ notation

export function computeScore(diag, settings) {
  const form = diag.formFactor || 'desktop';
  const set = settings || defaultSettings();
  let wSum = 0, wGot = 0, wApplicable = 0, done = 0, total = 0;
  const blockers = [], missing = [], defects = [], rows = [];
  for (const t of TESTS) {
    if (!applicable(t, form)) continue;
    const cfg = set.tests[t.id] || t;
    const r = (diag.tests || {})[t.id] || { status: 'untested' };
    const st = r.status || 'untested';
    rows.push({ test: t, result: r, status: st, cfg });
    if (st === 'na') continue;
    total++; wApplicable += cfg.weight;
    if (st === 'untested' || st === 'running') { if (cfg.required) missing.push(t.label); continue; }
    done++;
    wSum += cfg.weight;
    wGot += cfg.weight * (st === 'ok' ? 1 : st === 'warn' ? 0.5 : 0);
    if (st === 'fail' && (cfg.critical || (r.defects || []).some(d => d.critical === true))) blockers.push(`${t.label} : panne bloquante`);
    const ds = (r.defects && r.defects.length) ? r.defects : (st === 'fail' || st === 'warn') ? [{ text: r.summary || `${t.label} : ${STATUS[st].label.toLowerCase()}` }] : [];
    if (st === 'fail' || st === 'warn') for (const d of ds) defects.push({ test: t.label, status: st, text: d.text, critical: d.critical != null ? (d.critical && st === 'fail') : (st === 'fail' && cfg.critical && !/non test/i.test(d.text)) });
  }
  const score = wSum ? Math.round((wGot / wSum) * 100) : 0;
  const coverage = total ? Math.round((done / total) * 100) : 0;
  let decision;
  if (blockers.length) decision = 'repair';
  else if (missing.length) decision = 'incomplete';
  // un seul test « À surveiller » suffit pour passer en « Validé avec réserves »
  else if (score >= set.thresholds.validate && !defects.some(d => d.status === 'fail' || d.status === 'warn')) decision = 'ok';
  else if (score >= set.thresholds.reserve) decision = 'reserve';
  else decision = 'repair';
  return { score, coverage, done, total, decision, blockers, missing, defects, rows, cosmetic: cosmeticSummary((diag.cosmetic || {}).items) };
}

// ------------------------------------------------------------------ formats

export function fmtMin(m) {
  if (m == null) return '—';
  const h = Math.floor(m / 60), mn = Math.round(m % 60);
  return h ? `${h} h ${String(mn).padStart(2, '0')}` : `${mn} min`;
}
export const fmtDate = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); };
export { r0 };
