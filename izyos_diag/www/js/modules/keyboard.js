// Test clavier : clavier virtuel AZERTY / QWERTY, touches spéciales, rebonds, rétroéclairage
import { checklist, checklistResult, esc } from '../ui.js';
import { PLATFORM } from '../tests.js';

const U = 1;
const ROWS = {
  azerty: [
    [['Escape', U], ['F1', U], ['F2', U], ['F3', U], ['F4', U], ['F5', U], ['F6', U], ['F7', U], ['F8', U], ['F9', U], ['F10', U], ['F11', U], ['F12', U], ['PrintScreen', U], ['Delete', U]],
    [['Backquote', U], ['Digit1', U], ['Digit2', U], ['Digit3', U], ['Digit4', U], ['Digit5', U], ['Digit6', U], ['Digit7', U], ['Digit8', U], ['Digit9', U], ['Digit0', U], ['Minus', U], ['Equal', U], ['Backspace', 2]],
    [['Tab', 1.5], ['KeyQ', U], ['KeyW', U], ['KeyE', U], ['KeyR', U], ['KeyT', U], ['KeyY', U], ['KeyU', U], ['KeyI', U], ['KeyO', U], ['KeyP', U], ['BracketLeft', U], ['BracketRight', U], ['Enter', 1.5]],
    [['CapsLock', 1.75], ['KeyA', U], ['KeyS', U], ['KeyD', U], ['KeyF', U], ['KeyG', U], ['KeyH', U], ['KeyJ', U], ['KeyK', U], ['KeyL', U], ['Semicolon', U], ['Quote', U], ['Backslash', 1.25]],
    [['ShiftLeft', 1.25], ['IntlBackslash', U], ['KeyZ', U], ['KeyX', U], ['KeyC', U], ['KeyV', U], ['KeyB', U], ['KeyN', U], ['KeyM', U], ['Comma', U], ['Period', U], ['Slash', U], ['ShiftRight', 2.75]],
    [['ControlLeft', 1.25], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25], ['AltRight', 1.25], ['ContextMenu', U], ['ControlRight', 1.25]],
  ],
  qwerty: [
    [['Escape', U], ['F1', U], ['F2', U], ['F3', U], ['F4', U], ['F5', U], ['F6', U], ['F7', U], ['F8', U], ['F9', U], ['F10', U], ['F11', U], ['F12', U], ['PrintScreen', U], ['Delete', U]],
    [['Backquote', U], ['Digit1', U], ['Digit2', U], ['Digit3', U], ['Digit4', U], ['Digit5', U], ['Digit6', U], ['Digit7', U], ['Digit8', U], ['Digit9', U], ['Digit0', U], ['Minus', U], ['Equal', U], ['Backspace', 2]],
    [['Tab', 1.5], ['KeyQ', U], ['KeyW', U], ['KeyE', U], ['KeyR', U], ['KeyT', U], ['KeyY', U], ['KeyU', U], ['KeyI', U], ['KeyO', U], ['KeyP', U], ['BracketLeft', U], ['BracketRight', U], ['Backslash', 1.5]],
    [['CapsLock', 1.75], ['KeyA', U], ['KeyS', U], ['KeyD', U], ['KeyF', U], ['KeyG', U], ['KeyH', U], ['KeyJ', U], ['KeyK', U], ['KeyL', U], ['Semicolon', U], ['Quote', U], ['Enter', 2.25]],
    [['ShiftLeft', 2.25], ['KeyZ', U], ['KeyX', U], ['KeyC', U], ['KeyV', U], ['KeyB', U], ['KeyN', U], ['KeyM', U], ['Comma', U], ['Period', U], ['Slash', U], ['ShiftRight', 2.75]],
    [['ControlLeft', 1.25], ['MetaLeft', 1.25], ['AltLeft', 1.25], ['Space', 6.25], ['AltRight', 1.25], ['ContextMenu', U], ['ControlRight', 1.25]],
  ],
};
ROWS.mac = [
  [['Escape', U], ['F1', U], ['F2', U], ['F3', U], ['F4', U], ['F5', U], ['F6', U], ['F7', U], ['F8', U], ['F9', U], ['F10', U], ['F11', U], ['F12', U]],
  [['IntlBackslash', U], ['Digit1', U], ['Digit2', U], ['Digit3', U], ['Digit4', U], ['Digit5', U], ['Digit6', U], ['Digit7', U], ['Digit8', U], ['Digit9', U], ['Digit0', U], ['Minus', U], ['Equal', U], ['Backspace', 1.5]],
  [['Tab', 1.5], ['KeyQ', U], ['KeyW', U], ['KeyE', U], ['KeyR', U], ['KeyT', U], ['KeyY', U], ['KeyU', U], ['KeyI', U], ['KeyO', U], ['KeyP', U], ['BracketLeft', U], ['BracketRight', U], ['Enter', 1.25]],
  [['CapsLock', 1.75], ['KeyA', U], ['KeyS', U], ['KeyD', U], ['KeyF', U], ['KeyG', U], ['KeyH', U], ['KeyJ', U], ['KeyK', U], ['KeyL', U], ['Semicolon', U], ['Quote', U], ['Backslash', U]],
  [['ShiftLeft', 1.25], ['Backquote', U], ['KeyZ', U], ['KeyX', U], ['KeyC', U], ['KeyV', U], ['KeyB', U], ['KeyN', U], ['KeyM', U], ['Comma', U], ['Period', U], ['Slash', U], ['ShiftRight', 2.25]],
  [['ControlLeft', 1.25], ['AltLeft', 1.25], ['MetaLeft', 1.5], ['Space', 5.5], ['MetaRight', 1.5], ['AltRight', 1.25]],
];
const NAV_MAC = [[['', U], ['ArrowUp', U], ['', U]], [['ArrowLeft', U], ['ArrowDown', U], ['ArrowRight', U]]];
const NAV = [[['Insert', U], ['Home', U], ['PageUp', U]], [['End', U], ['PageDown', U], ['', U]], [['', U], ['ArrowUp', U], ['', U]], [['ArrowLeft', U], ['ArrowDown', U], ['ArrowRight', U]]];
const NUMPAD = [[['NumLock', U], ['NumpadDivide', U], ['NumpadMultiply', U], ['NumpadSubtract', U]], [['Numpad7', U], ['Numpad8', U], ['Numpad9', U], ['NumpadAdd', U]], [['Numpad4', U], ['Numpad5', U], ['Numpad6', U], ['', U]], [['Numpad1', U], ['Numpad2', U], ['Numpad3', U], ['NumpadEnter', U]], [['Numpad0', 2], ['NumpadDecimal', U], ['', U]]];

const COMMON = {
  Escape: 'Échap', PrintScreen: 'Impr', Delete: 'Suppr', Backspace: '⌫', Tab: 'Tab ↹', Enter: 'Entrée ↵', CapsLock: 'Verr. Maj',
  ShiftLeft: '⇧ Maj', ShiftRight: '⇧ Maj', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', MetaLeft: '⊞ Win', AltLeft: 'Alt', AltRight: 'Alt Gr',
  Space: 'Espace', ContextMenu: '☰', Insert: 'Inser', Home: 'Début', End: 'Fin', PageUp: 'Pg ↑', PageDown: 'Pg ↓',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', NumLock: 'Verr Num', NumpadDivide: '/', NumpadMultiply: '*',
  NumpadSubtract: '−', NumpadAdd: '+', NumpadEnter: 'Entr', NumpadDecimal: '.',
};
const AZ = { Backquote: '²', Digit1: '& 1', Digit2: 'é 2', Digit3: '" 3', Digit4: '\' 4', Digit5: '( 5', Digit6: '- 6', Digit7: 'è 7', Digit8: '_ 8', Digit9: 'ç 9', Digit0: 'à 0', Minus: ') °', Equal: '= +',
  KeyQ: 'A', KeyW: 'Z', BracketLeft: '^ ¨', BracketRight: '$ £', KeyA: 'Q', Semicolon: 'M', Quote: 'ù %', Backslash: '* µ', IntlBackslash: '< >', KeyZ: 'W', KeyM: ', ?', Comma: '; .', Period: ': /', Slash: '! §' };
const QW = { Backquote: '` ~', Minus: '- _', Equal: '= +', BracketLeft: '[ {', BracketRight: '] }', Backslash: '\\ |', Semicolon: '; :', Quote: '\' "', Comma: ', <', Period: '. >', Slash: '/ ?', AltRight: 'Alt', Escape: 'Esc', Delete: 'Del', Backspace: '⌫', Enter: 'Enter ↵', CapsLock: 'Caps', ShiftLeft: '⇧ Shift', ShiftRight: '⇧ Shift', Space: 'Space', PrintScreen: 'PrtSc', Home: 'Home', End: 'End', Insert: 'Ins' };
const SPECIAL = { AudioVolumeMute: 'Muet', AudioVolumeDown: 'Volume −', AudioVolumeUp: 'Volume +', MediaPlayPause: 'Lecture/Pause', MediaTrackNext: 'Piste suiv.', MediaTrackPrevious: 'Piste préc.', MediaStop: 'Stop', BrightnessUp: 'Luminosité +', BrightnessDown: 'Luminosité −', LaunchMail: 'Mail', LaunchApp1: 'App 1', LaunchApp2: 'Calculatrice', BrowserHome: 'Accueil web', BrowserSearch: 'Recherche', Sleep: 'Veille', WakeUp: 'Réveil', ScrollLock: 'Arrêt défil', Pause: 'Pause', Fn: 'Fn', Lang1: 'Lang1', Lang2: 'Lang2' };
const OPTIONAL = new Set(['PrintScreen', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'ContextMenu', 'ControlRight']);

// étiquettes du clavier AZERTY Apple (les codes physiques restent ceux du standard ISO)
const MACL = { IntlBackslash: '@ #', Digit1: '& 1', Digit2: 'é 2', Digit3: '" 3', Digit4: '\' 4', Digit5: '( 5', Digit6: '§ 6', Digit7: 'è 7', Digit8: '! 8', Digit9: 'ç 9', Digit0: 'à 0',
  Minus: ') °', Equal: '- _', KeyQ: 'A', KeyW: 'Z', BracketLeft: '^ ¨', BracketRight: '$ *', KeyA: 'Q', Semicolon: 'M', Quote: 'ù %', Backslash: '` £', Backquote: '< >', KeyZ: 'W',
  KeyM: ', ?', Comma: '; .', Period: ': /', Slash: '= +', Backspace: '⌫ effacer', Enter: '↵', CapsLock: '⇪', ShiftLeft: '⇧', ShiftRight: '⇧', ControlLeft: 'ctrl ⌃',
  AltLeft: 'option ⌥', AltRight: 'option ⌥', MetaLeft: 'cmd ⌘', MetaRight: 'cmd ⌘', Space: 'espace', Escape: 'esc', Tab: '⇥' };
const navFor = layout => (layout === 'mac' ? NAV_MAC : NAV);
function label(code, layout) {
  const l = layout === 'mac' ? { ...COMMON, ...AZ, ...MACL } : layout === 'azerty' ? { ...COMMON, ...AZ } : { ...COMMON, ...QW };
  if (l[code]) return l[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code.slice(6);
  return code;
}

// Phrases du test de frappe (accents, ponctuation, chiffres et AltGr pour l'AZERTY)
const PHRASES = {
  azerty: [
    "Le technicien répare l'écran du portable et vérifie la batterie à 98 %.",
    "Ça marche : clavier, souris et écran sont contrôlés avant la vente !",
    "Réparez, réutilisez, renouvelez : l'informatique durable à Besançon.",
    "Où est passé le chargeur ? Il coûte 29 € et sera prêt jeudi à 14 h.",
    "Portez ce vieux whisky au juge blond qui fume, puis notez 1234567890.",
  ],
  qwerty: [
    "The quick brown fox jumps over the lazy dog, then types 1234567890.",
    "Pack my box with five dozen liquor jugs; check the keys (A-Z) twice!",
    "How vexingly quick daft zebras jump: 42 tests passed @ 100% speed?",
  ],
};

const ITEMS = [
  { key: 'mech', label: 'Frappe : aucune touche dure, collante ou manquante', defect: 'Touches dures / collantes / manquantes' },
  { key: 'fn', label: 'Touches Fn (volume, luminosité, Wi-Fi, etc.)', hint: 'Les combinaisons Fn sont souvent gérées par le BIOS : vérifier l\'effet à l\'écran', defect: 'Touches Fn inopérantes', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'backlight', label: 'Rétroéclairage', hint: 'N/A si le modèle n\'en possède pas', defect: 'Rétroéclairage défaillant', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'leds', label: 'Voyants (Verr. Maj, Verr. Num, micro coupé…)', defect: 'Voyants défaillants', opts: ['ok', 'warn', 'fail', 'na'] },
  { key: 'typing', label: 'Test de frappe : chaque caractère s\'affiche correctement', hint: 'Aucune lettre qui manque, se double ou s\'affiche à la place d\'une autre', defect: 'Frappe anormale (lettres manquantes, doublées ou inversées)', opts: ['ok', 'warn', 'fail', 'na'] },
];

export default {
  render(el, ctx) {
    const d = ctx.result.details;
    d.layout = d.layout || (PLATFORM === 'mac' ? 'mac' : ctx.settings.keyboardLayout || 'azerty');
    if (PLATFORM === 'mac' && d.layout === 'azerty') d.layout = 'mac';
    if (PLATFORM !== 'mac' && d.layout === 'mac') d.layout = 'azerty';
    d.pressed = d.pressed || [];
    d.defective = d.defective || [];
    d.special = d.special || [];
    d.bounce = d.bounce || {};
    d.checks = d.checks || {};
    if (d.numpad == null) d.numpad = false;
    const down = new Set(); const lastDown = {};

    el.innerHTML = `
      <div class="card">
        <div class="row between wrap">
          <div class="seg" id="kb-layout">${PLATFORM === 'mac' ? '<button data-l="mac">AZERTY Mac</button>' : '<button data-l="azerty">AZERTY (FR)</button>'}<button data-l="qwerty">QWERTY (US)</button></div>
          <label class="switch"><input type="checkbox" id="kb-num"> Pavé numérique</label>
          <div class="kb-count" id="kb-count"></div>
          <button class="btn ghost" id="kb-reset">↺ Réinitialiser</button>
        </div>
        <p class="muted">Appuyez sur <b>chaque touche une par une</b> : elle devient verte. <b>Cliquez</b> sur une touche du schéma pour la déclarer défectueuse (rouge).
        Évitez les combinaisons système (${PLATFORM === 'mac' ? '⌘Q, ⌘W, ⌘Tab' : 'Alt+F4, Ctrl+W'}). Les touches grisées en pointillé sont facultatives.${PLATFORM === 'mac' ? ' La touche fn / 🌐 n\'est pas détectable : vérifiez-la avec les touches de fonction.' : ''}</p>
        <div class="kb-wrap"><div class="kb" id="kb"></div></div>
        <div class="kb-extra" id="kb-extra"></div>
      </div>
      <div class="card typing">
        <div class="row between wrap"><h4>Test de frappe rapide</h4><div class="row gap"><span class="muted small" id="ty-info"></span><button class="btn ghost sm" id="ty-new">↻ Nouvelle phrase</button></div></div>
        <p class="muted small">Après le test des touches, recopiez la phrase dans la zone ci-dessous : chaque caractère juste passe en vert, chaque erreur en rouge. Les touches utilisées sont aussi validées sur le schéma.</p>
        <div class="ty-phrase" id="ty-phrase"></div>
        <input id="ty-in" class="ty-in" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Cliquez ici et commencez à taper…">
        <div class="kv" id="ty-stats"></div>
      </div>
      <div class="card"><h4>Contrôles complémentaires</h4><div id="kb-ck"></div></div>`;

    const kb = el.querySelector('#kb');
    const keyHtml = ([code, w]) => code ? `<div class="key${OPTIONAL.has(code) ? ' opt' : ''}" data-code="${code}" style="--w:${w}">${esc(label(code, d.layout))}</div>` : `<div class="key blank" style="--w:${w}"></div>`;
    const required = () => {
      const codes = ROWS[d.layout].flat().map(k => k[0]).concat(navFor(d.layout).flat().map(k => k[0])).filter(Boolean);
      const extra = d.numpad ? NUMPAD.flat().map(k => k[0]).filter(Boolean) : [];
      return [...codes, ...extra].filter(c => !OPTIONAL.has(c));
    };
    const draw = () => {
      kb.innerHTML = `<div class="kb-main">${ROWS[d.layout].map(r => `<div class="kb-row">${r.map(keyHtml).join('')}</div>`).join('')}</div>
        <div class="kb-nav ${d.layout === 'mac' ? 'mac' : ''}">${navFor(d.layout).map(r => `<div class="kb-row">${r.map(keyHtml).join('')}</div>`).join('')}</div>
        ${d.numpad ? `<div class="kb-num">${NUMPAD.map(r => `<div class="kb-row">${r.map(keyHtml).join('')}</div>`).join('')}</div>` : ''}`;
      el.querySelectorAll('#kb-layout button').forEach(b => b.classList.toggle('on', b.dataset.l === d.layout));
      el.querySelector('#kb-num').checked = d.numpad;
      paint();
    };
    const paint = () => {
      kb.querySelectorAll('.key[data-code]').forEach(k => {
        const c = k.dataset.code;
        k.classList.toggle('done', d.pressed.includes(c));
        k.classList.toggle('bad', d.defective.includes(c));
        k.classList.toggle('down', down.has(c));
        k.classList.toggle('bounce', !!d.bounce[c]);
      });
      const req = required();
      const ok = req.filter(c => d.pressed.includes(c)).length;
      el.querySelector('#kb-count').innerHTML = `<b>${ok}</b> / ${req.length} touches testées${d.defective.length ? ` · <span class="txt-fail">${d.defective.length} défectueuse(s)</span>` : ''}`;
      const sp = d.special.map(c => `<span class="chip ok">${esc(SPECIAL[c] || c)}</span>`).join('');
      const bn = Object.keys(d.bounce).map(c => `<span class="chip warn">${esc(label(c, d.layout))} ×${d.bounce[c]}</span>`).join('');
      el.querySelector('#kb-extra').innerHTML = `<div><span class="muted">Touches spéciales / multimédia détectées :</span> ${sp || '<span class="muted">aucune pour l\'instant</span>'}</div>${bn ? `<div><span class="muted">Rebonds détectés (double frappe) :</span> ${bn}</div>` : ''}${PLATFORM === 'linux' ? `<div class="kb-super"><span class="muted">Sous Linux, la touche Windows ouvre le menu du bureau sans être transmise à l'application : appuyez dessus, et si le menu s'ouvre, validez-la ici →</span> <button class="btn sm ${['MetaLeft', 'MetaRight'].some(c => d.pressed.includes(c)) ? 'ok' : ''}" data-super="1">${['MetaLeft', 'MetaRight'].some(c => d.pressed.includes(c)) ? '✓ Touche Windows validée' : '⊞ Le menu s\'ouvre : valider la touche Windows'}</button></div>` : ''}`;
      const sb = el.querySelector('[data-super]');
      if (sb) sb.onclick = () => { for (const c of ['MetaLeft', 'MetaRight']) if (!d.pressed.includes(c) && known().has(c)) d.pressed.push(c); d.superManual = true; paint(); evaluate(); ctx.save(); };
    };
    const evaluate = () => {
      const req = required();
      const missing = req.filter(c => !d.pressed.includes(c) && !d.defective.includes(c));
      const defects = d.defective.map(c => ({ text: `Touche « ${label(c, d.layout)} » défectueuse` }));
      Object.keys(d.bounce).forEach(c => defects.push({ text: `Touche « ${label(c, d.layout)} » : rebond / double frappe` }));
      const ck = checklistResult(ITEMS, d.checks);
      defects.push(...ck.defects);
      const ty = d.typing && d.typing.done ? d.typing : null;
      if (ty && ty.accuracy < 85) defects.push({ text: `Test de frappe : précision ${ty.accuracy} % (vérifier les touches concernées)` });
      if (!d.pressed.length && !d.defective.length && !ty) return;
      let st = 'ok';
      if (d.defective.length || ck.status === 'fail') st = 'fail';
      else if (missing.length || Object.keys(d.bounce).length || ck.status === 'warn' || (ty && ty.accuracy < 85)) st = 'warn';
      if (missing.length) defects.push({ text: `${missing.length} touche(s) non testée(s) : ${missing.slice(0, 12).map(c => label(c, d.layout)).join(', ')}${missing.length > 12 ? '…' : ''}` });
      ctx.suggest(st, `${req.length - missing.length - d.defective.length}/${req.length} touches OK · ${d.defective.length} défectueuse(s) · clavier ${d.layout.toUpperCase()}${ty ? ` · frappe ${ty.wpm} mots/min, ${ty.accuracy} % de précision` : ''}`, defects);
    };

    const isField = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const known = () => new Set([...ROWS[d.layout].flat(), ...navFor(d.layout).flat(), ...NUMPAD.flat()].map(k => k[0]).filter(Boolean));
    const onDown = e => {
      if (isField(e.target)) {
        if (e.target.id === 'ty-in' && e.code && known().has(e.code) && !d.pressed.includes(e.code)) { d.pressed.push(e.code); paint(); }
        return;
      }
      e.preventDefault(); e.stopPropagation();
      const c = e.code || e.key;
      if (!e.repeat) {
        const now = performance.now();
        if (lastDown[c] && now - lastDown[c] < 45 && !down.has(c)) d.bounce[c] = (d.bounce[c] || 0) + 1;
        lastDown[c] = now;
      }
      down.add(c);
      if (known().has(c)) { if (!d.pressed.includes(c)) d.pressed.push(c); }
      else if (c && !d.special.includes(c)) d.special.push(c);
      paint();
    };
    const onUp = e => {
      if (isField(e.target)) return;
      e.preventDefault();
      const c = e.code || e.key;
      down.delete(c);
      if (c === 'PrintScreen' && !d.pressed.includes(c)) d.pressed.push(c);
      if (c === 'MetaLeft' || c === 'MetaRight') down.clear();
      paint(); evaluate(); ctx.save();
    };
    const onBlur = () => { down.clear(); paint(); };
    document.addEventListener('keydown', onDown, true);
    document.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);

    kb.onclick = e => {
      const k = e.target.closest('.key[data-code]'); if (!k) return;
      const c = k.dataset.code;
      if (d.defective.includes(c)) d.defective = d.defective.filter(x => x !== c);
      else { d.defective.push(c); d.pressed = d.pressed.filter(x => x !== c); }
      paint(); evaluate(); ctx.save();
    };
    el.querySelector('#kb-layout').onclick = e => { const b = e.target.closest('[data-l]'); if (!b) return; d.layout = b.dataset.l; draw(); evaluate(); ctx.save(); };
    el.querySelector('#kb-num').onchange = e => { d.numpad = e.target.checked; draw(); evaluate(); ctx.save(); };
    el.querySelector('#kb-reset').onclick = () => { d.pressed = []; d.defective = []; d.special = []; d.bounce = {}; paint(); ctx.save(); };
    checklist(el.querySelector('#kb-ck'), ITEMS, d.checks, () => { evaluate(); ctx.save(); });

    // ---- test de frappe rapide
    const tyIn = el.querySelector('#ty-in'), tyPh = el.querySelector('#ty-phrase');
    let ty = null; // { phrase, t0, errors, typed }
    const pick = () => { const list = PHRASES[d.layout === 'mac' ? 'azerty' : d.layout] || PHRASES.azerty; let p; do { p = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && ty && p === ty.phrase); return p; };
    const paintTyping = () => {
      const v = tyIn.value, ph = ty.phrase;
      tyPh.innerHTML = [...ph].map((ch, i) => {
        const cls = i < v.length ? (v[i] === ch ? 'ok' : 'bad') : i === v.length ? 'cur' : '';
        const shown = ch === ' ' ? (i < v.length && v[i] !== ch ? '·' : '&nbsp;') : esc(ch);
        return `<span class="${cls}">${shown}</span>`;
      }).join('');
      const sec = ty.t0 ? (performance.now() - ty.t0) / 1000 : 0;
      const correct = [...v].filter((c, i) => c === ph[i]).length;
      const wpm = sec > 1 ? Math.round((correct / 5) / (sec / 60)) : 0;
      const acc = ty.typed ? Math.max(0, Math.round(((ty.typed - ty.errors) / ty.typed) * 100)) : 100;
      el.querySelector('#ty-stats').innerHTML = `<div><span>Progression</span><b>${Math.min(v.length, ph.length)} / ${ph.length}</b></div>
        <div><span>Vitesse</span><b>${wpm} mots/min</b></div><div><span>Précision</span><b class="${acc < 85 ? 'txt-warn' : 'txt-ok'}">${acc} %</b></div>
        <div><span>Erreurs</span><b>${ty.errors}</b></div><div><span>Temps</span><b>${sec.toFixed(1)} s</b></div>`;
      return { wpm, acc, sec, correct };
    };
    let prevLen = 0;
    const newPhrase = () => {
      ty = { phrase: pick(), t0: 0, errors: 0, typed: 0 };
      tyIn.value = ''; prevLen = 0; tyIn.disabled = false; tyIn.classList.remove('done');
      el.querySelector('#ty-info').textContent = d.typing && d.typing.done ? `Dernier résultat : ${d.typing.wpm} mots/min · ${d.typing.accuracy} %` : '';
      paintTyping();
    };
    tyIn.addEventListener('input', () => {
      const v = tyIn.value, ph = ty.phrase;
      if (!ty.t0 && v.length) ty.t0 = performance.now();
      if (v.length > prevLen) { // nouveaux caractères tapés (pas un effacement)
        for (let i = prevLen; i < v.length; i++) { ty.typed++; if (v[i] !== ph[i]) ty.errors++; }
      }
      prevLen = v.length;
      const r = paintTyping();
      if (v.length >= ph.length) {
        tyIn.disabled = true; tyIn.classList.add('done');
        d.typing = { done: true, phrase: ph, wpm: r.wpm, accuracy: r.acc, errors: ty.errors, seconds: Math.round(r.sec * 10) / 10, layout: d.layout, at: new Date().toISOString() };
        el.querySelector('#ty-info').textContent = `Terminé : ${r.wpm} mots/min · ${r.acc} % de précision`;
        evaluate(); ctx.save();
      }
    });
    tyIn.addEventListener('paste', e => e.preventDefault()); // copier-coller interdit
    el.querySelector('#ty-new').onclick = () => { newPhrase(); tyIn.focus(); };
    el.querySelector('#kb-layout').addEventListener('click', () => setTimeout(newPhrase, 0));
    newPhrase();
    draw();

    return () => {
      document.removeEventListener('keydown', onDown, true);
      document.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', onBlur);
    };
  },
};
