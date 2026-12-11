// Génération du rapport (HTML imprimé en PDF par Microsoft Edge côté moteur)
import { esc } from './ui.js';
import { TESTS, STATUS, DECISIONS, decisionOf, KINDS, FORMS, COSMETIC_ITEMS, COSMETIC_STATES, cosState, computeScore, applicable, fmtDate, fmtMin, pcName, presaleItems, gpuKind, fmtGHz } from './tests.js';

const BADGE = st => `<span class="b ${(STATUS[st] || STATUS.untested).cls}">${esc((STATUS[st] || STATUS.untested).label)}</span>`;

export function reportFileName(diag, when = new Date()) {
  const clean = v => String(v || '').replace(/\(.*?\)/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  let model = clean(diag.system?.model);
  if (!model || /filled|default|system-product|^O-E-M/i.test(model)) model = clean(diag.system?.manufacturer) || 'PC';
  const sn = clean(diag.serial) || 'SANS-SN';
  const p = n => String(n).padStart(2, '0');
  return `${model}_${sn}_${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}_${p(when.getHours())}h${p(when.getMinutes())}`;
}

export function buildReport(diag, settings, previous, version = '') {
  const sc = computeScore(diag, settings);
  const sys = diag.system || {};
  const shop = settings.shop || {};
  const form = diag.formFactor || sys.formFactor || 'desktop';
  const dec = decisionOf(diag.finalDecision || sc.decision, diag.kind);
  const tech = diag.technician || '—';
  const t = id => (diag.tests || {})[id] || { status: 'untested' };
  const bat = t('battery').measures || {};
  const sto = (t('storage').measures || {}).disks || [];
  const cool = (t('cooling').details || {}).result || {};
  const chg = t('charger').details || {};
  const sec = t('security').measures || {};
  const upd = t('updates').measures || {};
  const psItems = diag.kind !== 'repair' ? presaleItems(form) : [];
  const ps = diag.presale || {};
  const therm = t('thermal').measures || {};
  const perf = t('perf').measures || {};
  const cpu = (sys.cpu || [])[0] || {};
  const logo = settings.hasLogo ? `<img class="logo" src="__DATA__/logo.png">` : `<img class="logo" src="__WWW__/img/logo-izyos.png" alt="IZYOS">`;
  const row = (k, v) => v || v === 0 ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : '';
  const ring = Math.max(0, Math.min(100, sc.score));
  const prevSc = previous ? computeScore(previous, settings) : null;

  const testRows = TESTS.filter(x => applicable(x, form)).map(x => {
    const r = t(x.id);
    return `<tr><td>${esc(x.label)}${settings.tests[x.id]?.critical ? ' <i class="crit" title="Bloquant">●</i>' : ''}</td><td>${BADGE(r.status)}</td><td>${esc(r.summary || '')}${r.notes ? `<br><em>Note : ${esc(r.notes)}</em>` : ''}</td></tr>`;
  }).join('');

  const cosItems = (COSMETIC_ITEMS[form] || []).map(([k, l]) => {
    const v = (diag.cosmetic?.items || {})[k];
    const cs = v ? COSMETIC_STATES[cosState(v.state)] : null;
    return `<tr><td>${esc(l)}</td><td>${cs ? `<span class="c ${cs.cls}">${esc(cs.label)}</span>` : '<span class="c na">Non contrôlé</span>'}</td><td>${esc(v?.note || '')}</td></tr>`;
  }).join('');
  const photos = (diag.cosmetic?.photos || []).map(p => `<figure><img src="${esc((p.url || `/data/photos/${diag.id}/${p.file}`).replace(/^\/data\//, '__DATA__/'))}"><figcaption>${esc(p.caption || '')}</figcaption></figure>`).join('');

  const compare = previous ? `
    <section class="avoid">
      <h2>Comparaison avant / après réparation</h2>
      <p class="sub">Diagnostic précédent : ${esc(fmtDate(previous.completedAt || previous.createdAt))} — technicien ${esc(previous.technician || '—')} — réf. ${esc(previous.id)}</p>
      <table class="grid"><thead><tr><th>Test</th><th>Avant</th><th>Après</th><th>Évolution</th></tr></thead><tbody>
      <tr class="tot"><td>Score global</td><td><b>${prevSc.score}/100</b></td><td><b>${sc.score}/100</b></td><td>${sc.score - prevSc.score >= 0 ? '▲ +' : '▼ '}${sc.score - prevSc.score} pts</td></tr>
      ${TESTS.filter(x => applicable(x, form)).map(x => {
        const a = (previous.tests || {})[x.id]?.status || 'untested', b = t(x.id).status || 'untested';
        const R = { fail: 0, warn: 1, untested: -1, na: -1, ok: 2 };
        const evo = a === b ? '=' : (R[b] > R[a] && R[a] >= 0) ? '<span class="up">Amélioré</span>' : (R[b] < R[a] && R[b] >= 0) ? '<span class="down">Dégradé</span>' : 'Modifié';
        return `<tr><td>${esc(x.label)}</td><td>${BADGE(a)}</td><td>${BADGE(b)}</td><td>${evo}</td></tr>`;
      }).join('')}
      ${previous.tests?.battery?.measures?.healthPct != null && bat.healthPct != null ? `<tr><td>Santé batterie</td><td>${previous.tests.battery.measures.healthPct} %</td><td>${bat.healthPct} %</td><td></td></tr>` : ''}
      </tbody></table>
    </section>` : '';

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Rapport ${esc(diag.id)}</title>
<style>
@font-face{font-family:Montserrat;src:url(__WWW__/fonts/montserrat-latin-400-normal.woff2) format('woff2');font-weight:400}
@font-face{font-family:Montserrat;src:url(__WWW__/fonts/montserrat-latin-600-normal.woff2) format('woff2');font-weight:600}
@font-face{font-family:Montserrat;src:url(__WWW__/fonts/montserrat-latin-800-normal.woff2) format('woff2');font-weight:800}
@page{size:A4;margin:12mm 12mm 14mm}
*{box-sizing:border-box}
body{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-size:9pt;color:#1b2537;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #00B0F0;padding-bottom:8px;margin-bottom:10px}
.logo{max-height:46px;max-width:180px}
.wordmark{font-weight:800;font-size:24pt;color:#002060;letter-spacing:2px;line-height:1}.wordmark small{display:block;font-size:6.5pt;letter-spacing:4px;color:#00B0F0}
.shop{text-align:right;font-size:7.5pt;color:#475569;line-height:1.45}
h1{font-size:15pt;color:#002060;margin:0 0 2px}
h2{font-size:10.5pt;color:#002060;margin:14px 0 6px;padding-bottom:3px;border-bottom:1px solid #cfe9f6;text-transform:uppercase;letter-spacing:.5px}
.sub{color:#64748b;font-size:8pt;margin:0 0 6px}
.top{display:grid;grid-template-columns:1fr 170px;gap:12px;align-items:stretch}
.meta td,.meta th{padding:2px 6px 2px 0;text-align:left;font-size:8.5pt}.meta th{color:#64748b;font-weight:400;width:120px}
.score{border-radius:10px;background:#002060;color:#fff;text-align:center;padding:10px}
.score .n{font-size:30pt;font-weight:800;line-height:1}.score .n small{font-size:11pt;opacity:.7}
.score .g{margin-top:6px;font-size:8pt;opacity:.9}.score .g b{display:inline-block;background:#00B0F0;border-radius:6px;padding:2px 8px;font-size:12pt;margin-left:4px}
.bar{height:6px;border-radius:3px;background:rgba(255,255,255,.2);margin:8px 0 2px}.bar i{display:block;height:100%;border-radius:3px;background:#00B0F0}
.decision{margin:10px 0 4px;padding:10px 14px;border-radius:8px;font-weight:800;font-size:12pt;letter-spacing:.5px;color:#fff}
.decision.ok{background:#16a34a}.decision.warn{background:#ea8c00}.decision.fail{background:#dc2626}.decision.untested{background:#64748b}
.blk{font-size:8pt;color:#b91c1c;margin:2px 0}
table{border-collapse:collapse;width:100%}
table.grid th,table.grid td{border-bottom:1px solid #e5edf3;padding:4px 6px;text-align:left;vertical-align:top}
table.grid thead th{background:#eaf7fd;color:#002060;font-weight:600;font-size:8pt}
table.grid td:first-child{font-weight:600;white-space:nowrap}
table.spec th{width:28%;text-align:left;color:#64748b;font-weight:400;padding:3px 6px;border-bottom:1px solid #eef2f6}
table.spec td{padding:3px 6px;border-bottom:1px solid #eef2f6}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.b{display:inline-block;padding:1px 7px;border-radius:10px;font-size:7.5pt;font-weight:600;white-space:nowrap}
.b.ok{background:#dcfce7;color:#166534}.b.warn{background:#ffedd5;color:#9a3412}.b.fail{background:#fee2e2;color:#991b1b}.b.untested,.b.na,.b.running{background:#e5e7eb;color:#4b5563}
.c{font-size:8pt;font-weight:600}.c.ok{color:#166534}.c.light{color:#0e7490}.c.warn{color:#9a3412}.c.fail{color:#991b1b}.c.na{color:#6b7280;font-weight:400}
.crit{color:#dc2626;font-style:normal;font-size:7pt}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:4px 0}
.kpi{border:1px solid #dbeef8;border-radius:8px;padding:6px 8px}.kpi span{display:block;font-size:7pt;color:#64748b;text-transform:uppercase}.kpi b{font-size:12pt;color:#002060}
ul.def{margin:0;padding-left:16px}ul.def li{margin:2px 0}ul.def .f{color:#991b1b}ul.def .w{color:#9a3412}
.photos{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.photos figure{margin:0}.photos img{width:100%;height:95px;object-fit:cover;border-radius:4px;border:1px solid #e5e7eb}.photos figcaption{font-size:7pt;color:#64748b}
.sign{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:14px}.sign div{border:1px solid #cbd5e1;border-radius:8px;height:70px;padding:6px;font-size:8pt;color:#64748b}
.up{color:#166534;font-weight:600}.down{color:#991b1b;font-weight:600}
tr.tot td{background:#f1f9fe}
.avoid{break-inside:avoid}
footer{margin-top:14px;font-size:7pt;color:#94a3b8;text-align:center;border-top:1px solid #e5e7eb;padding-top:4px}
</style></head><body>
<header>${logo}<div class="shop"><b>${esc(shop.legal || shop.name)}</b><br>${esc(shop.address)}<br>${esc(shop.phone)} · ${esc(shop.email)} · ${esc(shop.web)}${shop.siret ? `<br>SIRET ${esc(shop.siret)}` : ''}</div></header>

<div class="top">
  <div>
    <h1>Rapport de diagnostic</h1>
    <p class="sub">${diag.kind === 'test' ? 'TEST DE L\'APPLICATION — rapport sans valeur' : diag.kind === 'repair' ? (diag.phase === 'after_repair' ? 'Réparation client — contrôle après intervention' : 'Réparation client — diagnostic à réception') : (diag.phase === 'after_repair' ? 'Reconditionnement — contrôle après réparation' : 'Diagnostic de reconditionnement')} · N° ${esc(diag.id)}</p>
    <table class="meta">
      ${row('Date', fmtDate(diag.completedAt || diag.updatedAt || diag.createdAt))}
      ${row('Technicien', tech)}
      ${diag.kind === 'repair' ? `${row('Client', diag.customer?.name)}${row('Fiche d\'intervention', diag.ref)}${row('Panne signalée', diag.issue)}` : row('Référence interne', diag.ref)}
      ${row('Appareil', pcName(sys.manufacturer, sys.model))}
      ${row('N° de série', diag.serial)}
      ${row('Type', FORMS[form])}
    </table>
  </div>
  <div class="score"><div class="n">${sc.score}<small>/100</small></div><div class="bar"><i style="width:${ring}%"></i></div>
    <div class="g">Couverture des tests ${sc.coverage} %</div>
    </div>
</div>
<div class="decision ${dec.cls}">DÉCISION : ${esc(dec.label)}</div>
${sc.blockers.map(b => `<div class="blk">⛔ ${esc(b)}</div>`).join('')}
${sc.missing.length ? `<div class="blk">⚠ Tests obligatoires non réalisés : ${esc(sc.missing.join(', '))}</div>` : ''}
${diag.decisionNote ? `<p><b>Commentaire :</b> ${esc(diag.decisionNote)}</p>` : ''}

<h2>Identification du PC</h2>
<div class="cols">
<table class="spec">
  ${row('Fabricant', sys.manufacturer)}${row('Modèle', sys.model)}${row('N° de série', diag.serial)}${row('Processeur', cpu.name ? `${cpu.name} (${cpu.cores} cœurs / ${cpu.threads} threads, base ${fmtGHz(cpu.maxMHz)}${sys.cpuPeakMHz ? `, max mesurée ${fmtGHz(sys.cpuPeakMHz)}` : ''})` : '')}
  ${row('Mémoire vive', sys.ram ? `${sys.ram.totalGB} Go — ${(sys.ram.modules || []).map(m => `${m.sizeGB} Go ${m.type} ${m.configuredSpeed || m.speed || ''} MHz`).join(' + ')}${sys.ram.slots ? ` (${(sys.ram.modules || []).length}/${sys.ram.slots} emplacements)` : ''}` : '')}
  ${row('Graphique', (sys.gpu || []).map(g => { const k = gpuKind(g, form).label; return `${g.name}${[k, g.vramMB ? (g.vramMB >= 1024 ? Math.round(g.vramMB / 1024) + ' Go' : g.vramMB + ' Mo') : ''].filter(Boolean).length ? ` (${[k, g.vramMB ? (g.vramMB >= 1024 ? Math.round(g.vramMB / 1024) + ' Go' : g.vramMB + ' Mo') : ''].filter(Boolean).join(', ')})` : ''}`; }).join(' · '))}
</table>
<table class="spec">
  ${row('Stockage', (sys.disks || []).map(d => `${d.model} — ${d.sizeGB} Go ${d.mediaType || ''} ${d.bus || ''}`).join(' · '))}
  ${row('Système', sys.os ? `${sys.os.caption} ${sys.os.displayVersion || ''} (build ${sys.os.build}, ${sys.os.arch})` : '')}
  ${row('BIOS', sys.bios ? `${sys.bios.manufacturer} ${sys.bios.version} (${sys.bios.date})` : '')}
  ${row('Carte mère', sys.board ? `${sys.board.manufacturer} ${sys.board.product}` : '')}
  ${row('TPM / Secure Boot', `${sys.tpm || 'Absent'} / ${sys.secureBoot || '—'}`)}
</table>
</div>

<h2>Mesures clés</h2>
<div class="kpis">
  <div class="kpi"><span>Santé batterie</span><b>${bat.healthPct != null ? bat.healthPct + ' %' : form === 'laptop' ? '—' : 'N/A'}</b></div>
  <div class="kpi"><span>Cycles / autonomie</span><b>${bat.cycles ?? '—'} / ${bat.autonomyMin ? fmtMin(bat.autonomyMin) : '—'}</b></div>
  <div class="kpi"><span>Santé SSD/HDD</span><b>${sto.map(d => d.lifePct != null ? d.lifePct + ' %' : (d.health || '—')).join(' / ') || '—'}</b></div>
  <div class="kpi"><span>Temp. repos / charge</span><b>${therm.maxC ?? '—'} / ${cool.maxC ?? '—'} °C</b></div>
</div>
${bat.designMWh ? `<p class="sub">Batterie : capacité d'origine ${bat.designMWh.toLocaleString('fr-FR')} mWh · capacité actuelle ${bat.fullMWh.toLocaleString('fr-FR')} mWh · ${bat.cycles ?? '?'} cycles · autonomie estimée ${fmtMin(bat.autonomyMin)} (${esc(bat.autonomySource || '')})</p>` : ''}
${sto.length ? `<p class="sub">Stockage : ${sto.map(d => `${esc(d.model)} ${d.sizeGB} Go — état ${esc(d.health || '?')}${d.lifePct != null ? `, durée de vie restante ${d.lifePct} %` : ''}${d.hours != null ? `, ${d.hours.toLocaleString('fr-FR')} h de fonctionnement` : ''}${d.cycles ? `, ${d.cycles.toLocaleString('fr-FR')} démarrages` : ''}${d.writtenTB ? `, ${String(d.writtenTB).replace('.', ',')} To écrits` : ''}${d.temp != null ? `, ${d.temp} °C` : ''}`).join(' · ')}</p>` : ''}
${perf.diskRead != null || perf.cpuSingle ? `<p class="sub">Performances : ${esc(t('perf').summary || '')}</p>` : ''}
${chg.steps ? `<p class="sub">Chargeur : ${['ac', 'unplug', 'replug', 'charge'].filter(k => chg.steps[k]).length}/4 étapes validées (secteur, batterie, retour secteur, charge)${chg.maxChargeW ? ` · charge mesurée jusqu'à ${chg.maxChargeW} W` : ''}</p>` : ''}
${sec.vendor != null ? `<p class="sub">Sécurité : mot de passe BIOS ${sec.biosPassword?.state === 'set' ? 'présent' : sec.biosPassword?.state === 'none' ? 'aucun' : 'non vérifiable'} · antivol ${sec.antitheft?.state === 'on' ? 'ACTIF' : sec.antitheft?.state === 'off' ? 'désactivé' : 'non vérifiable'} · ${sec.autopilot?.assigned || sec.mdm?.enrolled || sec.join?.azure || sec.join?.domain ? 'rattaché à une entreprise' : 'aucun rattachement entreprise'} · Secure Boot ${({ on: 'actif', off: 'désactivé', legacy: 'Legacy' })[sec.secureBoot] || '?'} · TPM ${esc(sec.tpm || 'absent')}</p>` : ''}
${upd.build ? `<p class="sub">Windows : ${esc(t('updates').summary || '')}</p>` : ''}
${cool.maxC != null || cool.gpuMaxC != null ? `<p class="sub">Test de charge ${cool.duration || ''} s : ${cool.maxC != null ? `CPU ${cool.startC ?? '?'} → ${cool.maxC} °C${cool.avgC != null ? ` (moyenne ${cool.avgC} °C)` : ''}` : 'température CPU non exposée'}${cool.gpuMaxC != null ? `, GPU max ${cool.gpuMaxC} °C${cool.gpuAvgC != null ? ` (moyenne ${cool.gpuAvgC} °C)` : ''}` : ''}${cool.throttle != null ? `, variation de performance ${cool.throttle > 0 ? '−' : '+'}${Math.abs(cool.throttle)} %` : ''}${cool.fanMax ? `, ventilateur ${cool.fanMin} → ${cool.fanMax} tr/min` : ''}${cool.recovery != null ? `, refroidissement ${cool.coolFromC} → ${cool.coolToC} °C en 30 s (${cool.recovery} % de l'écart rattrapé)` : ''}${cool.batAvgW != null ? `, batterie ${cool.batAvgW} W sous charge${cool.autonomyMin != null ? ` (autonomie ≈ ${cool.autonomyMin} min en usage intensif)` : ''}` : ''}</p>` : ''}

<h2>Résultats des tests</h2>
<table class="grid"><thead><tr><th>Test</th><th>Résultat</th><th>Détail</th></tr></thead><tbody>${testRows}</tbody></table>
<p class="sub"><i class="crit">●</i> test bloquant : une panne empêche la validation, quel que soit le score.</p>

<section class="avoid">
<h2>Défauts détectés (${sc.defects.length})</h2>
${sc.defects.length ? `<ul class="def">${sc.defects.map(d => `<li class="${d.status === 'fail' ? 'f' : 'w'}"><b>${esc(d.test)}</b> — ${esc(d.text)}${d.critical ? ' <b>(bloquant)</b>' : ''}</li>`).join('')}</ul>` : '<p>Aucun défaut détecté.</p>'}
</section>

<section class="avoid">
<h2>État du matériel</h2>
${sc.cosmetic ? `<p class="sub">${esc(sc.cosmetic.text)}</p>` : ''}
<table class="grid"><thead><tr><th>Élément</th><th>État</th><th>Remarque</th></tr></thead><tbody>${cosItems}</tbody></table>
</section>
${photos ? `<section><h2>Photos</h2><div class="photos">${photos}</div></section>` : ''}
${compare}
${psItems.length && Object.keys(ps).length ? `<section class="avoid"><h2>Préparation à la vente (${psItems.filter(x => ps[x.key]).length}/${psItems.length})</h2>
<table class="grid"><tbody>${psItems.map(x => `<tr><td>${esc(x.label)}</td><td>${ps[x.key] === 'done' ? '✓ Fait' : ps[x.key] === 'na' ? 'N/A' : '— à faire'}</td></tr>`).join('')}</tbody></table></section>` : ''}
${diag.notes ? `<h2>Observations du technicien</h2><p>${esc(diag.notes).replace(/\n/g, '<br>')}</p>` : ''}

<section class="avoid">
<div class="sign"><div>Technicien : <b>${esc(tech)}</b><br>Date : ${esc(fmtDate(diag.completedAt || diag.updatedAt))}<br>Signature :</div><div>Validation responsable :<br><br>Signature :</div></div>
</section>
<footer>${esc(shop.name)} — ${esc(shop.slogan || '')} — Rapport généré automatiquement par IZYOS Diagnostic ${esc(version)} le ${esc(new Date().toLocaleString('fr-FR'))}</footer>
</body></html>`;
}
