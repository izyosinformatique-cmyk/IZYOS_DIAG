// Test de chauffe / ventilation (2.1) : le moteur charge le processeur et mesure 2 fois par seconde,
// en 3 phases : repos → charge → refroidissement. Les mesures arrivent en direct (flux), le graphique s'anime.
import { api, pollJob, toast, checklist, checklistResult, fmtNum, liveStream } from '../ui.js';
import { maxTemp, gpuTemp, PLATFORM } from '../tests.js';

const ITEMS = [
  { key: 'spin', label: 'Ventilateur(s) audible(s) et accélère(nt) sous charge', defect: 'Ventilateur ne s\'accélère pas / à l\'arrêt', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'noise', label: 'Aucun bruit anormal (frottement, claquement, sifflement)', defect: 'Bruit anormal de ventilation' },
  { key: 'airflow', label: 'Flux d\'air chaud en sortie, grilles propres', defect: 'Flux d\'air insuffisant / grilles obstruées' },
  { key: 'stable', label: 'Aucun arrêt, gel ou redémarrage pendant le test', defect: 'Instabilité sous charge' },
];

const PH = { repos: { label: 'Repos', fill: 'rgba(0,32,96,.05)' }, charge: { label: 'Charge 100 %', fill: 'rgba(229,72,77,.08)' }, refroidissement: { label: 'Refroidissement', fill: 'rgba(0,176,240,.08)' } };
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
const vals = (S, k) => S.map(s => s[k]).filter(v => v != null);
// moyenne glissante sur 3 points : courbe lisible sans masquer les pics
const smooth = (S, k) => S.map((s, i) => { const w = S.slice(Math.max(0, i - 1), i + 2).map(x => x[k]).filter(v => v != null); return s[k] == null ? null : avg(w); });

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    d.samples = d.samples || [];
    let threads = navigator.hardwareConcurrency || 4;
    el.innerHTML = `
      <div class="card">
        <div class="row wrap gap">
          <label>Durée de charge <select id="cl-dur">${[30, 60, 120, 300].map(s => `<option value="${s}" ${s === (ctx.settings.stressSeconds || 60) ? 'selected' : ''}>${s < 60 ? s + ' s' : s / 60 + ' min'}</option>`).join('')}</select></label>
          <button class="btn primary" id="cl-go">🔥 Démarrer le test</button>
          <span class="muted" id="cl-state"></span>
        </div>
        <p class="muted small" style="margin:6px 0 0">Déroulé : 15 s de repos (température de départ), charge processeur 100 % sur tous les cœurs, puis 30 s de refroidissement (vitesse à laquelle le ventilateur évacue la chaleur). Sur batterie, l'autonomie sous forte charge est aussi mesurée.</p>
        <div class="live" id="cl-live">
          <div class="live-t"><span>Température actuelle</span><b id="lv-temp">—</b></div>
          <div><span>Max atteint</span><b id="lv-max">—</b></div>
          <div><span>Charge CPU</span><b id="lv-load">—</b></div>
          <div><span>Fréquence</span><b id="lv-mhz">—</b></div>
          <div id="lv-gpu-box" hidden><span>GPU</span><b id="lv-gpu">—</b></div>
          <div id="lv-fan-box" hidden><span>Ventilateur</span><b id="lv-fan">—</b></div>
          <div id="lv-bat-box" hidden><span>Batterie</span><b id="lv-bat">—</b></div>
        </div>
        <div class="muted small" id="lv-src"></div>
        <div class="alert info" id="cl-help" hidden>
          <b>${PLATFORM === 'windows' ? 'Windows' : PLATFORM === 'mac' ? 'macOS' : 'Linux'} ne transmet pas la température du processeur sur ce modèle.</b>
          ${PLATFORM === 'windows' ? 'Les logiciels comme OCCT la lisent avec leur propre pilote : l\'application utilise pour cela le <b>module capteurs</b> (LibreHardwareMonitor, gratuit).' : ''}
          <div id="cl-lhm" class="row wrap gap" style="margin-top:8px"></div>
        </div>
        <div class="progress"><div id="cl-bar"></div></div>
        <canvas id="cl-canvas" class="live-chart" height="240"></canvas>
        <div class="kv" id="cl-kv"></div>
        <p class="muted small">${PLATFORM === 'windows' ? 'Températures lues via Windows, le BIOS du constructeur (Lenovo, HP, Dell), le pilote NVIDIA et, si besoin, le module capteurs (LibreHardwareMonitor), démarré automatiquement quand Windows ne donne pas la température du processeur.' : PLATFORM === 'mac' ? 'Températures lues par powermetrics (droits administrateur) ; sinon, vitesse du processeur autorisée par macOS.' : 'Températures lues dans /sys (hwmon, zones thermiques) et par lm-sensors.'}</p>
      </div>
      <div class="card"><h4>Validation (écouter et sentir le flux d'air pendant le test)</h4><div id="cl-ck"></div></div>`;

    // ------------------------------------------------------------ graphique animé (canvas)
    const cv = el.querySelector('#cl-canvas');
    let anim = 0, lastArrive = 0;
    const draw = () => {
      if (!cv.isConnected) return;
      const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 640, H = 240;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const S = d.samples, L = 40, R = W - 12, T = 10, B = H - 34;
      const timed = S.length && S[0].t != null;
      const total = d.plan ? d.plan.reduce((a, p) => a + p.seconds, 0) : Math.max(10, S.length ? (timed ? S[S.length - 1].t : S[S.length - 1].s) : 60);
      const X = t => L + (Math.min(t, total) / total) * (R - L), Y = v => T + (1 - Math.min(110, Math.max(0, v)) / 110) * (B - T);
      g.font = '10px Montserrat, sans-serif';
      // phases
      if (d.plan) { let a = 0; for (const p of d.plan) { const f = PH[p.phase] || {}; g.fillStyle = f.fill || 'transparent'; g.fillRect(X(a), T, X(a + p.seconds) - X(a), B - T); g.fillStyle = '#64748b'; g.fillText(f.label || p.phase, X(a) + 4, T + 11); a += p.seconds; } }
      // grille
      g.strokeStyle = '#e8eef4'; g.fillStyle = '#64748b'; g.lineWidth = 1; g.textAlign = 'right';
      for (const v of [0, 25, 50, 75, 100]) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(R, Y(v)); g.stroke(); g.fillText(String(v), L - 6, Y(v) + 3); }
      g.textAlign = 'center';
      const step = total > 240 ? 60 : total > 90 ? 30 : 10;
      for (let t = 0; t <= total; t += step) g.fillText(`${t} s`, X(t), B + 14);
      g.textAlign = 'left';
      if (!S.length) return;
      // dernier point : tracé progressif sur 0,5 s pour une courbe continue
      const f = run ? Math.min(1, (performance.now() - lastArrive) / 500) : 1;
      const tt = s => (timed ? s.t : s.s);
      const series = [['temp', '#E5484D', 'Température max (°C)'], ['load', '#00B0F0', 'Charge CPU (%)']];
      if (S.some(s => s.gpu != null)) series.push(['gpu', '#F59E0B', 'Température GPU (°C)']);
      series.forEach(([k, color, name], si) => {
        const sm = smooth(S, k);
        g.strokeStyle = color; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
        let started = false;
        for (let i = 0; i < S.length; i++) {
          if (sm[i] == null) { started = false; continue; }
          let x = X(tt(S[i])), y = Y(sm[i]);
          if (i === S.length - 1 && i > 0 && sm[i - 1] != null && f < 1) { x = X(tt(S[i - 1])) + (x - X(tt(S[i - 1]))) * f; y = Y(sm[i - 1]) + (y - Y(sm[i - 1])) * f; }
          if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
        }
        g.stroke();
        g.fillStyle = color; g.fillRect(L + 6 + si * 170, H - 12, 12, 4); g.fillStyle = '#334155'; g.fillText(name, L + 24 + si * 170, H - 7);
      });
      if (run) { const x = X(tt(S[S.length - 1])); g.strokeStyle = 'rgba(0,32,96,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, B); g.stroke(); g.setLineDash([]); }
    };
    const loop = () => { draw(); if (run) anim = requestAnimationFrame(loop); };

    const render = () => {
      draw();
      const r = d.result || {};
      if (run) { el.querySelector('#cl-kv').innerHTML = ''; return; }
      el.querySelector('#cl-kv').innerHTML = d.samples.length ? `
        <div><span>Temp. départ</span><b>${fmtNum(r.startC ?? d.samples[0].temp)} °C</b></div>
        <div><span>Temp. max CPU</span><b class="${(r.maxC || 0) > 90 ? 'txt-fail' : (r.maxC || 0) > 85 ? 'txt-warn' : ''}">${r.maxC != null ? fmtNum(r.maxC) + ' °C' : 'non exposée'}</b></div>
        ${r.avgC != null ? `<div><span>Temp. moyenne sous charge</span><b>${fmtNum(r.avgC, 1)} °C</b></div>` : ''}
        ${r.gpuMaxC != null ? `<div><span>Temp. max GPU</span><b class="${r.gpuMaxC >= 95 ? 'txt-fail' : r.gpuMaxC >= 87 ? 'txt-warn' : ''}">${fmtNum(r.gpuMaxC)} °C</b></div>` : ''}
        ${r.recovery != null ? `<div><span>Refroidissement (30 s)</span><b class="${r.recovery < 40 ? 'txt-warn' : 'txt-ok'}">${fmtNum(r.coolFromC)} → ${fmtNum(r.coolToC)} °C · ${r.recovery} %</b></div>` : ''}
        <div><span>Charge moyenne</span><b>${fmtNum(r.avgLoad)} %</b></div>
        <div><span>Fréq. max / min</span><b>${fmtNum(r.mhzMax)} / ${fmtNum(r.mhzMin)} MHz</b></div>
        <div><span>Ventilateur</span><b>${r.fanMax ? `${fmtNum(r.fanMin)} → ${fmtNum(r.fanMax)} tr/min` : 'non mesuré'}</b></div>
        ${r.batAvgW != null ? `<div><span>Batterie sous charge</span><b>${fmtNum(r.batAvgW, 1)} W${r.autonomyMin != null ? ` · ≈ ${fmtNum(r.autonomyMin)} min` : ''}</b></div>` : r.batteryOnAC ? '<div><span>Batterie sous charge</span><b class="muted">sur secteur (non mesurée)</b></div>' : ''}
        <div><span>Score CPU</span><b>${fmtNum(r.work)} pts</b></div>` : '';
    };
    const summarize = () => {
      const S = d.samples; if (!S.length) return;
      const phased = S.some(s => s.ph);
      const charge = phased ? S.filter(s => s.ph === 'charge') : S;
      const rest = S.filter(s => s.ph === 'repos'), cool = S.filter(s => s.ph === 'refroidissement');
      const temps = vals(charge.concat(cool.slice(0, 4)), 'temp'), allT = vals(S, 'temp');
      const ct = charge.length ? charge[0].t ?? charge[0].s : 0;
      const tt = s => s.t ?? s.s;
      const early = vals(charge.filter(s => tt(s) - ct >= 1 && tt(s) - ct <= 4), 'perf');
      const chargeEnd = charge.length ? tt(charge[charge.length - 1]) : 0;
      const late = vals(charge.filter(s => chargeEnd - tt(s) <= 5), 'perf');
      const fansRest = vals(rest, 'fan'), fansAll = vals(S, 'fan');
      const restT = vals(rest.slice(-6), 'temp');
      const startC = restT.length ? r1(avg(restT)) : (allT[0] ?? null);
      const endLoad = vals(charge.slice(-3), 'temp'), coolEnd = vals(cool.slice(-3), 'temp');
      const coolFromC = endLoad.length ? r1(avg(endLoad)) : null, coolToC = coolEnd.length ? r1(avg(coolEnd)) : null;
      const recovery = coolFromC != null && coolToC != null && startC != null && coolFromC - startC >= 8 && cool.length >= 20
        ? Math.min(100, Math.max(0, Math.round((coolFromC - coolToC) / (coolFromC - startC) * 100))) : null;
      const onBat = charge.filter(s => s.on === false && s.batW > 0);
      const batAvgW = onBat.length ? r1(avg(onBat.map(s => s.batW))) : null;
      const rem = (charge.find(s => s.remMWh) || {}).remMWh;
      d.result = {
        ...(d.result || {}),
        startC, maxC: temps.length ? Math.max(...temps) : null,
        avgC: vals(charge, 'temp').length ? r1(avg(vals(charge, 'temp'))) : null,
        gpuAvgC: vals(charge, 'gpu').length ? r1(avg(vals(charge, 'gpu'))) : null,
        gpuMaxC: vals(S, 'gpu').length ? Math.max(...vals(S, 'gpu')) : null,
        avgLoad: vals(charge, 'load').length ? Math.round(avg(vals(charge, 'load'))) : null,
        mhzMax: vals(charge, 'mhz').length ? Math.max(...vals(charge, 'mhz')) : null, mhzMin: vals(charge.slice(4), 'mhz').length ? Math.min(...vals(charge.slice(4), 'mhz')) : null,
        fanMin: fansRest.length ? Math.min(...fansRest) : fansAll.length ? Math.min(...fansAll) : null, fanMax: fansAll.length ? Math.max(...fansAll) : null,
        throttle: early.length && late.length ? Math.round((1 - avg(late) / avg(early)) * 100) : null,
        speedLimitMin: vals(S, 'lim').length ? Math.min(...vals(S, 'lim')) : null,
        coolFromC, coolToC, recovery,
        batAvgW, autonomyMin: batAvgW && rem ? Math.round(rem / 1000 / batAvgW * 60) : null,
        batteryOnAC: charge.length > 0 && charge.every(s => s.on === true),
        duration: d.duration, phases: phased,
      };
    };
    const evaluate = () => {
      const r = d.result || {};
      const ck = checklistResult(ITEMS, d.checks);
      const defects = [...ck.defects];
      let st = ck.status;
      const warn = t => { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: t }); };
      if (r.maxC != null) {
        if (r.maxC >= 98) { st = 'fail'; defects.push({ text: `Surchauffe sous charge : ${r.maxC} °C` }); }
        else if (r.maxC >= 88) warn(`Température élevée sous charge : ${r.maxC} °C (nettoyage / pâte thermique)`);
      }
      if (r.gpuMaxC != null && r.gpuMaxC >= 95) { st = 'fail'; defects.push({ text: `GPU en surchauffe : ${r.gpuMaxC} °C` }); }
      else if (r.gpuMaxC != null && r.gpuMaxC >= 87) warn(`GPU très chaud : ${r.gpuMaxC} °C`);
      if (r.throttle != null && r.throttle >= 30) warn(`Bridage thermique probable : performances −${r.throttle} % en fin de charge`);
      if (r.fanMax != null && r.fanMin != null && r.fanMax - r.fanMin < 200 && r.maxC > 70) warn('Le ventilateur n\'accélère pas sous charge');
      if (r.speedLimitMin != null && r.speedLimitMin < 100) warn(`macOS a bridé le processeur à ${r.speedLimitMin} % de sa vitesse pendant la charge (chauffe : nettoyage / pâte thermique)`);
      if (r.recovery != null && r.recovery < 40) warn(`Refroidissement lent : ${r.coolFromC} → ${r.coolToC} °C en 30 s après la charge, ${r.recovery} % de l'écart rattrapé (ventilateur encrassé ou pâte thermique sèche)`);
      if (!st && r.maxC == null && r.gpuMaxC == null && r.speedLimitMin == null) return;
      if (!st) st = 'ok';
      ctx.suggest(st, `Charge ${r.duration || '?'} s · ${r.maxC != null ? `CPU max ${r.maxC} °C${r.avgC != null ? ` (moy. ${r.avgC} °C)` : ''}` : r.speedLimitMin != null ? `température non lue · vitesse CPU autorisée ${r.speedLimitMin} %` : 'température CPU non exposée'}${r.gpuMaxC != null ? ` · GPU max ${r.gpuMaxC} °C` : ''}${r.recovery != null ? ` · refroidissement ${r.recovery} % en 30 s` : ''}${r.throttle != null ? ` · perf. fin de charge ${r.throttle > 0 ? '−' + r.throttle : '+' + -r.throttle} %` : ''}${r.batAvgW != null ? ` · batterie ${r.batAvgW} W${r.autonomyMin != null ? ` (≈ ${r.autonomyMin} min)` : ''}` : ''}${ck.complete ? '' : ' · validation à l\'écoute incomplète'}`, defects);
    };

    // ---- un seul test à la fois ; le moteur arrête la charge à la fin du déroulé, à l'arrêt, ou si la fenêtre se ferme
    let run = null, inFlight = false, liveMax = null, livePoll = 0;
    const btn = el.querySelector('#cl-go'), sel = el.querySelector('#cl-dur');
    const setBtn = () => {
      if (run) { btn.textContent = '■ Arrêter le test'; btn.classList.add('danger'); }
      else { btn.textContent = d.samples.length ? '🔥 Relancer le test depuis zéro' : `🔥 Démarrer le test (${threads} threads)`; btn.classList.remove('danger'); }
      sel.disabled = !!run;
    };
    const showLive = (temp, t, p) => {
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
      q('#lv-bat-box').hidden = !(p && p.present);
      if (p && p.present) q('#lv-bat').textContent = p.powerOnline ? `secteur · ${p.percent ?? '?'} %` : `${p.percent ?? '?'} %${p.dischargeRateW > 0 ? ` · ${fmtNum(p.dischargeRateW, 1)} W` : ''}`;
      q('#lv-src').textContent = (t.source || []).length ? `Capteurs lus : ${t.source.join(', ')}` : '';
      q('#cl-help').hidden = temp != null;
      if (temp == null) { if (PLATFORM === 'windows') showLhm(t.lhm); else { const b = el.querySelector('#cl-lhm'); if (b) b.innerHTML = `<span class="muted">${PLATFORM === 'mac' ? 'Relancez l\'application et saisissez le mot de passe administrateur du Mac (températures via powermetrics). Sur Apple Silicon, seule la « pression thermique » est disponible.' : 'Installez le paquet <b>lm-sensors</b> (sudo apt install lm-sensors, puis sudo sensors-detect) et relancez l\'application.'}</span>`; } }
    };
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
    const readThermal = async () => {
      if (inFlight) return null;
      inFlight = true;
      try { return await api.get('/api/thermal'); } catch { return null; } finally { inFlight = false; }
    };
    const idle = async () => { if (run) return; const t = await readThermal(); if (t && !run) showLive(maxTemp(t), t); };
    const showProgress = (sec) => {
      const total = d.plan ? d.plan.reduce((a, p) => a + p.seconds, 0) : run ? run.total : 1;
      el.querySelector('#cl-bar').style.width = `${Math.min(100, (sec / total) * 100)}%`;
      if (!d.plan) return;
      let a = 0;
      for (const p of d.plan) { if (sec < a + p.seconds) { el.querySelector('#cl-state').textContent = `${(PH[p.phase] || {}).label || p.phase} · ${Math.round(sec - a)} / ${p.seconds} s`; return; } a += p.seconds; }
    };
    const onSample = (s, my) => {
      if (!run || run.id !== my) return;
      const t = s.thermal || {}, p = s.power || null;
      const fan = (t.fans || []).length ? Math.max(...t.fans.map(f => f.rpm)) : null;
      const temp = maxTemp(t);
      d.samples.push({ t: s.t, s: Math.round(s.t), ph: s.phase, temp, gpu: gpuTemp(t), load: t.cpuLoad, perf: t.cpuPerf, mhz: t.cpuMHz, fan, lim: t.speedLimit ?? null,
        on: p ? p.powerOnline : null, batW: p && p.powerOnline === false ? p.dischargeRateW : null, pct: p ? p.percent : null, remMWh: p ? p.remainingMWh : null });
      if (s.work != null) run.work = s.work;
      lastArrive = performance.now();
      showLive(temp, t, p); showProgress(s.t);
    };
    const attach = (my, since) => {
      run.close = liveStream(`/api/cooling/stream?since=${since}`, {
        onInfo: info => { if (!run || run.id !== my) return; d.plan = info.plan; threads = info.threads || threads; },
        onData: s => onSample(s, my),
        onEnd: info => finish(my, info),
        onFail: () => { toast('Liaison avec le moteur perdue pendant le test de chauffe.', 'error'); finish(my, { state: 'stopped' }); },
      });
    };
    const start = async () => {
      if (run) return;
      const dur = +sel.value;
      let info;
      try { info = await api.post(`/api/cooling/start?seconds=${dur}`); } catch (e) { return toast(`Test de chauffe impossible : ${e.message}`, 'error'); }
      d.samples = []; d.duration = dur; d.result = {}; d.plan = info.plan; d.sessionId = info.id; liveMax = null;
      threads = info.threads || threads;
      const my = info.id;
      run = { id: my, total: info.total, work: null };
      attach(my, 0);
      showProgress(0); setBtn(); render(); cancelAnimationFrame(anim); loop();
    };
    const finish = (my, info) => {
      if (!run || run.id !== my) return;
      const r = run; run = null;
      if (r.close) r.close();
      cancelAnimationFrame(anim);
      const last = d.samples.length ? d.samples[d.samples.length - 1].t : 0;
      const done = info && info.state === 'done';
      const charged = d.samples.filter(s => s.ph === 'charge');
      d.duration = charged.length ? Math.round(charged[charged.length - 1].t - charged[0].t + 0.5) : 0;
      el.querySelector('#cl-state').textContent = done ? `Terminé (charge ${d.duration} s)` : `Arrêté à ${Math.round(last)} s`;
      if (done) el.querySelector('#cl-bar').style.width = '100%';
      summarize();
      d.result.work = (info && info.work) ?? r.work;
      render(); evaluate(); ctx.save(); setBtn();
    };
    btn.onclick = async () => { if (run) { try { await api.post('/api/cooling/stop'); } catch { finish(run.id, { state: 'stopped' }); } } else start(); };
    // retour sur la page pendant un test : on reprend le flux là où il en était
    api.get('/api/cooling/info').then(info => {
      if (info && info.state === 'running' && info.id === d.sessionId && !run) { run = { id: info.id, total: info.total, work: null }; d.plan = info.plan; attach(info.id, d.samples.length); setBtn(); loop(); }
    }).catch(() => {});
    idle(); livePoll = setInterval(idle, 2000);
    setBtn();
    checklist(el.querySelector('#cl-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    const onResize = () => draw(); window.addEventListener('resize', onResize);
    render();
    return () => {
      clearInterval(livePoll); window.removeEventListener('resize', onResize); cancelAnimationFrame(anim);
      if (run) { const r = run; run = null; if (r.close) r.close(); api.post('/api/cooling/stop').catch(() => {}); summarize(); evaluate(); ctx.save(); }
    };
  },
};
