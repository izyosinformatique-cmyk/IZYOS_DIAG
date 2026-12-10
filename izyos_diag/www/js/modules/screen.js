// Test écran : couleurs plein écran, pixels morts, luminosité, dégradés et contraste
import { api, checklist, checklistResult, esc, toast } from '../ui.js';

const PATTERNS = [
  { key: 'rouge', label: 'Rouge', css: '#ff0000' },
  { key: 'vert', label: 'Vert', css: '#00ff00' },
  { key: 'bleu', label: 'Bleu', css: '#0000ff' },
  { key: 'blanc', label: 'Blanc', css: '#ffffff' },
  { key: 'noir', label: 'Noir', css: '#000000' },
  { key: 'gris', label: 'Gris 50 %', css: '#808080' },
  { key: 'degrade', label: 'Dégradé noir → blanc', css: 'linear-gradient(90deg,#000,#fff)' },
  { key: 'degrade_rgb', label: 'Dégradés RVB', css: 'linear-gradient(90deg,#000,#f00) 0 0/100% 33.4% no-repeat, linear-gradient(90deg,#000,#0f0) 0 50%/100% 33.4% no-repeat, linear-gradient(90deg,#000,#00f) 0 100%/100% 33.4% no-repeat' },
  { key: 'contraste', label: 'Mire de contraste', render: 'contrast' },
  { key: 'damier', label: 'Damier (netteté)', css: 'repeating-conic-gradient(#000 0 25%, #fff 0 50%) 0 0/4px 4px' },
];

const ITEMS = [
  { key: 'pixels', label: 'Aucun pixel mort ou bloqué', hint: 'Déduit des points marqués pendant le test', defect: 'Pixels morts / bloqués' },
  { key: 'uniform', label: 'Uniformité : pas de tache, ombre ni fuite de lumière', hint: 'Vérifier surtout sur noir et blanc', defect: 'Taches / fuites de lumière' },
  { key: 'colors', label: 'Couleurs fidèles (pas de dominante)', defect: 'Défaut de couleurs' },
  { key: 'gradient', label: 'Dégradés fluides, sans bandes ni lignes', defect: 'Bandes / lignes à l\'écran' },
  { key: 'contrast', label: 'Contraste : paliers sombres et clairs distincts', defect: 'Contraste insuffisant' },
  { key: 'brightness', label: 'Luminosité variable et suffisante', hint: 'Tester les niveaux ci-dessous', defect: 'Rétroéclairage / luminosité défaillant', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'flicker', label: 'Pas de scintillement ni de coupure', defect: 'Scintillement / coupures' },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.marks = d.marks || [];
    d.checks = d.checks || {};
    d.patternsSeen = d.patternsSeen || [];
    let originalBrightness = null;

    el.innerHTML = `
      <div class="grid2">
        <div class="card">
          <h4>1. Test plein écran</h4>
          <p class="muted">Faites défiler les mires avec <kbd>Espace</kbd> ou <kbd>→</kbd> (<kbd>←</kbd> pour revenir, <kbd>Échap</kbd> pour quitter).
          <b>Cliquez sur un pixel défectueux</b> pour le marquer (clic droit sur une marque pour l'effacer).</p>
          <button class="btn primary big" id="sc-start">▶ Lancer le test plein écran</button>
          <div class="kv" id="sc-stats"></div>
        </div>
        <div class="card">
          <h4>2. Luminosité</h4>
          <p class="muted" id="br-info">Lecture du niveau actuel…</p>
          <div class="btn-row" id="br-btns">${[0, 25, 50, 75, 100].map(v => `<button class="btn ghost" data-lv="${v}">${v} %</button>`).join('')}</div>
          <p class="muted small">Sur une unité centrale / écran externe, réglez la luminosité avec les boutons du moniteur.</p>
        </div>
      </div>
      <div class="card"><h4>3. Contrôle visuel</h4><div id="sc-ck"></div></div>`;

    const stats = () => {
      el.querySelector('#sc-stats').innerHTML = `
        <div><span>Mires vues</span><b>${d.patternsSeen.length} / ${PATTERNS.length}</b></div>
        <div><span>Pixels défectueux marqués</span><b class="${d.marks.length ? 'txt-fail' : ''}">${d.marks.length}</b></div>`;
    };
    const update = () => {
      const n = d.marks.length;
      if (d.patternsSeen.length >= PATTERNS.length - 1 && !d.checks.pixels) d.checks.pixels = n === 0 ? 'ok' : n <= 2 ? 'warn' : 'fail';
      const r = checklistResult(ITEMS, d.checks);
      const defects = r.defects.map(x => x.text.startsWith('Pixels') ? { text: `${n} pixel(s) défectueux marqué(s)` } : x);
      let summary = `${d.patternsSeen.length}/${PATTERNS.length} mires · ${n} pixel(s) défectueux`;
      if (r.status) ctx.suggest(r.status, summary + (r.complete ? '' : ' · contrôle visuel incomplet'), defects);
      stats(); ck();
    };
    const ck = () => checklist(el.querySelector('#sc-ck'), ITEMS, d.checks, () => { update(); ctx.save(); });
    stats(); ck();

    // ---- plein écran
    el.querySelector('#sc-start').onclick = () => runFullscreen();
    function runFullscreen() {
      const ov = document.createElement('div');
      ov.className = 'screen-ov';
      document.body.appendChild(ov);
      let i = 0, hintTimer;
      const marksLayer = document.createElement('div'); marksLayer.className = 'marks';
      const hint = document.createElement('div'); hint.className = 'ov-hint';
      ov.append(marksLayer, hint);
      const draw = () => {
        const p = PATTERNS[i];
        if (!d.patternsSeen.includes(p.key)) d.patternsSeen.push(p.key);
        ov.querySelector('.contrast')?.remove();
        if (p.render === 'contrast') {
          ov.style.background = '#808080';
          const c = document.createElement('div'); c.className = 'contrast';
          const steps = [0, 2, 4, 6, 8, 10, 12, 15];
          c.innerHTML = `<div>${steps.map(s => `<span style="background:rgb(${Math.round(s * 2.55)},${Math.round(s * 2.55)},${Math.round(s * 2.55)})">${s}%</span>`).join('')}</div>
            <div>${steps.map(s => { const v = Math.round((100 - s) * 2.55); return `<span style="background:rgb(${v},${v},${v});color:#555">${100 - s}%</span>`; }).join('')}</div>`;
          ov.insertBefore(c, marksLayer);
        } else ov.style.background = p.css;
        marksLayer.innerHTML = d.marks.map((m, k) => `<i data-k="${k}" style="left:${m.x * 100}%;top:${m.y * 100}%"></i>`).join('');
        hint.innerHTML = `<b>${i + 1}/${PATTERNS.length} — ${esc(p.label)}</b><br>Espace / → suivant · ← précédent · clic = marquer un défaut · Échap = terminer`;
        hint.classList.remove('hide'); clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.add('hide'), 2200);
      };
      const appWasFull = !!document.fullscreenElement; // l'application était déjà en plein écran
      const close = () => {
        document.removeEventListener('keydown', onKey, true);
        if (!appWasFull && document.fullscreenElement) document.exitFullscreen().catch(() => {});
        ov.remove(); update(); ctx.save();
      };
      const onKey = e => {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') return close();
        if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') { if (i < PATTERNS.length - 1) { i++; draw(); } else close(); }
        if (e.key === 'ArrowLeft' && i > 0) { i--; draw(); }
      };
      ov.addEventListener('click', e => {
        if (e.target.matches('.marks i')) return;
        d.marks.push({ x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight, pattern: PATTERNS[i].key });
        draw();
      });
      ov.addEventListener('contextmenu', e => {
        e.preventDefault();
        const m = e.target.closest('.marks i');
        if (m) { d.marks.splice(+m.dataset.k, 1); draw(); }
      });
      ov.addEventListener('mousemove', () => { hint.classList.remove('hide'); clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.add('hide'), 1500); });
      document.addEventListener('keydown', onKey, true);
      if (!appWasFull) document.documentElement.requestFullscreen().catch(() => {});
      document.addEventListener('fullscreenchange', function fc() { if (!document.fullscreenElement && document.body.contains(ov)) { document.removeEventListener('fullscreenchange', fc); close(); } });
      draw();
    }

    // ---- luminosité
    const info = el.querySelector('#br-info');
    api.get('/api/brightness').then(b => {
      if (!b.supported) { info.textContent = 'Réglage logiciel non disponible (écran externe ou pilote) — contrôle manuel.'; el.querySelectorAll('#br-btns button').forEach(x => (x.disabled = true)); return; }
      originalBrightness = b.current;
      info.innerHTML = `Niveau actuel : <b>${b.current} %</b>. Cliquez sur chaque niveau et vérifiez la variation.`;
    }).catch(() => { info.textContent = 'Moteur indisponible.'; });
    el.querySelector('#br-btns').onclick = async e => {
      const b = e.target.closest('[data-lv]'); if (!b) return;
      try {
        const r = await api.post(`/api/brightness?level=${b.dataset.lv}`);
        if (!r.ok) throw new Error(r.error);
        d.brightnessTested = [...new Set([...(d.brightnessTested || []), +b.dataset.lv])];
        info.innerHTML = `Niveau appliqué : <b>${b.dataset.lv} %</b> — niveaux testés : ${d.brightnessTested.sort((a, c) => a - c).join(', ')} %`;
        ctx.save();
      } catch (err) { toast(`Luminosité : ${err.message}`, 'error'); }
    };
    return () => { if (originalBrightness != null && (d.brightnessTested || []).length) api.post(`/api/brightness?level=${Math.max(originalBrightness, 60)}`).catch(() => {}); };
  },
};
