// Test microphone : sélection de l'entrée, vumètre en direct, enregistrement et réécoute
import { checklist, checklistResult, esc, toast } from '../ui.js';

const ITEMS = [
  { key: 'voice', label: 'La voix est captée (vumètre réactif)', defect: 'Microphone ne capte pas' },
  { key: 'quality', label: 'Enregistrement clair (pas de souffle, grésillement ou coupure)', defect: 'Enregistrement micro de mauvaise qualité' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    let stream = null, ac = null, raf = 0, rec = null;
    el.innerHTML = `
      <div class="card">
        <div class="row wrap gap">
          <label>Entrée audio <select id="mic-dev"><option value="">Par défaut</option></select></label>
          <button class="btn primary" id="mic-start">🎙 Activer le micro</button>
        </div>
        <div class="vu"><div class="vu-bar" id="mic-bar"></div><div class="vu-peak" id="mic-peak"></div></div>
        <div class="kv" id="mic-kv"></div>
        <div class="row gap wrap">
          <button class="btn" id="mic-rec" disabled>⏺ Enregistrer 5 s</button>
          <audio id="mic-audio" controls></audio>
        </div>
        <p class="muted">Parlez normalement à 50 cm de l'écran. Le niveau doit dépasser −40 dB.</p>
      </div>
      <div class="card"><h4>Validation</h4><div id="mic-ck"></div></div>`;
    const sel = el.querySelector('#mic-dev');
    let peakDb = -100, maxDb = d.maxDb ?? -100;

    const listDevices = async () => {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audioinput');
      sel.innerHTML = devs.map(x => `<option value="${esc(x.deviceId)}">${esc(x.label || 'Micro')}</option>`).join('') || '<option value="">Aucun micro détecté</option>';
      d.devices = devs.map(x => x.label).filter(Boolean);
      return devs;
    };
    let alive = true, seq = 0;
    const stop = () => { cancelAnimationFrame(raf); clearInterval(start._t); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (ac) ac.close().catch(() => {}); ac = null; };
    const start = async () => {
      stop();
      const my = ++seq;
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: sel.value ? { deviceId: { exact: sel.value }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (!alive || my !== seq) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
      } catch (e) { if (!alive || my !== seq) return; toast(`Micro inaccessible : ${e.message}`, 'error'); d.error = e.message; evaluate(); return; }
      const cur = sel.value; await listDevices(); if (cur) sel.value = cur;
      if (!alive) { stop(); return; }
      if (my !== seq) return;
      ac = new AudioContext();
      const an = ac.createAnalyser(); an.fftSize = 2048;
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      el.querySelector('#mic-rec').disabled = false;
      const loop = () => {
        if (!alive || !stream) return;
        an.getFloatTimeDomainData(buf);
        let s = 0; for (const v of buf) s += v * v;
        const db = Math.max(-100, 20 * Math.log10(Math.sqrt(s / buf.length) || 1e-6));
        peakDb = Math.max(db, peakDb - 0.4);
        if (db > maxDb) maxDb = db;
        el.querySelector('#mic-bar').style.width = `${Math.max(0, (db + 80) / 80 * 100)}%`;
        el.querySelector('#mic-peak').style.left = `${Math.max(0, (peakDb + 80) / 80 * 100)}%`;
        el.querySelector('#mic-kv').innerHTML = `<div><span>Niveau</span><b>${db.toFixed(0)} dB</b></div><div><span>Pic max</span><b class="${maxDb > -40 ? 'txt-ok' : ''}">${maxDb.toFixed(0)} dB</b></div><div><span>Périphérique</span><b>${esc(stream.getAudioTracks()[0]?.label || '—')}</b></div>`;
        raf = requestAnimationFrame(loop);
      };
      loop();
      clearInterval(start._t); start._t = setInterval(() => { if (Math.round(maxDb) !== Math.round(d.maxDb ?? -100)) { d.maxDb = Math.round(maxDb); evaluate(); ctx.save(); } }, 1500);
    };
    el.querySelector('#mic-start').onclick = start;
    sel.onchange = () => stream && start();
    el.querySelector('#mic-rec').onclick = e => {
      if (!stream) return;
      const btn = e.target; btn.disabled = true;
      const chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = ev => chunks.push(ev.data);
      rec.onstop = () => {
        const a = el.querySelector('#mic-audio');
        a.src = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
        a.play().catch(() => {});
        btn.disabled = false; btn.textContent = '⏺ Ré-enregistrer 5 s';
        d.recorded = true; ctx.save();
      };
      rec.start();
      let n = 5; btn.textContent = `⏺ Enregistrement… ${n}`;
      const t = setInterval(() => { n--; btn.textContent = `⏺ Enregistrement… ${n}`; if (n <= 0) { clearInterval(t); rec.stop(); } }, 1000);
    };

    const evaluate = () => {
      const r = checklistResult(ITEMS, d.checks);
      const auto = d.maxDb != null && d.maxDb > -40;
      if (!r.status && d.maxDb == null && !d.error) return;
      let st = r.status || (auto ? 'ok' : d.error ? 'fail' : null);
      if (!st) return;
      const defects = [...r.defects];
      if (d.error) defects.push({ text: `Micro inaccessible : ${d.error}` });
      ctx.suggest(st, `Pic capté ${d.maxDb ?? '—'} dB${auto ? ' (son détecté)' : ''}${d.recorded ? ' · enregistrement réécouté' : ''}`, defects);
    };
    checklist(el.querySelector('#mic-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    navigator.mediaDevices.enumerateDevices().then(() => listDevices()).catch(() => {});
    return () => { alive = false; seq++; stop(); try { if (rec && rec.state === 'recording') rec.stop(); } catch { /* */ } };
  },
};
