// Test des ports : détection réelle des branchements USB-A / USB-C, sortie vidéo, Ethernet
import { api, checklist, checklistResult, esc, toast, pollJob } from '../ui.js';
import { PLATFORM } from '../tests.js';

const VIDEO = [['hdmi', 'HDMI', /HDMI/i], ['dp', 'DisplayPort / USB-C vidéo', /DisplayPort/i], ['vga', 'VGA', /VGA/i], ['dvi', 'DVI', /DVI/i]];
const ITEMS = [
  { key: 'power', label: 'Connecteur d\'alimentation : charge sans faux contact', defect: 'Connecteur d\'alimentation défectueux', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'sd', label: 'Lecteur de cartes SD', defect: 'Lecteur de cartes défectueux', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'optical', label: 'Lecteur optique (DVD)', defect: 'Lecteur optique défectueux', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'frontaudio', label: 'Prises audio façade / arrière', defect: 'Prises audio défectueuses', opts: ['ok', 'warn', 'fail', 'na'] },
];
const NEXT = { untested: 'ok', ok: 'fail', fail: 'na', na: 'untested' };
const ICON = { untested: '○', ok: '✓', fail: '✗', na: '–' };

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    const lap = ctx.form === 'laptop';
    d.usba = d.usba || { count: lap ? 2 : 6, slots: [] };
    d.usbc = d.usbc || { count: lap ? 1 : 0, slots: [] };
    d.video = d.video || { hdmi: 'untested', dp: 'na', vga: 'na', dvi: 'na', detected: [] };
    d.ethernet = d.ethernet || { status: 'untested', speed: '' };
    d.checks = d.checks || {};
    let poll = 0, active = null, prevIds = null, prevDisp = null, armed = true;

    el.innerHTML = `
      <div class="ck-all"><button class="btn ghost small" id="pt-allok" title="Met « OK » sur tous les ports pas encore testés (USB, vidéo, Ethernet) ; ceux marqués défectueux ou absents sont conservés">✓ Tous les ports OK</button></div>
      <div class="grid2">
        <div class="card">
          <h4>Ports USB</h4>
          <p class="muted">Cliquez sur <b>Détecter</b>, puis branchez une clé USB successivement dans <b>chaque port</b> (débranchez-la entre deux). Chaque branchement détecté valide le port suivant. Cliquez sur un port pour changer son état à la main.</p>
          <div id="usb-a"></div><div id="usb-c"></div>
        </div>
        <div class="card">
          <h4>Sortie vidéo</h4>
          <p class="muted">Branchez un écran externe : le type de connexion est identifié automatiquement.</p>
          <div id="vid"></div>
          <h4>Ethernet (RJ45)</h4>
          <div id="eth"></div>
        </div>
      </div>
      ${PLATFORM !== 'linux' ? `<div class="card">
        <h4>Vitesse réelle des ports USB</h4>
        <p class="muted">Avec une <b>clé USB 3</b> de test branchée dans le port à mesurer : écriture puis lecture d'un fichier de 256 Mo, supprimé ensuite. Un port USB 3 lit au-delà de 40 Mo/s, un port USB 2 plafonne vers 35 Mo/s.</p>
        <div class="row gap wrap">
          <label class="small">Clé <select id="us-vol"><option value="">Recherche…</option></select></label>
          <label class="small">Port <select id="us-port"></select></label>
          <button class="btn" id="us-ref">↻</button>
          <button class="btn primary" id="us-run">⏱ Mesurer</button>
        </div>
        <div id="us-res" class="small"></div>
      </div>` : ''}
      <div class="card"><h4>Autres connectiques</h4><div id="pt-ck"></div></div>`;

    const usbBlock = (key, title) => {
      const p = d[key];
      p.slots = Array.from({ length: p.count }, (_, i) => p.slots[i] || { status: 'untested', device: '' });
      return `<div class="port-block">
        <div class="row between wrap"><b>${title}</b>
          <label class="small">Nombre de ports <input type="number" min="0" max="12" value="${p.count}" data-count="${key}" class="num"></label>
          <button class="btn ${active === key ? 'danger' : ''}" data-detect="${key}" ${p.count ? '' : 'disabled'}>${active === key ? '■ Arrêter' : '🔍 Détecter'}</button></div>
        <div class="slots">${p.slots.map((s, i) => `<button class="slot ${s.status} ${active === key && p.slots.findIndex(x => x.status === 'untested') === i ? 'next' : ''}" data-slot="${key}:${i}" title="${esc(s.device)}">
          <span>${ICON[s.status]}</span> Port ${i + 1}<small>${esc(s.device || (active === key && p.slots.findIndex(x => x.status === 'untested') === i ? 'Branchez…' : ''))}</small></button>`).join('') || '<span class="muted small">Aucun port de ce type</span>'}</div></div>`;
    };
    d.usbSpeed = d.usbSpeed || [];
    const drawSpeed = () => {
      const ps = el.querySelector('#us-port'); if (!ps) return;
      const cur = ps.value;
      ps.innerHTML = [...d.usba.slots.map((_, i) => `USB-A port ${i + 1}`), ...d.usbc.slots.map((_, i) => `USB-C port ${i + 1}`)].map(x => `<option>${x}</option>`).join('');
      if (cur) ps.value = cur;
      el.querySelector('#us-res').innerHTML = d.usbSpeed.length ? `<table class="tbl small"><tr><th>Port</th><th>Écriture</th><th>Lecture</th><th>Vitesse</th></tr>${d.usbSpeed.map(x => `<tr><td>${esc(x.port)}</td><td>${x.writeMBs ?? '—'} Mo/s</td><td>${x.readMBs ?? '—'} Mo/s</td><td class="${x.usb3 ? 'txt-ok' : 'txt-warn'}">${x.usb3 ? 'USB 3' : 'USB 2'}</td></tr>`).join('')}</table>` : '';
    };
    const loadVols = async () => {
      const vs = el.querySelector('#us-vol'); if (!vs) return;
      try {
        const r = await api.get('/api/usbvolumes');
        vs.innerHTML = (r.volumes || []).map(v => `<option value="${esc(v.letter)}">${esc(v.letter)} ${esc(v.label || '')}${v.sizeGB ? ` (${v.sizeGB} Go)` : ''}</option>`).join('') || '<option value="">Aucune clé USB détectée</option>';
      } catch { vs.innerHTML = '<option value="">Indisponible</option>'; }
    };
    const runSpeed = async () => {
      const vol = el.querySelector('#us-vol').value, port = el.querySelector('#us-port').value;
      if (!vol) return toast('Branchez une clé USB puis cliquez sur ↻', 'error');
      const b = el.querySelector('#us-run'); b.disabled = true; b.textContent = 'Mesure…';
      try {
        const { job } = await api.post(`/api/usbspeed?target=${encodeURIComponent(vol)}`);
        const r = await pollJob(job, { every: 1000, timeoutS: 180, onTick: st => (b.textContent = st.stage === 'read' ? 'Lecture…' : 'Écriture…') });
        if (r.readMBs == null) throw new Error(r.raw || r.error || 'mesure impossible (clé protégée ou pleine ?)');
        d.usbSpeed = d.usbSpeed.filter(x => x.port !== port).concat({ port, readMBs: r.readMBs, writeMBs: r.writeMBs, usb3: r.readMBs > 40 });
        drawSpeed(); evaluate(); ctx.save();
        toast(`${port} : lecture ${r.readMBs} Mo/s (${r.readMBs > 40 ? 'USB 3' : 'USB 2'})`, 'success');
      } catch (e) { toast(`Mesure USB : ${e.message}`, 'error'); }
      b.disabled = false; b.textContent = '⏱ Mesurer';
    };
    const draw = () => {
      drawSpeed();
      el.querySelector('#usb-a').innerHTML = usbBlock('usba', 'USB-A');
      el.querySelector('#usb-c').innerHTML = usbBlock('usbc', 'USB-C / Thunderbolt');
      el.querySelector('#vid').innerHTML = `<div class="slots">${VIDEO.map(([k, l]) => `<button class="slot ${d.video[k]}" data-vid="${k}"><span>${ICON[d.video[k]]}</span> ${l}</button>`).join('')}</div>
        <button class="btn ${active === 'video' ? 'danger' : ''}" data-detect="video">${active === 'video' ? '■ Arrêter' : '🔍 Détecter un écran externe'}</button>
        <div class="small muted">${d.video.detected.length ? `Détecté : ${d.video.detected.map(esc).join(' · ')}` : ''}</div>`;
      el.querySelector('#eth').innerHTML = `<div class="slots"><button class="slot ${d.ethernet.status}" data-eth="1"><span>${ICON[d.ethernet.status]}</span> Port Ethernet<small>${esc(d.ethernet.speed || '')}</small></button></div>
        <button class="btn ${active === 'eth' ? 'danger' : ''}" data-detect="eth">${active === 'eth' ? '■ Arrêter' : '🔍 Détecter le câble'}</button>`;
    };
    const evaluate = () => {
      const all = [...d.usba.slots.map((s, i) => ['USB-A port ' + (i + 1), s.status]), ...d.usbc.slots.map((s, i) => ['USB-C port ' + (i + 1), s.status]),
        ...VIDEO.map(([k, l]) => [l, d.video[k]]), ['Ethernet', d.ethernet.status]];
      const ck = checklistResult(ITEMS, d.checks);
      const fails = all.filter(x => x[1] === 'fail'), unt = all.filter(x => x[1] === 'untested'), oks = all.filter(x => x[1] === 'ok');
      if (!oks.length && !fails.length && !ck.status) return;
      const defects = fails.map(x => ({ text: `${x[0]} défectueux` })).concat(ck.defects);
      if (unt.length) defects.push({ text: `Non testé(s) : ${unt.map(x => x[0]).join(', ')}` });
      const st = fails.length || ck.status === 'fail' ? 'fail' : (unt.length || ck.status === 'warn') ? 'warn' : 'ok';
      const sp = d.usbSpeed.length ? ` · vitesse : ${d.usbSpeed.map(x => `${x.port} ${x.usb3 ? 'USB 3' : 'USB 2'} (${x.readMBs} Mo/s)`).join(', ')}` : '';
      ctx.suggest(st, `${oks.length} port(s) OK · ${fails.length} défectueux · ${unt.length} non testé(s)${sp}`, defects);
    };
    const stopPoll = () => { clearInterval(poll); poll = 0; active = null; prevIds = null; prevDisp = null; armed = true; };
    const startPoll = key => {
      stopPoll(); active = key; draw();
      let busy = false;
      const tick = async () => {
        if (busy) return; // une seule interrogation à la fois
        busy = true;
        try {
          if (key === 'usba' || key === 'usbc') {
            const r = await api.get('/api/usb');
            const ids = new Set(r.devices.map(x => x.id));
            if (prevIds) {
              const added = r.devices.filter(x => !prevIds.has(x.id));
              if ([...prevIds].some(id => !ids.has(id))) armed = true;
              if (added.length && armed) {
                armed = false;
                const p = d[key]; const i = p.slots.findIndex(s => s.status === 'untested');
                if (i >= 0) {
                  const best = added.find(x => /USBSTOR|Disk|Mass|Stockage/i.test(x.id + x.name)) || added[0];
                  p.slots[i] = { status: 'ok', device: best.name || best.id };
                  toast(`Port ${i + 1} : ${best.name || 'périphérique'} détecté`, 'success', 2000);
                  if (p.slots.every(s => s.status !== 'untested')) stopPoll();
                  draw(); evaluate(); ctx.save();
                }
              }
            }
            prevIds = ids;
          } else if (key === 'video') {
            const r = await api.get('/api/displays');
            const ext = r.displays.filter(x => !x.internal);
            const sig = ext.map(x => x.instance).join('|');
            if (ext.length && sig !== prevDisp) { // écran déjà branché ou nouveau branchement
              for (const x of ext) {
                const m = VIDEO.find(([, , re]) => re.test(x.connection));
                const lbl = `${x.connection}${x.name ? ` (${x.name})` : ''}`;
                if (!d.video.detected.includes(lbl)) d.video.detected.push(lbl);
                if (m) d.video[m[0]] = 'ok';
              }
              toast(`Écran externe détecté : ${ext.map(x => x.connection).join(', ')}`, 'success');
              draw(); evaluate(); ctx.save();
            }
            prevDisp = sig;
          } else if (key === 'eth') {
            const r = await api.get('/api/ethernet');
            const c = r.adapters.find(a => a.media === 'Connected' || a.status === 'Up');
            if (!r.adapters.length) { toast('Aucune carte Ethernet détectée', 'error'); d.ethernet = { status: ctx.form === 'laptop' ? 'na' : 'fail', speed: 'Absente' }; stopPoll(); draw(); evaluate(); ctx.save(); return; }
            if (c) { d.ethernet = { status: 'ok', speed: `${c.speed} — ${c.description}` }; toast(`Câble détecté : ${c.speed}`, 'success'); stopPoll(); draw(); evaluate(); ctx.save(); }
          }
        } catch (e) { /* moteur occupé, on réessaie */ }
        finally { busy = false; }
      };
      tick(); poll = setInterval(tick, 1500);
    };

    el.addEventListener('click', e => {
      if (e.target.closest('#pt-allok')) {
        for (const k of ['usba', 'usbc']) d[k].slots.forEach(sl => { if (sl.status === 'untested') sl.status = 'ok'; });
        for (const [k] of VIDEO) if (d.video[k] === 'untested') d.video[k] = 'ok';
        if (d.ethernet.status === 'untested') d.ethernet.status = 'ok';
        draw(); evaluate(); ctx.save(); return;
      }
      const det = e.target.closest('[data-detect]');
      if (det) { if (active === det.dataset.detect) { stopPoll(); draw(); } else startPoll(det.dataset.detect); return; }
      const sl = e.target.closest('[data-slot]');
      if (sl) { const [k, i] = sl.dataset.slot.split(':'); const s = d[k].slots[+i]; s.status = NEXT[s.status]; if (s.status === 'untested') s.device = ''; draw(); evaluate(); ctx.save(); return; }
      const vd = e.target.closest('[data-vid]');
      if (vd) { d.video[vd.dataset.vid] = NEXT[d.video[vd.dataset.vid]]; draw(); evaluate(); ctx.save(); return; }
      if (e.target.closest('[data-eth]')) { d.ethernet.status = NEXT[d.ethernet.status]; draw(); evaluate(); ctx.save(); }
    });
    el.addEventListener('change', e => {
      const c = e.target.closest('[data-count]'); if (!c) return;
      d[c.dataset.count].count = Math.max(0, Math.min(12, +c.value || 0)); draw(); evaluate(); ctx.save();
    });
    checklist(el.querySelector('#pt-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });
    draw();
    if (el.querySelector('#us-run')) { el.querySelector('#us-run').onclick = runSpeed; el.querySelector('#us-ref').onclick = loadVols; loadVols(); }
    return stopPoll;
  },
};
