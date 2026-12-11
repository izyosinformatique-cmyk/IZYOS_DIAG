// Test du chargeur : passage secteur → batterie → secteur détecté en direct, vitesse de charge mesurée
import { api, checklist, checklistResult, fmtNum } from '../ui.js';
import { liveStream } from '../ui.js';

const ITEMS = [
  { key: 'original', label: 'Chargeur d\'origine ou de puissance adaptée (W indiqués sur l\'étiquette)', defect: 'Chargeur inadapté / non d\'origine', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'plug', label: 'Connecteur ferme, pas de faux contact en bougeant la prise', defect: 'Faux contact sur le connecteur de charge' },
  { key: 'cable', label: 'Câble et bloc en bon état (pas de gaine abîmée, pas de chauffe anormale)', defect: 'Câble / bloc chargeur abîmé' },
];
const STEPS = [
  { key: 'ac', label: 'Chargeur branché : PC sur secteur' },
  { key: 'unplug', label: 'Chargeur débranché : passage sur batterie' },
  { key: 'replug', label: 'Chargeur rebranché : retour sur secteur' },
  { key: 'charge', label: 'La batterie charge (ou est déjà pleine)' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {}; d.steps = d.steps || {}; d.maxChargeW = d.maxChargeW || null;
    el.innerHTML = `
      <div class="card">
        <div class="live" id="ch-live">
          <div class="live-t"><span>Alimentation</span><b id="ch-src">—</b></div>
          <div><span>Charge batterie</span><b id="ch-pct">—</b></div>
          <div><span>Vitesse de charge</span><b id="ch-in">—</b></div>
          <div><span>Consommation sur batterie</span><b id="ch-out">—</b></div>
        </div>
        <ol class="ch-steps" id="ch-steps"></ol>
        <p class="muted small">Suivez les étapes dans l'ordre : elles se valident toutes seules dès que le changement est détecté. Si la batterie est presque pleine, la vitesse de charge peut rester faible : c'est normal.</p>
        <button class="btn ghost sm" id="ch-reset">↺ Recommencer les étapes</button>
      </div>
      <div class="card"><h4>Validation</h4><div id="ch-ck"></div></div>`;
    let prev = null, timer = 0, busy = false;
    const paintSteps = () => {
      const next = STEPS.find(s => !d.steps[s.key]);
      el.querySelector('#ch-steps').innerHTML = STEPS.map(s => `<li class="${d.steps[s.key] ? 'done' : s === next ? 'cur' : ''}">${d.steps[s.key] ? '✅' : s === next ? '➜' : '○'} ${s.label}</li>`).join('');
    };
    const evaluate = () => {
      const ck = checklistResult(ITEMS, d.checks);
      const defects = [...ck.defects]; let st = ck.status;
      const done = STEPS.filter(s => d.steps[s.key]).length;
      if (d.noBattery) { ctx.suggest('na', 'Pas de batterie détectée', []); return; }
      if (d.steps.ac && d.steps.unplug && d.steps.replug && !d.steps.charge && (d.lastPct ?? 100) < 95) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: 'Sur secteur mais la batterie ne charge pas (chargeur trop faible ou batterie / circuit de charge)' }); }
      if (!st && done < 3) return;
      if (!st) st = 'ok';
      ctx.suggest(st, `Étapes ${done}/4${d.maxChargeW ? ` · charge jusqu'à ${fmtNum(d.maxChargeW, 1)} W` : ''}${d.lastPct != null ? ` · batterie ${d.lastPct} %` : ''}${ck.complete ? '' : ' · contrôle visuel incomplet'}`, defects);
    };
    const poll = async () => {
      if (busy) return; busy = true;
      let p = null; try { p = await api.get('/api/power'); } catch { /* */ } finally { busy = false; }
      handle(p);
    };
    // branchement / débranchement vus en direct : le moteur surveille le chargeur 2 fois par seconde
    const handle = p => {
      if (!p || p.error || !el.isConnected) return;
      const q = s => el.querySelector(s);
      if (!p.present) { d.noBattery = true; q('#ch-src').textContent = 'pas de batterie'; evaluate(); return; }
      const on = p.powerOnline;
      q('#ch-src').innerHTML = on ? '<span class="txt-ok">🔌 Secteur</span>' : '<span class="txt-warn">🔋 Batterie</span>';
      q('#ch-pct').textContent = p.percent != null ? `${p.percent} %${p.charging ? ' ⚡' : ''}` : '—';
      q('#ch-in').textContent = on ? (p.chargeRateW > 0 ? `${p.chargeRateEstimated ? '≈ ' : ''}${fmtNum(p.chargeRateW, 1)} W${p.chargeRateEstimated ? ' (estimé)' : ''}` : (p.percent >= 95 && !p.charging ? 'batterie pleine' : p.charging ? 'mesure en cours…' : `ne charge pas (batterie à ${p.percent ?? '?'} %)`)) : '—';
      q('#ch-out').textContent = !on && p.dischargeRateW > 0 ? `${fmtNum(p.dischargeRateW, 1)} W` : '—';
      d.lastPct = p.percent;
      let changed = false;
      const set = k => { if (!d.steps[k]) { d.steps[k] = new Date().toISOString(); changed = true; } };
      if (on && !d.steps.ac) set('ac');
      if (d.steps.ac && !on) set('unplug');
      if (d.steps.unplug && on && prev === false) set('replug');
      if (d.steps.replug && on && (p.charging || p.chargeRateW > 0 || p.percent >= 95)) set('charge');
      if (on && p.chargeRateW > 0) { const w = Math.round(p.chargeRateW * 10) / 10; if (!d.maxChargeW || w > d.maxChargeW) { d.maxChargeW = w; changed = true; } }
      prev = on;
      if (changed) { paintSteps(); evaluate(); ctx.save(); }
    };
    el.querySelector('#ch-reset').onclick = () => { d.steps = {}; d.maxChargeW = null; prev = null; paintSteps(); evaluate(); ctx.save(); };
    checklist(el.querySelector('#ch-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    paintSteps();
    const stop = liveStream('/api/power/stream', { onData: handle, onFail: () => { poll(); timer = setInterval(poll, 1000); } });
    return () => { stop(); clearInterval(timer); };
  },
};
