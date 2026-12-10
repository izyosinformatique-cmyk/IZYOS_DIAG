// Contrôle esthétique : état de chaque élément (Bon / Usé / Abîmé), remarques, photos
import { api, esc, toast } from '../ui.js';
import { COSMETIC_ITEMS, COSMETIC_STATES, cosState, cosmeticSummary } from '../tests.js';

async function compress(file, max = 1600) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}

export default {
  render(el, ctx) {
    const c = ctx.diag.cosmetic = ctx.diag.cosmetic || {};
    c.items = c.items || {};
    c.photos = c.photos || [];
    const items = COSMETIC_ITEMS[ctx.form] || COSMETIC_ITEMS.desktop;

    el.innerHTML = `
      <div class="card">
        <div class="row between wrap"><h4>État du matériel</h4><button class="btn ghost" id="cs-allok">Tout « Bon »</button></div>
        <table class="tbl cos">
          <thead><tr><th>Élément</th>${Object.values(COSMETIC_STATES).map(v => `<th>${v.label}</th>`).join('')}<th>Remarque</th></tr></thead>
          <tbody>${items.map(([k, l]) => `<tr data-k="${k}"><td>${esc(l)}</td>${Object.entries(COSMETIC_STATES).map(([s, v]) => `<td><button class="cs ${v.cls}" data-s="${s}" title="${v.label}"></button></td>`).join('')}<td><input class="cs-note" placeholder="ex. rayure 2 cm capot" value="${esc((c.items[k] || {}).note || '')}"></td></tr>`).join('')}</tbody>
        </table>
        <p class="muted small" id="cs-sum"></p>
      </div>
      <div class="card">
        <h4>Photos</h4>
        <div class="row gap wrap">
          <label class="btn primary">📁 Ajouter des photos<input type="file" accept="image/*" multiple id="cs-file" hidden></label>
          <span class="muted small">Depuis une clé, le réseau ou un smartphone synchronisé. Elles figureront dans le rapport.</span>
        </div>
        <div class="photos" id="cs-photos"></div>
      </div>`;

    const paint = () => {
      el.querySelectorAll('tr[data-k]').forEach(tr => {
        const st = cosState((c.items[tr.dataset.k] || {}).state);
        tr.querySelectorAll('button.cs').forEach(b => b.classList.toggle('on', b.dataset.s === st));
      });
      const sm = cosmeticSummary(c.items);
      el.querySelector('#cs-sum').textContent = `${sm ? sm.total : 0}/${items.length} éléments contrôlés${sm ? ` · ${sm.text}` : ''}`;
      el.querySelector('#cs-photos').innerHTML = c.photos.map((p, i) => `<figure><img src="${esc(p.url)}"><input data-cap="${i}" value="${esc(p.caption || '')}" placeholder="Légende"><button class="x" data-del="${i}" title="Supprimer">✕</button></figure>`).join('');
    };
    el.addEventListener('click', e => {
      const b = e.target.closest('button.cs');
      if (b) { const k = b.closest('tr').dataset.k; c.items[k] = { ...(c.items[k] || {}), state: b.dataset.s }; paint(); ctx.save(); return; }
      const del = e.target.closest('[data-del]');
      if (del) {
        const p = c.photos[+del.dataset.del];
        c.photos.splice(+del.dataset.del, 1);
        api.post(`/api/photo?id=${ctx.diag.id}&delete=1&name=${encodeURIComponent(p.file)}`).catch(() => {});
        paint(); ctx.save(); return;
      }
      if (e.target.id === 'cs-allok') { items.forEach(([k]) => { c.items[k] = { ...(c.items[k] || {}), state: 'ok' }; }); paint(); ctx.save(); }
    });
    el.addEventListener('input', e => {
      if (e.target.classList.contains('cs-note')) { const k = e.target.closest('tr').dataset.k; c.items[k] = { ...(c.items[k] || {}), note: e.target.value }; ctx.save(); }
      if (e.target.dataset.cap != null) { c.photos[+e.target.dataset.cap].caption = e.target.value; ctx.save(); }
    });
    el.querySelector('#cs-file').onchange = async e => {
      for (const f of e.target.files) {
        try {
          const blob = await compress(f);
          const r = await api.post(`/api/photo?id=${ctx.diag.id}`, blob, 'image/jpeg');
          c.photos.push({ file: r.file, url: r.url, caption: '' });
          paint(); ctx.save();
        } catch (err) { toast(`Photo « ${f.name} » : ${err.message}`, 'error'); }
      }
      e.target.value = '';
    };
    paint();
    return () => {};
  },
};
