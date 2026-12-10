// Test de ventilation : charge CPU 100 % sur tous les cœurs + relevé des températures / fréquences en direct
import { api, pollJob, toast, checklist, checklistResult, cpuWork, lineChart, fmtNum } from '../ui.js';
import { maxTemp, gpuTemp, PLATFORM } from '../tests.js';

const ITEMS = [
  { key: 'spin', label: 'Ventilateur(s) audible(s) et accélère(nt) sous charge', defect: 'Ventilateur ne s\'accélère pas / à l\'arrêt', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'noise', label: 'Aucun bruit anormal (frottement, claquement, sifflement)', defect: 'Bruit anormal de ventilation' },
  { key: 'airflow', label: 'Flux d\'air chaud en sortie, grilles propres', defect: 'Flux d\'air insuffisant / grilles obstruées' },
  { key: 'stable', label: 'Aucun arrêt, gel ou redémarrage pendant le test', defect: 'Instabilité sous charge' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    d.samples = d.samples || [];
    const threads = navigator.hardwareConcurrency || 4;
    el.innerHTML = `
      <div class="card">
        <div class="row wrap gap">
          <label>Durée <select id="cl-dur">${[30, 60, 120, 300].map(s => `<option value="${s}" ${s === (ctx.settings.stressSeconds || 60) ? 'selected' : ''}>${s < 60 ? s + ' s' : s / 60 + ' min'}</option>`).join('')}</select></label>
          <button class="btn primary" id="cl-go">🔥 Démarrer le test de charge (${threads} threads)</button>
          <span class="muted" id="cl-state"></span>
        </div>
        <div class="live" id="cl-live">
          <div class="live-t"><span>Température actuelle</span><b id="lv-temp">—</b></div>
          <div><span>Max atteint</span><b id="lv-max">—</b></div>
          <div><span>Charge CPU</span><b id="lv-load">—</b></div>
          <div><span>Fréquence</span><b id="lv-mhz">—</b></div>
          <div id="lv-gpu-box" hidden><span>GPU</span><b id="lv-gpu">—</b></div>
          <div id="lv-fan-box" hidden><span>Ventilateur</span><b id="lv-fan">—</b></div>
        </div>
        <div class="muted small" id="lv-src"></div>
        <div class="alert info" id="cl-help" hidden>
          <b>${PLATFORM === 'windows' ? 'Windows' : PLATFORM === 'mac' ? 'macOS' : 'Linux'} ne transmet pas la température du processeur sur ce modèle.</b>
          ${PLATFORM === 'windows' ? 'Les logiciels comme OCCT la lisent avec leur propre pilote : l\'application utilise pour cela le <b>module capteurs</b> (LibreHardwareMonitor, gratuit).' : ''}
          <div id="cl-lhm" class="row wrap gap" style="margin-top:8px"></div>
        </div>
        <div class="progress"><div id="cl-bar"></div></div>
        <div id="cl-chart"></div>
        <div class="kv" id="cl-kv"></div>
        <p class="muted small">Températures lues via Windows, le BIOS du constructeur (Lenovo, HP, Dell), le pilote NVIDIA et, si besoin, le module capteurs (LibreHardwareMonitor), démarré automatiquement quand Windows ne donne pas la température du processeur.</p>
      </div>
      <div class="card"><h4>Validation (écouter et sentir le flux d'air pendant le test)</h4><div id="cl-ck"></div></div>`;

    const render = () => {
      // graphique affiché dès le départ (grille vide), un point seul est doublé pour être visible
      const S = d.samples.length === 1 ? [d.samples[0], d.samples[0]] : d.samples;
      el.querySelector('#cl-chart').innerHTML = (S.length || run) ? lineChart([
        { name: 'Température max (°C)', color: '#E5484D', data: S.map(s => s.temp) },
        { name: 'Charge CPU (%)', color: '#00B0F0', data: S.map(s => s.load) },
        ...(S.some(s => s.gpu != null) ? [{ name: 'Température GPU (°C)', color: '#F59E0B', data: S.map(s => s.gpu) }] : []),
      ], { max: 110 }) : '';
      const r = d.result || {};
      if (run) { el.querySelector('#cl-kv').innerHTML = ''; return; }
      el.querySelector('#cl-kv').innerHTML = S.length ? `
        <div><span>Temp. départ</span><b>${fmtNum(r.startC ?? S[0].temp)} °C</b></div>
        <div><span>Temp. max CPU</span><b class="${(r.maxC || 0) > 90 ? 'txt-fail' : (r.maxC || 0) > 85 ? 'txt-warn' : ''}">${r.maxC != null ? fmtNum(r.maxC) + ' °C' : 'non exposée'}</b></div>
        ${r.avgC != null ? `<div><span>Temp. moyenne CPU</span><b>${fmtNum(r.avgC, 1)} °C</b></div>` : ''}
        ${r.gpuMaxC != null ? `<div><span>Temp. max GPU</span><b class="${r.gpuMaxC >= 95 ? 'txt-fail' : r.gpuMaxC >= 87 ? 'txt-warn' : ''}">${fmtNum(r.gpuMaxC)} °C</b></div>` : ''}
        <div><span>Charge moyenne</span><b>${fmtNum(r.avgLoad)} %</b></div>
        <div><span>Fréq. max / min</span><b>${fmtNum(r.mhzMax)} / ${fmtNum(r.mhzMin)} MHz</b></div>
        <div><span>Ventilateur</span><b>${r.fanMax ? `${fmtNum(r.fanMin)} → ${fmtNum(r.fanMax)} tr/min` : 'non mesuré'}</b></div>
        <div><span>Score CPU</span><b>${fmtNum(r.work)} pts</b></div>` : '';
    };
    const summarize = () => {
      const S = d.samples; if (!S.length) return;
      const temps = S.map(s => s.temp).filter(v => v != null), loads = S.map(s => s.load).filter(v => v != null);
      const perfs = S.slice(3).map(s => s.perf).filter(v => v != null), mhz = S.map(s => s.mhz).filter(v => v != null);
      const fans = S.map(s => s.fan).filter(v => v != null);
      const early = S.slice(1, 4).map(s => s.perf).filter(v => v != null);
      const earlyAvg = early.length ? early.reduce((a, b) => a + b, 0) / early.length : null;
      const lateAvg = perfs.length ? perfs.slice(-5).reduce((a, b) => a + b, 0) / Math.min(5, perfs.length) : null;
      d.result = {
        ...(d.result || {}),
        startC: temps[0] ?? null, maxC: temps.length ? Math.max(...temps) : null,
        avgC: temps.length ? Math.round(temps.reduce((a, b) => a + b, 0) / temps.length * 10) / 10 : null,
        gpuAvgC: S.some(s => s.gpu != null) ? Math.round(S.map(s => s.gpu).filter(v => v != null).reduce((a, b, _, arr) => a + b / arr.length, 0) * 10) / 10 : null,
        avgLoad: loads.length ? Math.round(loads.reduce((a, b) => a + b, 0) / loads.length) : null,
        mhzMax: mhz.length ? Math.max(...mhz) : null, mhzMin: mhz.length ? Math.min(...mhz.slice(2)) : null,
        fanMin: fans.length ? Math.min(...fans) : null, fanMax: fans.length ? Math.max(...fans) : null,
        gpuMaxC: S.some(s => s.gpu != null) ? Math.max(...S.map(s => s.gpu).filter(v => v != null)) : null,
        throttle: earlyAvg && lateAvg ? Math.round((1 - lateAvg / earlyAvg) * 100) : null,
        speedLimitMin: S.some(s => s.lim != null) ? Math.min(...S.map(s => s.lim).filter(v => v != null)) : null,
        duration: d.duration,
      };
    };
    const evaluate = () => {
      const r = d.result || {};
      const ck = checklistResult(ITEMS, d.checks);
      const defects = [...ck.defects];
      let st = ck.status;
      if (r.maxC != null) {
        if (r.maxC >= 98) { st = 'fail'; defects.push({ text: `Surchauffe sous charge : ${r.maxC} °C` }); }
        else if (r.maxC >= 88) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: `Température élevée sous charge : ${r.maxC} °C (nettoyage / pâte thermique)` }); }
      }
      if (r.gpuMaxC != null && r.gpuMaxC >= 95) { st = 'fail'; defects.push({ text: `GPU en surchauffe : ${r.gpuMaxC} °C` }); }
      else if (r.gpuMaxC != null && r.gpuMaxC >= 87) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: `GPU très chaud : ${r.gpuMaxC} °C` }); }
      if (r.throttle != null && r.throttle >= 30) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: `Bridage thermique probable : performances −${r.throttle} % en fin de test` }); }
      if (r.fanMax != null && r.fanMin != null && r.fanMax - r.fanMin < 200 && r.maxC > 70) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: 'Le ventilateur n\'accélère pas sous charge' }); }
      if (r.speedLimitMin != null && r.speedLimitMin < 100) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: `macOS a bridé le processeur à ${r.speedLimitMin} % de sa vitesse pendant la charge (chauffe : nettoyage / pâte thermique)` }); }
      if (!st && r.maxC == null && r.gpuMaxC == null && r.speedLimitMin == null) return;
      if (!st) st = 'ok';
      ctx.suggest(st, `Charge ${r.duration || '?'} s · ${r.maxC != null ? `CPU max ${r.maxC} °C${r.avgC != null ? ` (moy. ${r.avgC} °C)` : ''}` : r.speedLimitMin != null ? `température non lue · vitesse CPU autorisée ${r.speedLimitMin} %` : 'température CPU non exposée'}${r.gpuMaxC != null ? ` · GPU max ${r.gpuMaxC} °C` : ''}${r.throttle != null ? ` · perf. fin de test ${r.throttle > 0 ? '−' + r.throttle : '+' + -r.throttle} %` : ''}${ck.complete ? '' : ' · validation à l\'écoute incomplète'}`, defects);
    };

    // ---- un seul test à la fois, arrêt garanti à la fin de la durée choisie
    let run = null, runSeq = 0, inFlight = false, liveMax = null, livePoll = 0;
    const btn = el.querySelector('#cl-go'), sel = el.querySelector('#cl-dur');
    const setBtn = () => {
      if (run) { btn.textContent = '■ Arrêter le test'; btn.classList.add('danger'); }
      else { btn.textContent = d.samples.length ? '🔥 Relancer le test depuis zéro' : `🔥 Démarrer le test de charge (${threads} threads)`; btn.classList.remove('danger'); }
      sel.disabled = !!run;
    };
    const showLive = (temp, t) => {
      const q = id => el.querySelector(id);
      const cls = temp == null ? '' : temp >= 90 ? 'txt-fail' : temp >= 80 ? 'txt-warn' : 'txt-ok';
      if (temp != null) liveMax = liveMax == null ? temp : Math.max(liveMax, temp);
      q('#lv-temp').innerHTML = temp != null ? `<span class="${cls}">${fmtNum(temp, 1)} °C</span>` : '<span style="font-size:16px;opacity:.8">capteur CPU non exposé</span>';
      q('#lv-max').textContent = liveMax != null ? `${fmtNum(liveMax, 1)} °C` : '—';
      q('#lv-load').textContent = t.cpuLoad != null ? `${fmtNum(t.cpuLoad)} %` : '—';
      q('#lv-mhz').textContent = t.cpuMHz ? `${fmtNum(t.cpuMHz)} MHz` : '—';
      const fan = (t.fans || []).length ? Math.max(...t.fans.map(f => f.rpm)) : null;
      q('#lv-fan-box').hidden = fan == null; if (fan != null) q('#lv-fan').textContent = fan > 0 ? `${fmtNum(fan)} tr/min` : 'à l\'arrêt';
      const g = gpuTemp(t);
      q('#lv-gpu-box').hidden = g == null; if (g != null) q('#lv-gpu').textContent = `${fmtNum(g, 1)} °C`;
      q('#lv-src').textContent = (t.source || []).length ? `Capteurs lus : ${t.source.join(', ')}` : '';
      q('#cl-help').hidden = temp != null;
      if (temp == null) { if (PLATFORM === 'windows') showLhm(t.lhm); else { const b = el.querySelector('#cl-lhm'); if (b) b.innerHTML = `<span class="muted">${PLATFORM === 'mac' ? 'Sur Mac, relancez l\'application avec les droits administrateur (températures via powermetrics). Sur Apple Silicon, seule la « pression thermique » est disponible.' : 'Sous Linux, installez le paquet <b>lm-sensors</b> (sudo apt install lm-sensors, puis sudo sensors-detect) et relancez l\'application.'}</span>`; } }
    };
    // module capteurs (LibreHardwareMonitor) : installation unique puis démarrage automatique
    let lhmBusy = false, lhmKey = '';
    const showLhm = (st) => {
      const box = el.querySelector('#cl-lhm');
      if (!box || lhmBusy || !st) return;
      const key = `${st.installed}|${st.running}|${st.isAdmin}`;
      if (key === lhmKey) return;
      lhmKey = key;
      if (!st.isAdmin) { box.innerHTML = '<span class="muted">Relancez l\'application en acceptant les droits administrateur : le module capteurs en a besoin.</span>'; return; }
      if (st.running) {
        box.innerHTML = '<span><i class="spin"></i> Module capteurs démarré, lecture en cours… Si Windows ou LibreHardwareMonitor demande d\'installer le pilote <b>PawnIO</b>, acceptez (une seule fois par PC). Rien après 1 minute ? Le modèle ne transmet pas la température, même aux logiciels spécialisés, ou le pilote a été refusé.</span>';
        return;
      }
      if (st.installed) {
        box.innerHTML = '<button class="btn primary" id="cl-lhm-go">▶ Démarrer le module capteurs</button><span class="muted small">Il se ferme tout seul avec l\'application.</span>';
        box.querySelector('#cl-lhm-go').onclick = async () => {
          lhmBusy = true; box.innerHTML = '<span><i class="spin"></i> Démarrage…</span>';
          try { const r = await api.post('/api/lhm?action=start'); if (!r.ok) toast(r.error || 'Démarrage impossible', 'error', 6000); }
          catch (e) { toast(e.message, 'error'); }
          lhmBusy = false; lhmKey = '';
        };
        return;
      }
      box.innerHTML = '<button class="btn primary" id="cl-lhm-dl">⬇ Installer le module capteurs</button><span class="muted small">Téléchargement unique (quelques Mo, connexion internet requise), rangé dans le dossier « outils » à côté de l\'application : il servira ensuite sur tous les PC.</span>';
      box.querySelector('#cl-lhm-dl').onclick = async () => {
        lhmBusy = true; box.innerHTML = '<span><i class="spin"></i> Téléchargement de LibreHardwareMonitor…</span>';
        try {
          const { job } = await api.post('/api/lhm?action=install');
          const r = await pollJob(job, { every: 1500, timeoutS: 200 });
          if (r.ok) toast('Module capteurs installé et démarré.', 'success');
          else toast(`Module capteurs : ${r.error || 'échec'}. Vous pouvez aussi décompresser LibreHardwareMonitor dans le dossier « outils\\LibreHardwareMonitor ».`, 'error', 9000);
        } catch (e) { toast(e.message, 'error'); }
        lhmBusy = false; lhmKey = '';
      };
    };
    // jamais deux lectures en même temps : le moteur n'est pas saturé
    const readThermal = async () => {
      if (inFlight) return null;
      inFlight = true;
      try { return await api.get('/api/thermal'); } catch { return null; } finally { inFlight = false; }
    };
    const idle = async () => { if (run) return; const t = await readThermal(); if (t && !run) showLive(maxTemp(t), t); };
    const showProgress = (sec, dur) => {
      el.querySelector('#cl-bar').style.width = `${Math.min(100, (sec / dur) * 100)}%`;
      el.querySelector('#cl-state').textContent = `${Math.round(Math.min(sec, dur))} / ${dur} s`;
    };
    const tick = async my => {
      if (!run || run.id !== my) return;
      const sec = (performance.now() - run.t0) / 1000;
      showProgress(sec, run.dur);
      if (sec >= run.dur) return finish(my, 'Terminé');
      const t = await readThermal();
      if (!t || !run || run.id !== my) return;
      const fan = (t.fans || []).length ? Math.max(...t.fans.map(f => f.rpm)) : null;
      const temp = maxTemp(t);
      d.samples.push({ s: Math.round(sec), temp, gpu: gpuTemp(t), load: t.cpuLoad, perf: t.cpuPerf, mhz: t.cpuMHz, fan, lim: t.speedLimit ?? null });
      showLive(temp, t); render();
    };
    const start = () => {
      if (run) return;
      const dur = +sel.value;
      d.samples = []; d.duration = dur; d.result = {}; liveMax = null;
      const my = ++runSeq;
      run = { id: my, dur, t0: performance.now(), work: cpuWork(threads, dur * 1000), finishing: false };
      run.work.promise.then(n => { if (run && run.id === my) run.total = n; });
      run.timer = setInterval(() => tick(my), 1000);
      showProgress(0, dur); setBtn(); render(); tick(my);
    };
    const finish = async (my, label) => {
      if (!run || run.id !== my || run.finishing) return;
      const r = run; r.finishing = true;
      clearInterval(r.timer);
      if (label === 'Terminé') { await Promise.race([r.work.promise, new Promise(res => setTimeout(res, 1500))]); }
      r.work.stop();
      const sec = Math.min(r.dur, (performance.now() - r.t0) / 1000);
      run = null;
      showProgress(label === 'Terminé' ? r.dur : sec, r.dur);
      el.querySelector('#cl-state').textContent = label === 'Terminé' ? `Terminé (${r.dur} s)` : `Arrêté à ${Math.round(sec)} s`;
      d.duration = Math.round(sec);
      summarize();
      if (r.total) d.result.work = Math.round(r.total / Math.max(1, sec));
      render(); evaluate(); ctx.save(); setBtn();
    };
    btn.onclick = () => { if (run) finish(run.id, 'Arrêté'); else start(); };
    idle(); livePoll = setInterval(idle, 2000);
    setBtn();
    checklist(el.querySelector('#cl-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    render();
    return () => { clearInterval(livePoll); if (run) { clearInterval(run.timer); run.work.stop(); run = null; } };
  },
};
