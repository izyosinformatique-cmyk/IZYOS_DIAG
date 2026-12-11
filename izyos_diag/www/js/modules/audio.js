// Test haut-parleurs : volumes, gauche/droite, balayage (grésillements) + analyse automatique HP → micro
import { api, checklist, checklistResult, esc, sleep, toast } from '../ui.js';

const ITEMS = [
  { key: 'low', label: 'Volume faible : son audible et propre', defect: 'Son inaudible à faible volume' },
  { key: 'mid', label: 'Volume moyen : son clair', defect: 'Son dégradé à volume moyen' },
  { key: 'high', label: 'Volume fort : pas de saturation', defect: 'Saturation à fort volume' },
  { key: 'left', label: 'Canal GAUCHE fonctionne', defect: 'Haut-parleur gauche défectueux' },
  { key: 'right', label: 'Canal DROIT fonctionne', defect: 'Haut-parleur droit défectueux' },
  { key: 'crackle', label: 'Balayage : aucun grésillement / vibration', hint: 'Écouter attentivement les basses', defect: 'Grésillements / vibrations' },
  { key: 'jack', label: 'Prise casque (jack) : son correct', hint: 'Brancher un casque, relancer gauche/droite', defect: 'Prise jack défectueuse', opts: ['ok', 'warn', 'fail', 'na'] },
];

let ac = null;
const ctxA = () => { if (!ac || ac.state === 'closed') ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; };

function tone({ freq = 440, gain = 0.3, pan = 0, dur = 1.2, type = 'sine', sweepTo = null }) {
  const a = ctxA();
  const o = a.createOscillator(), g = a.createGain(), p = a.createStereoPanner();
  o.type = type; o.frequency.value = freq;
  const t = a.currentTime;
  if (sweepTo) o.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.04);
  g.gain.setValueAtTime(gain, t + dur - 0.06); g.gain.linearRampToValueAtTime(0, t + dur);
  p.pan.value = pan;
  o.connect(g).connect(p).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.02);
  return new Promise(r => (o.onended = r));
}
async function melody(gain, pan = 0) {
  for (const f of [523.25, 659.25, 783.99, 1046.5]) await tone({ freq: f, gain, pan, dur: 0.28, type: 'triangle' });
  await tone({ freq: 261.63, gain, pan, dur: 0.6, type: 'triangle' });
}
function say(text) {
  try { const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* */ }
}

/** Joue des sons et les analyse au micro : SNR et distorsion (indicatif) */
async function loopback(onStep) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const a = ctxA();
  const src = a.createMediaStreamSource(stream);
  const an = a.createAnalyser(); an.fftSize = 16384; an.smoothingTimeConstant = 0;
  src.connect(an);
  const buf = new Float32Array(an.frequencyBinCount);
  const binHz = a.sampleRate / an.fftSize;
  const level = f => { an.getFloatFrequencyData(buf); const b = Math.round(f / binHz); let m = -200; for (let i = b - 3; i <= b + 3; i++) if (buf[i] > m) m = buf[i]; return m; };
  const avg = async (fn, n = 6) => { let s = 0; for (let i = 0; i < n; i++) { await sleep(60); s += fn(); } return s / n; };
  const res = [];
  for (const f of [300, 1000, 3000]) {
    onStep && onStep(`Analyse ${f} Hz…`);
    const noise = await avg(() => level(f), 4);
    const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.value = 0.5;
    o.connect(g).connect(a.destination); o.start();
    await sleep(350);
    const fund = await avg(() => level(f));
    const h = [];
    for (const k of [2, 3, 4]) if (f * k < a.sampleRate / 2.2) h.push(await avg(() => level(f * k), 3));
    o.stop();
    await sleep(200);
    const amp = db => Math.pow(10, db / 20);
    const thd = Math.sqrt(h.reduce((s, x) => s + amp(x) ** 2, 0)) / amp(fund) * 100;
    res.push({ freq: f, snr: Math.round(fund - noise), thd: Math.round(thd * 10) / 10, level: Math.round(fund) });
  }
  // gauche puis droite : chaque haut-parleur seul, mesuré au micro
  const sides = {};
  for (const [side, pan] of [['left', -1], ['right', 1]]) {
    onStep && onStep(side === 'left' ? 'Haut-parleur gauche…' : 'Haut-parleur droit…');
    const noise = await avg(() => level(1000), 4);
    const o = a.createOscillator(), g = a.createGain(), p = a.createStereoPanner();
    o.frequency.value = 1000; g.gain.value = 0.5; p.pan.value = pan;
    o.connect(g).connect(p).connect(a.destination); o.start();
    await sleep(350);
    const lvl = await avg(() => level(1000));
    o.stop(); await sleep(200);
    sides[side] = { snr: Math.round(lvl - noise), level: Math.round(lvl) };
  }
  stream.getTracks().forEach(t => t.stop());
  return { res, sides };
}

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    el.innerHTML = `
      <div class="card">
        <p class="muted">Réglez le volume Windows sur environ <b>50 %</b> avant de commencer.
          <a href="#" id="au-sound">Ouvrir les paramètres son</a></p>
        <div class="grid3">
          <div><h4>Volume</h4><div class="btn-col">
            <button class="btn ghost" data-play="low">🔈 Faible</button>
            <button class="btn ghost" data-play="mid">🔉 Moyen</button>
            <button class="btn ghost" data-play="high">🔊 Fort</button></div></div>
          <div><h4>Stéréo</h4><div class="btn-col">
            <button class="btn ghost" data-play="left">◀ Gauche</button>
            <button class="btn ghost" data-play="right">Droite ▶</button>
            <button class="btn ghost" data-play="alt">◀▶ Alterné</button></div></div>
          <div><h4>Grésillements</h4><div class="btn-col">
            <button class="btn ghost" data-play="sweep">〰 Balayage 40 Hz → 14 kHz</button>
            <button class="btn ghost" data-play="bass">♪ Basses (fort)</button>
            <button class="btn ghost" data-play="voice">🗣 Voix de test</button></div></div>
        </div>
        <div class="now" id="au-now"></div>
      </div>
      <div class="card">
        <h4>Analyse automatique haut-parleurs → microphone <span class="tag">indicatif</span></h4>
        <p class="muted">Le PC joue 3 fréquences puis le haut-parleur gauche et le droit séparément, et les mesure avec son propre micro : détecte un haut-parleur muet ou faible, une distorsion anormale (grésillement) et vérifie le micro. Faire le test dans un endroit calme, volume à 50 %.</p>
        <button class="btn" id="au-loop">Lancer l'analyse</button>
        <div id="au-loop-res"></div>
      </div>
      <div class="card"><h4>Validation à l'écoute</h4><div id="au-ck"></div></div>`;

    const now = t => (el.querySelector('#au-now').textContent = t || '');
    const actions = {
      low: () => melody(0.04), mid: () => melody(0.22), high: () => melody(0.85),
      left: async () => { say('gauche'); await sleep(500); await tone({ pan: -1, freq: 660, gain: 0.4, dur: 1.5 }); },
      right: async () => { say('droite'); await sleep(500); await tone({ pan: 1, freq: 660, gain: 0.4, dur: 1.5 }); },
      alt: async () => { for (let i = 0; i < 3; i++) { await tone({ pan: -1, freq: 520, gain: 0.4, dur: 0.45 }); await tone({ pan: 1, freq: 780, gain: 0.4, dur: 0.45 }); } },
      sweep: () => tone({ freq: 40, sweepTo: 14000, gain: 0.6, dur: 9 }),
      bass: async () => { for (const f of [50, 70, 100, 150]) await tone({ freq: f, gain: 0.9, dur: 1 }); },
      voice: async () => { say('Test des haut-parleurs. Un, deux, trois. Izyos, l\'informatique durable.'); await sleep(3500); },
    };
    const names = { low: 'volume faible', mid: 'volume moyen', high: 'volume fort', left: 'canal gauche', right: 'canal droit', alt: 'gauche / droite alterné', sweep: 'balayage de fréquences', bass: 'basses', voice: 'voix' };
    let busy = false;
    el.querySelectorAll('[data-play]').forEach(b => (b.onclick = async () => {
      if (busy) return; busy = true;
      const k = b.dataset.play; now(`▶ Lecture : ${names[k]}…`);
      try { await actions[k](); } catch (e) { toast(e.message, 'error'); }
      now(''); busy = false;
      d.played = [...new Set([...(d.played || []), k])]; ctx.save();
    }));
    el.querySelector('#au-sound').onclick = e => { e.preventDefault(); api.post('/api/open?what=sound').catch(() => {}); };

    const showLoop = () => {
      if (!d.loopback) return;
      const lb = d.loopback;
      el.querySelector('#au-loop-res').innerHTML = `<table class="tbl small"><tr><th>Fréquence</th><th>Signal capté (SNR)</th><th>Distorsion (THD)</th></tr>
        ${lb.results.map(r => `<tr><td>${r.freq} Hz</td><td class="${r.snr < 10 ? 'txt-fail' : ''}">${r.snr} dB</td><td class="${r.thd > 15 ? 'txt-warn' : ''}">${r.thd} %</td></tr>`).join('')}
        ${lb.sides ? `<tr><td>Gauche seul</td><td class="${lb.sides.left.snr < 10 ? 'txt-fail' : ''}">${lb.sides.left.snr} dB</td><td>—</td></tr><tr><td>Droite seul</td><td class="${lb.sides.right.snr < 10 ? 'txt-fail' : ''}">${lb.sides.right.snr} dB</td><td>—</td></tr>` : ''}</table>
        <p class="${lb.verdict === 'ok' ? 'txt-ok' : 'txt-warn'}">${esc(lb.text)}</p>`;
    };
    el.querySelector('#au-loop').onclick = async e => {
      const btn = e.target; btn.disabled = true;
      try {
        const { res: results, sides } = await loopback(t => (btn.textContent = t));
        const heard = results.filter(r => r.snr >= 10).length;
        const dist = results.filter(r => r.snr >= 10 && r.thd > 15).length;
        let verdict = 'ok', text = 'Son capté correctement sur les 3 fréquences, distorsion normale.';
        if (heard === 0) { verdict = 'fail'; text = 'Aucun son capté : haut-parleurs ou micro muets (vérifier le volume).'; }
        else if (heard < 3) { verdict = 'warn'; text = `Son capté sur ${heard}/3 fréquences seulement.`; }
        if (dist) { verdict = verdict === 'ok' ? 'warn' : verdict; text += ' Distorsion élevée : grésillement possible, à confirmer à l\'écoute.'; }
        const L = sides.left, R = sides.right, NAME = { left: 'gauche', right: 'droit' };
        for (const [k, me, other] of [['left', L, R], ['right', R, L]]) {
          if (me.snr < 10 && other.snr >= 15) { verdict = 'fail'; text += ` Haut-parleur ${NAME[k]} muet.`; }
          else if (me.snr >= 10 && other.snr >= 10 && other.level - me.level > 12) { if (verdict === 'ok') verdict = 'warn'; text += ` Haut-parleur ${NAME[k]} nettement plus faible (${other.level - me.level} dB).`; }
          else if (me.snr >= 10 && !d.checks[k]) d.checks[k] = 'ok';            // pré-validé, modifiable à l'écoute
        }
        if (heard && verdict !== 'fail') text += ' Le micro capte correctement.';
        d.loopback = { results, sides, verdict, text, at: new Date().toISOString() };
        checklist(el.querySelector('#au-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
        showLoop(); evaluate(); ctx.save();
      } catch (err) { toast(`Analyse impossible : ${err.message}`, 'error'); }
      btn.disabled = false; btn.textContent = 'Relancer l\'analyse';
    };

    const evaluate = () => {
      const r = checklistResult(ITEMS, d.checks);
      let st = r.status; const defects = [...r.defects];
      if (!st && !d.loopback) return;
      if (d.loopback && d.loopback.verdict !== 'ok') defects.push({ text: `Analyse auto : ${d.loopback.text}` });
      if (!st) st = d.loopback.verdict === 'fail' ? 'warn' : d.loopback.verdict;
      const sum = `${Object.values(d.checks).filter(v => v === 'ok').length}/${ITEMS.length} contrôles OK${d.loopback ? ` · analyse auto : ${d.loopback.verdict === 'ok' ? 'OK' : 'anomalie'}` : ''}${r.complete ? '' : ' · validation incomplète'}`;
      ctx.suggest(st, sum, defects);
    };
    checklist(el.querySelector('#au-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    showLoop();
    return () => { try { speechSynthesis.cancel(); } catch { /* */ } };
  },
};
