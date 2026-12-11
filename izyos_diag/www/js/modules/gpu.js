// Carte graphique : charge 3D (WebGL 2), images par seconde, vérification des calculs et de la mémoire vidéo
import { api, esc, toast, sleep, fmtNum, checklist, checklistResult } from '../ui.js';
import { gpuTemp } from '../tests.js';

const ITEMS = [
  { key: 'artefacts', label: 'Aucun artefact pendant la charge (damiers, traits, couleurs fausses, clignotements)', defect: 'Artefacts graphiques sous charge' },
];

const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
// fractale calculée en boucle : charge réglable par le nombre d'itérations, résultat identique d'une image à l'autre pour un même t
const FS = `#version 300 es
precision highp float;
uniform vec2 res; uniform float t; uniform int iter; out vec4 o;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec2 c = vec2(-0.745 + 0.02 * cos(t * 0.3), 0.186 + 0.02 * sin(t * 0.21)) + uv * (0.012 + 0.008 * sin(t * 0.17));
  vec2 z = vec2(0.0); int n = 0;
  for (int i = 0; i < 4000; i++) { if (i >= iter) break; z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c; if (dot(z, z) > 16.0) break; n++; }
  float f = float(n) / float(iter);
  o = vec4(0.5 + 0.5 * cos(6.2831 * (f + vec3(0.0, 0.33, 0.67)) + t * 0.0), 1.0);
}`;

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.checks = d.checks || {};
    let alive = true, running = false, gl = null, lost = false;
    el.innerHTML = `
      <div class="grid2">
        <div class="card">
          <div class="row gap wrap">
            <button class="btn primary" id="gp-run">▶ Lancer le test (1 min)</button>
            <label class="small">Mémoire vidéo à vérifier <select id="gp-vram"><option value="512">512 Mo</option><option value="1024" selected>1 Go</option><option value="2048">2 Go</option><option value="4096">4 Go</option></select></label>
          </div>
          <canvas id="gp-cv" width="960" height="540" style="width:100%;margin-top:10px;border-radius:8px;background:#000"></canvas>
          <p class="muted small" id="gp-stage">Sur un portable à deux cartes graphiques, branchez le chargeur : la carte dédiée est demandée en priorité.</p>
        </div>
        <div class="card">
          <h4>Mesures</h4>
          <div class="kv" id="gp-kv"></div>
          <h4>Validation</h4><div id="gp-ck"></div>
        </div>
      </div>`;
    const cv = el.querySelector('#gp-cv');
    const stage = t => { const s = el.querySelector('#gp-stage'); if (s) s.textContent = t; };
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });

    const paint = () => {
      const r = d.result || {};
      el.querySelector('#gp-kv').innerHTML = `
        <div><span>Carte graphique</span><b>${esc(r.renderer || d.renderer || '—')}</b></div>
        <div><span>Images par seconde</span><b>${r.fps != null ? fmtNum(r.fps, 1) : '—'}</b></div>
        <div><span>Puissance de calcul</span><b>${r.score != null ? `${fmtNum(r.score, 1)} G itérations/s` : '—'}</b></div>
        <div><span>Calculs vérifiés</span><b class="${r.mismatch ? 'txt-fail' : r.checks ? 'txt-ok' : ''}">${r.checks ? `${r.checks} contrôles, ${r.mismatch || 0} écart(s)` : '—'}</b></div>
        <div><span>Mémoire vidéo vérifiée</span><b class="${r.vramErrors ? 'txt-fail' : r.vramMB ? 'txt-ok' : ''}">${r.vramMB != null ? `${fmtNum(r.vramMB)} Mo${r.vramErrors ? `, ${r.vramErrors} zone(s) fausse(s)` : ' sans erreur'}${r.vramLimited ? ' (limite atteinte)' : ''}` : '—'}</b></div>
        <div><span>Température carte graphique</span><b>${r.maxTemp ? `max ${r.maxTemp} °C` : 'non exposée'}</b></div>
        ${r.lost ? '<div><span>Pilote</span><b class="txt-fail">Le pilote graphique a planté pendant le test</b></div>' : ''}`;
    };

    const evaluate = () => {
      const r = d.result;
      const ck = checklistResult(ITEMS, d.checks);
      if (!r) { if (ck.status) ctx.suggest(ck.status, 'Validation visuelle seulement', ck.defects); return; }
      const defects = [...ck.defects]; let st = ck.status === 'fail' ? 'fail' : ck.status === 'warn' ? 'warn' : 'ok';
      if (r.lost) { st = 'fail'; defects.push({ text: 'Plantage du pilote graphique sous charge 3D', critical: true }); }
      if (r.mismatch) { st = 'fail'; defects.push({ text: `Calculs graphiques faux sous charge (${r.mismatch} écart(s)) : carte graphique instable`, critical: true }); }
      if (r.vramErrors) { st = 'fail'; defects.push({ text: `Mémoire vidéo défectueuse (${r.vramErrors} zone(s) fausse(s))`, critical: true }); }
      if (r.maxTemp >= 95 && st === 'ok') { st = 'warn'; defects.push({ text: `Carte graphique très chaude sous charge (${r.maxTemp} °C)` }); }
      ctx.suggest(st, `${r.renderer || 'Carte graphique'} · ${fmtNum(r.fps, 1)} i/s · ${fmtNum(r.score, 1)} G itérations/s · ${r.vramMB != null ? `${fmtNum(r.vramMB)} Mo vérifiés` : 'mémoire non vérifiée'}${r.maxTemp ? ` · max ${r.maxTemp} °C` : ''}${r.lost ? ' · pilote planté' : ''}`, defects);
    };

    const setup = () => {
      gl = cv.getContext('webgl2', { powerPreference: 'high-performance', antialias: false, preserveDrawingBuffer: false });
      if (!gl) throw new Error('WebGL 2 indisponible (pilote graphique absent ou désactivé)');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      d.renderer = (ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER);
      d.renderer = String(d.renderer).replace(/^ANGLE \((.+)\)$/, '$1').replace(/, (Direct3D|D3D)\S*.*$/, '').replace(/ \(0x[0-9A-F]+\)/i, '');
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
      gl.useProgram(pr);
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      return { u: { res: gl.getUniformLocation(pr, 'res'), t: gl.getUniformLocation(pr, 't'), iter: gl.getUniformLocation(pr, 'iter') } };
    };

    // image de contrôle : rendue hors écran à t fixe puis relue ; elle doit être identique à chaque fois
    const probe = (u, fbo) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, 256, 256);
      gl.uniform2f(u.res, 256, 256); gl.uniform1f(u.t, 1.234); gl.uniform1i(u.iter, 1500);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const px = new Uint8Array(256 * 256 * 4); gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let h = 2166136261; for (let i = 0; i < px.length; i += 4) h = Math.imul(h ^ (px[i] | (px[i + 1] << 8) | (px[i + 2] << 16)), 16777619);
      return h >>> 0;
    };

    const vramTest = async targetMB => {
      const S = 2048, MB = 16, list = []; let errors = 0, limited = false;
      const buf = new Uint32Array(S * S);
      const fbo = gl.createFramebuffer();
      const chk = new Uint8Array(16 * 16 * 4);
      for (let k = 0; k * MB < targetMB && alive && !lost; k++) {
        const seed = Math.imul(k + 1, 2654435761) >>> 0;
        for (let i = 0; i < buf.length; i++) buf[i] = (Math.imul(i, 2246822519) ^ seed) >>> 0;
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(buf.buffer));
        if (gl.getError() !== gl.NO_ERROR) { gl.deleteTexture(tex); limited = true; break; }
        list.push({ tex, seed });
        if (k % 8 === 7) { stage(`Mémoire vidéo : ${(k + 1) * MB} / ${targetMB} Mo écrits…`); await sleep(0); }
      }
      // relecture : 4 zones par texture, comparées au motif écrit
      for (let k = 0; k < list.length && alive && !lost; k++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, list[k].tex, 0);
        for (const [x, y] of [[0, 0], [1000, 517], [2032, 2032], [(k * 97) % 2032, (k * 53) % 2032]]) {
          gl.readPixels(x, y, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, chk);
          const v = new Uint32Array(chk.buffer);
          let bad = false;
          for (let r = 0; r < 16 && !bad; r++) for (let c = 0; c < 16; c++) {
            const i = (y + r) * S + x + c;
            if (v[r * 16 + c] !== ((Math.imul(i, 2246822519) ^ list[k].seed) >>> 0)) { bad = true; break; }
          }
          if (bad) errors++;
        }
        if (k % 8 === 7) { stage(`Mémoire vidéo : relecture ${(k + 1) * MB} Mo…`); await sleep(0); }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (const x of list) gl.deleteTexture(x.tex);
      gl.deleteFramebuffer(fbo);
      return { vramMB: list.length * MB, vramErrors: errors, vramLimited: limited };
    };

    const run = async () => {
      if (running) return;
      running = true; lost = false; el.querySelector('#gp-run').disabled = true;
      const r = { checks: 0, mismatch: 0 };
      d.result = null;
      try {
        const { u } = setup();
        r.renderer = d.renderer;
        const fbt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, fbt); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 256);
        const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbt, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const ref = probe(u, fbo);
        let iter = 200, frames = 0, work = 0, lastProbe = performance.now(), lastTemp = 0;
        const t0 = performance.now(), DUR = 60000;
        let winT = t0, winF = 0;
        while (alive && !lost && performance.now() - t0 < DUR) {
          await new Promise(res => requestAnimationFrame(res));
          const now = performance.now();
          gl.viewport(0, 0, cv.width, cv.height);
          gl.uniform2f(u.res, cv.width, cv.height); gl.uniform1f(u.t, (now - t0) / 1000); gl.uniform1i(u.iter, iter);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          frames++; winF++;
          if (now - t0 > 8000) work += iter;
          if (now - winT > 1000) {
            const fps = winF * 1000 / (now - winT);
            if (now - t0 < 8000) iter = Math.max(50, Math.min(4000, Math.round(iter * Math.max(0.5, Math.min(2, fps / 30)))));    // réglage : ~30 i/s
            winT = now; winF = 0;
            r.fps = Math.round(fps * 10) / 10;
            stage(`Charge 3D : ${Math.round((now - t0) / 1000)} / 60 s · ${r.fps} i/s · ${iter} itérations`);
            paint();
          }
          if (now - lastProbe > 2000) {
            lastProbe = now; r.checks++;
            if (probe(u, fbo) !== ref) r.mismatch++;
          }
          if (now - lastTemp > 3000) {
            lastTemp = now;
            api.get('/api/thermal').then(t => { const g = gpuTemp(t); if (g && g > (r.maxTemp || 0)) r.maxTemp = Math.round(g); }).catch(() => {});
          }
          d.result = r;
        }
        const loadS = Math.max(1, (performance.now() - t0 - 8000) / 1000);
        r.score = Math.round(work * cv.width * cv.height / loadS / 1e8) / 10;
        r.fps = Math.round(frames / ((performance.now() - t0) / 1000) * 10) / 10;
        if (!lost && alive) {
          stage('Vérification de la mémoire vidéo…');
          Object.assign(r, await vramTest(+el.querySelector('#gp-vram').value));
        }
        r.lost = lost;
        gl.deleteFramebuffer(fbo); gl.deleteTexture(fbt);
        d.result = r;
        if (alive) { stage(lost ? 'Le pilote graphique a planté pendant le test.' : 'Test terminé.'); paint(); evaluate(); ctx.save(); toast(lost || r.mismatch || r.vramErrors ? 'Défaut détecté sur la carte graphique' : 'Test carte graphique terminé', lost || r.mismatch || r.vramErrors ? 'error' : 'success'); }
      } catch (e) {
        if (alive) { stage(`Test impossible : ${e.message}`); toast(`Carte graphique : ${e.message}`, 'error'); }
      } finally {
        running = false;
        if (alive) el.querySelector('#gp-run').disabled = false;
        const lx = gl && gl.getExtension('WEBGL_lose_context'); if (lx && !alive) lx.loseContext();
      }
    };

    el.querySelector('#gp-run').onclick = run;
    checklist(el.querySelector('#gp-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    paint();
    return () => { alive = false; };
  },
};
