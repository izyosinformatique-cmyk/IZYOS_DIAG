// Test webcam : aperçu, résolution, détection image noire / figée
import { checklist, checklistResult, esc, toast } from '../ui.js';

const ITEMS = [
  { key: 'sharp', label: 'Image nette (mise au point correcte)', defect: 'Image webcam floue' },
  { key: 'colors', label: 'Couleurs et luminosité correctes', defect: 'Couleurs / exposition webcam anormales' },
  { key: 'led', label: 'Voyant d\'activité allumé', opts: ['ok', 'warn', 'fail', 'na'], defect: 'Voyant webcam éteint' },
  { key: 'shutter', label: 'Cache privé (obturateur) fonctionnel', opts: ['ok', 'warn', 'fail', 'na'], defect: 'Obturateur webcam défectueux' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    let stream = null, timer = 0, prev = null, still = 0, alive = true, seq = 0;
    el.innerHTML = `
      <div class="grid2">
        <div class="card">
          <div class="row gap wrap">
            <label>Caméra <select id="cam-dev"><option value="">Par défaut</option></select></label>
            <button class="btn primary" id="cam-start">📷 Démarrer la webcam</button>
            <button class="btn" id="cam-stop" hidden>⏹ Couper la webcam</button>
          </div>
          <div class="cam-box"><video id="cam-v" autoplay playsinline muted></video></div>
        </div>
        <div class="card">
          <h4>Analyse automatique</h4>
          <div class="kv" id="cam-kv"><div><span>État</span><b>En attente</b></div></div>
          <p class="muted small">Détecte une image noire (capteur HS ou obturateur fermé), uniforme ou figée.</p>
          <h4>Validation</h4><div id="cam-ck"></div>
        </div>
      </div>`;
    const sel = el.querySelector('#cam-dev');
    const v = el.querySelector('#cam-v');
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
    const g = cv.getContext('2d', { willReadFrequently: true });

    const list = async () => {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'videoinput');
      const cur = sel.value;
      sel.innerHTML = devs.map(x => `<option value="${esc(x.deviceId)}">${esc(x.label || 'Caméra')}</option>`).join('') || '<option value="">Aucune caméra détectée</option>';
      if (cur) sel.value = cur;
      d.cameras = devs.map(x => x.label).filter(Boolean);
    };
    const btns = on => { if (!alive) return; el.querySelector('#cam-stop').hidden = !on; el.querySelector('#cam-start').textContent = on ? '↻ Redémarrer la webcam' : '📷 Démarrer la webcam'; };
    const stop = () => { clearInterval(timer); timer = 0; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; try { v.srcObject = null; } catch { /* */ } btns(false); };
    const start = async () => {
      stop();
      const my = ++seq;      // un double clic ou un changement de page pendant l'ouverture de la caméra ne laisse rien tourner
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: sel.value ? { deviceId: { exact: sel.value }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!alive || my !== seq) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
      } catch (e) { if (!alive || my !== seq) return; d.error = e.name === 'NotFoundError' ? 'Aucune webcam détectée' : e.message; toast(`Webcam : ${d.error}`, 'error'); evaluate(); ctx.save(); return; }
      d.error = null;
      v.srcObject = stream; btns(true); await list();
      const st = stream.getVideoTracks()[0].getSettings();
      d.resolution = `${st.width} × ${st.height}`; d.fps = Math.round(st.frameRate || 0); d.label = stream.getVideoTracks()[0].label;
      prev = null; still = 0;
      clearInterval(timer); timer = setInterval(analyse, 500);
    };
    const analyse = () => {
      if (!alive) { stop(); return; }
      if (v.readyState < 2) return;
      g.drawImage(v, 0, 0, 64, 48);
      const px = g.getImageData(0, 0, 64, 48).data;
      let s = 0, s2 = 0, diff = 0; const lum = new Float32Array(64 * 48);
      for (let i = 0, j = 0; i < px.length; i += 4, j++) { const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; lum[j] = l; s += l; s2 += l * l; if (prev) diff += Math.abs(l - prev[j]); }
      const n = lum.length, mean = s / n, std = Math.sqrt(Math.max(0, s2 / n - mean * mean));
      if (prev) { still = diff / n < 0.15 ? still + 1 : 0; }
      prev = lum;
      const black = mean < 8, flat = std < 3, frozen = still >= 8;
      d.analysis = { mean: Math.round(mean), std: Math.round(std), black, flat, frozen, ok: !black && !flat && !frozen };
      el.querySelector('#cam-kv').innerHTML = `
        <div><span>Caméra</span><b>${esc(d.label || '—')}</b></div>
        <div><span>Résolution</span><b>${esc(d.resolution || '—')} @ ${d.fps || '?'} i/s</b></div>
        <div><span>Luminosité moyenne</span><b>${d.analysis.mean}</b></div>
        <div><span>Image</span><b class="${d.analysis.ok ? 'txt-ok' : 'txt-warn'}">${black ? 'Noire' : flat ? 'Uniforme' : frozen ? 'Figée' : 'Vivante ✓'}</b></div>`;
      if (!d._evalAt || Date.now() - d._evalAt > 2000) { d._evalAt = Date.now(); evaluate(); ctx.save(); }
    };
    const evaluate = () => {
      const r = checklistResult(ITEMS, d.checks);
      const defects = [...r.defects];
      let st = r.status;
      if (d.error) { st = 'fail'; defects.push({ text: `Webcam : ${d.error}` }); }
      else if (d.analysis && !d.analysis.ok) { st = st === 'fail' ? 'fail' : 'warn'; defects.push({ text: `Image webcam ${d.analysis.black ? 'noire' : d.analysis.flat ? 'uniforme' : 'figée'}` }); }
      else if (!st && d.analysis && d.analysis.ok) st = 'ok';
      if (!st) return;
      ctx.suggest(st, d.error ? d.error : `${d.label || 'Webcam'} · ${d.resolution || ''}${d.analysis ? (d.analysis.ok ? ' · image vivante' : ' · image anormale') : ''}`, defects);
    };
    el.querySelector('#cam-start').onclick = start;
    el.querySelector('#cam-stop').onclick = () => {
      seq++; stop();
      const kv = el.querySelector('#cam-kv'); if (kv) kv.insertAdjacentHTML('beforeend', '<div><span>Webcam</span><b>Coupée</b></div>');
      toast('Webcam coupée (voyant éteint).', 'info');
    };
    sel.onchange = () => stream && start();
    checklist(el.querySelector('#cam-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    list().catch(() => {});
    return () => { alive = false; seq++; stop(); };
  },
};
