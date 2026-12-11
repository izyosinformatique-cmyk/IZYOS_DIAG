// Test de stabilité processeur + mémoire : calculs vérifiés sur tous les cœurs et motifs en mémoire (moteur Python)
import { api, toast, sleep, fmtNum } from '../ui.js';
import { maxTemp } from '../tests.js';

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    let job = null, alive = true;
    el.innerHTML = `
      <div class="grid2">
        <div class="card">
          <p>Le processeur calcule en boucle des résultats connus d'avance sur <b>tous ses cœurs</b> pendant que la mémoire est remplie
          puis relue avec des motifs. <b>Un seul résultat faux</b> révèle une machine instable (processeur, barrette, alimentation ou surchauffe).</p>
          <div class="row gap wrap">
            <button class="btn primary" data-min="2">▶ 2 min</button>
            <button class="btn" data-min="5">▶ 5 min (conseillé)</button>
            <button class="btn" data-min="10">▶ 10 min</button>
            <button class="btn danger" id="st-stop" hidden>⏹ Arrêter</button>
          </div>
          <div class="progress" style="margin-top:12px"><div id="st-bar" style="width:0%"></div></div>
          <p class="muted small" id="st-stage">Branchez le chargeur pour un portable : le test pousse le processeur au maximum.</p>
        </div>
        <div class="card">
          <h4>Mesures en direct</h4>
          <div class="kv" id="st-kv"></div>
        </div>
      </div>`;
    const kv = el.querySelector('#st-kv');
    const paint = (r, temp) => {
      if (!r) { kv.innerHTML = '<div><span>État</span><b>En attente</b></div>'; return; }
      kv.innerHTML = `
        <div><span>Durée</span><b>${r.elapsed || 0} / ${r.seconds || '?'} s</b></div>
        <div><span>Cœurs chargés</span><b>${r.threads || '—'}</b></div>
        <div><span>Calculs vérifiés</span><b>${fmtNum(r.ops)}</b></div>
        <div><span>Erreurs de calcul</span><b class="${r.cpuErrors ? 'txt-fail' : 'txt-ok'}">${r.cpuErrors || 0}</b></div>
        <div><span>Mémoire testée</span><b>${r.ramMB ? `${fmtNum(r.ramMB / 1024, 1)} Go × ${r.ramPasses || 0} passes` : '—'}</b></div>
        <div><span>Erreurs mémoire</span><b class="${r.ramErrors ? 'txt-fail' : 'txt-ok'}">${r.ramErrors || 0}</b></div>
        ${temp ? `<div><span>Température processeur</span><b>${temp} °C${d.maxTemp ? ` (max ${d.maxTemp} °C)` : ''}</b></div>` : ''}`;
    };
    const evaluate = r => {
      const err = (r.cpuErrors || 0) + (r.ramErrors || 0);
      const min = Math.round((r.elapsed || 0) / 6) / 10;
      if (err) {
        ctx.suggest('fail', `Instable : ${r.cpuErrors || 0} erreur(s) de calcul, ${r.ramErrors || 0} erreur(s) mémoire en ${min} min`,
          [{ text: `Machine instable sous charge (${err} résultat(s) faux : processeur, mémoire, alimentation ou surchauffe)`, critical: true }]);
      } else if ((r.elapsed || 0) < 60) {
        ctx.suggest('warn', `Test trop court (${r.elapsed || 0} s) : aucune erreur`, [{ text: 'Test de stabilité interrompu avant 1 minute' }]);
      } else {
        ctx.suggest('ok', `Stable : ${fmtNum(r.ops)} calculs vérifiés et ${r.ramPasses || 0} passes mémoire (${fmtNum(r.ramMB / 1024, 1)} Go) sans erreur en ${String(min).replace('.', ',')} min${d.maxTemp ? `, max ${d.maxTemp} °C` : ''}`, []);
      }
    };
    const btns = on => {
      el.querySelectorAll('[data-min]').forEach(b => { b.disabled = on; });
      el.querySelector('#st-stop').hidden = !on;
    };
    const run = async min => {
      if (job) return;
      d.result = null; d.maxTemp = null; btns(true);
      try { job = (await api.post(`/api/stability?seconds=${min * 60}`)).job; } catch (e) { toast(`Démarrage impossible : ${e.message}`, 'error'); btns(false); return; }
      const my = job;
      for (;;) {
        await sleep(1000);
        if (!alive || job !== my) return;
        let st = null, temp = null;
        try { st = await api.get(`/api/job?id=${encodeURIComponent(my)}`); } catch { continue; }
        try { temp = maxTemp(await api.get('/api/thermal')); if (temp && temp > (d.maxTemp || 0)) d.maxTemp = Math.round(temp); } catch { /* */ }
        el.querySelector('#st-bar').style.width = `${st.progress || 0}%`;
        el.querySelector('#st-stage').textContent = st.done ? 'Terminé' : `En cours : ${st.stage || '…'}`;
        paint(st, temp ? Math.round(temp) : null);
        if (st.done) {
          job = null; btns(false);
          if (st.error) { toast(`Test interrompu : ${st.error}`, 'error'); return; }
          d.result = { seconds: st.seconds, elapsed: st.elapsed, threads: st.threads, ops: st.ops, cpuErrors: st.cpuErrors, ramErrors: st.ramErrors, ramMB: st.ramMB, ramPasses: st.ramPasses, stopped: st.stopped };
          evaluate(d.result); ctx.save();
          toast(st.cpuErrors || st.ramErrors ? 'Erreurs détectées : machine instable' : 'Test de stabilité terminé sans erreur', st.cpuErrors || st.ramErrors ? 'error' : 'success');
          return;
        }
      }
    };
    el.querySelectorAll('[data-min]').forEach(b => { b.onclick = () => run(+b.dataset.min); });
    el.querySelector('#st-stop').onclick = () => { if (job) api.post(`/api/job/cancel?id=${encodeURIComponent(job)}`).catch(() => {}); };
    paint(d.result || null);
    if (d.result) evaluate(d.result);
    return () => { alive = false; if (job) api.post(`/api/job/cancel?id=${encodeURIComponent(job)}`).catch(() => {}); job = null; };
  },
};
