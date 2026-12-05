'use strict';
/* Fonctions complémentaires : pages, formulaires, signature, OCR cherchable, voix naturelles, hors ligne.
   Ce fichier utilise les variables et fonctions de app.js (state, $, say, loadBytes, etc.). */

/* ---------- Voix naturelles (Piper, open source) ---------- */
const FALLBACK_VOICES = [
  ['fr_FR-siwis-medium', 'Siwis (femme, France)'],
  ['fr_FR-upmc-medium', 'UPMC (France)'],
  ['fr_FR-mls-medium', 'MLS (France)'],
];
async function initPiper() {
  const sel = $('piperVoice');
  let entries = [];
  try {
    const all = await window.piperTts.voices();
    const list = Array.isArray(all) ? all : Object.values(all);
    entries = list
      .filter((v) => v && String(v.key).startsWith('fr_'))
      .map((v) => {
        const lang = (v.language && (v.language.name_native || v.language.code)) || 'fr';
        return [v.key, (v.name || v.key) + ' — ' + lang + ', ' + (v.quality || '')];
      });
  } catch (e) { /* on utilise la liste de secours */ }
  if (!entries.length) entries = FALLBACK_VOICES;
  sel.innerHTML = '';
  entries.forEach(([k, label]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = label;
    sel.appendChild(o);
  });
  if (savedPiper && entries.some(([k]) => k === savedPiper)) sel.value = savedPiper;
  else if (entries.some(([k]) => k === 'fr_FR-siwis-medium')) sel.value = 'fr_FR-siwis-medium';
  $('btnVoiceDl').disabled = false;
}
window.addEventListener('piper-ready', initPiper);
window.addEventListener('piper-failed', () => {
  $('engine').value = 'navigateur';
  $('btnVoiceDl').disabled = true;
  say('Les voix naturelles n\'ont pas pu être chargées : la voix du navigateur sera utilisée.');
});
if (window.piperTts) initPiper();

// Un seul élément audio, "déverrouillé" par un geste de l'utilisateur (nécessaire sur iPhone/iPad et Safari).
const SILENT_WAV = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
function getPlayer() {
  if (!state.player) state.player = new Audio();
  return state.player;
}
function unlockAudio() {
  if (state.audioUnlocked) return;
  try {
    const p = getPlayer();
    p.src = SILENT_WAV;
    const r = p.play();
    if (r && r.then) r.then(() => { state.audioUnlocked = true; p.pause(); }).catch(() => {});
  } catch (e) { /* ignore */ }
}
function playBlob(blob) {
  return new Promise((resolve) => {
    const p = getPlayer();
    const url = URL.createObjectURL(blob);
    p.onended = null; p.onerror = null;
    p.src = url;
    p.defaultPlaybackRate = parseFloat($('rate').value);
    p.playbackRate = parseFloat($('rate').value);
    state.audio = p;
    const end = () => {
      p.onended = null; p.onerror = null;
      URL.revokeObjectURL(url);
      if (state.audio === p) state.audio = null;
      state.audioDone = null;
      resolve();
    };
    state.audioDone = end;
    p.onended = end; p.onerror = end;
    p.play().catch((err) => { state.playError = err; end(); });
  });
}
async function speakPiper(start, id) {
  const tts = window.piperTts;
  const voiceId = $('piperVoice').value || 'fr_FR-siwis-medium';
  const parts = state.parts;
  const synth = (t) => tts.predict({ text: t, voiceId }, (p) => {
    if (p && p.total && id === state.speechId) say('Téléchargement de la voix… ' + Math.round((p.loaded * 100) / p.total) + ' %');
  });
  try {
    say('Préparation de la voix… (le premier lancement télécharge environ 60 Mo)');
    let next = synth(parts[start]);
    for (let i = start; i < parts.length; i++) {
      const blob = await next;
      if (id !== state.speechId) return;
      next = i + 1 < parts.length ? synth(parts[i + 1]) : null;
      if (next) next.catch(() => {});
      highlightPart(i);
      say('Lecture en cours.');
      await playBlob(blob);
      if (id !== state.speechId) return;
      if (state.playError) {
        const err = state.playError; state.playError = null;
        say(err.name === 'NotAllowedError'
          ? 'Le navigateur a bloqué le son. Touchez de nouveau « Lire » (une seule fois suffit ensuite).'
          : 'Lecture impossible : ' + err.message);
        return;
      }
    }
    say('Lecture terminée.');
  } catch (e) {
    if (id !== state.speechId) return;
    say('Voix naturelle indisponible (' + (e && e.message ? e.message : 'erreur') + ') : voix du navigateur utilisée.');
    speakBrowser(start, id);
  }
}
$('btnVoiceDl').onclick = async () => {
  if (!window.piperTts) { say('Les voix naturelles ne sont pas encore chargées.'); return; }
  try {
    const voiceId = $('piperVoice').value;
    say('Téléchargement de la voix…');
    await window.piperTts.download(voiceId, (p) => {
      if (p && p.total) say('Téléchargement de la voix… ' + Math.round((p.loaded * 100) / p.total) + ' %');
    });
    say('Voix téléchargée : elle fonctionnera aussi sans connexion.');
  } catch (e) {
    say('Échec du téléchargement de la voix : ' + e.message);
  }
};

/* ---------- Organisation des pages ---------- */
async function loadDoc() {
  return PDFLib.PDFDocument.load(state.bytes, { ignoreEncryption: true });
}
async function commit(doc, ann, page) {
  const bytes = new Uint8Array(await doc.save());
  await loadBytes(bytes, { ann, page, keepForm: true });
}
function needDoc() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return false; }
  return true;
}
$('btnPageDelete').onclick = async () => {
  if (!needDoc()) return;
  const n = state.pdf.numPages;
  if (n < 2) { say('Impossible de supprimer la seule page du document.'); return; }
  if (!window.confirm('Supprimer la page ' + state.page + ' ? (Les autres pages ne changent pas.)')) return;
  try {
    const doc = await loadDoc();
    doc.removePage(state.page - 1);
    const ann = {};
    for (const k in state.ann) {
      const i = Number(k);
      if (i < state.page) ann[i] = state.ann[k]; else if (i > state.page) ann[i - 1] = state.ann[k];
    }
    await commit(doc, ann, Math.min(state.page, n - 1));
    say('Page supprimée.');
  } catch (e) { say('Échec : ' + e.message); }
};
async function movePage(dir) {
  if (!needDoc()) return;
  const idx = state.page - 1, to = idx + dir;
  if (to < 0 || to >= state.pdf.numPages) { say('Cette page ne peut pas aller plus loin.'); return; }
  try {
    const doc = await loadDoc();
    const pg = doc.getPages()[idx];
    doc.removePage(idx);
    doc.insertPage(to, pg);
    const ann = Object.assign({}, state.ann);
    const a = state.page, b = state.page + dir;
    ann[a] = state.ann[b]; ann[b] = state.ann[a];
    await commit(doc, ann, b);
    say('Page déplacée en position ' + b + '.');
  } catch (e) { say('Échec : ' + e.message); }
}
$('btnPageUp').onclick = () => movePage(-1);
$('btnPageDown').onclick = () => movePage(1);
$('btnPageRotate').onclick = async () => {
  if (!needDoc()) return;
  if ((state.ann[state.page] || []).length &&
      !window.confirm('Pivoter cette page efface ses annotations. Continuer ?')) return;
  try {
    const doc = await loadDoc();
    const pg = doc.getPages()[state.page - 1];
    pg.setRotation(PDFLib.degrees((pg.getRotation().angle + 90) % 360));
    const ann = Object.assign({}, state.ann);
    ann[state.page] = [];
    await commit(doc, ann, state.page);
    say('Page pivotée de 90°.');
  } catch (e) { say('Échec : ' + e.message); }
};
$('mergeInput').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !needDoc()) return;
  try {
    const other = await PDFLib.PDFDocument.load(new Uint8Array(await f.arrayBuffer()), { ignoreEncryption: true });
    const doc = await loadDoc();
    const first = doc.getPageCount() + 1;
    const pages = await doc.copyPages(other, other.getPageIndices());
    pages.forEach((p) => doc.addPage(p));
    await commit(doc, state.ann, first);
    say(pages.length + ' page(s) ajoutée(s) à la fin du document.');
  } catch (err) { say('Impossible d\'ajouter ce PDF : ' + err.message); }
};
function parseRanges(text, max) {
  const set = new Set();
  text.split(',').forEach((part) => {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) return;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= max) set.add(i);
  });
  return Array.from(set).sort((x, y) => x - y);
}
$('btnExtract').onclick = async () => {
  if (!needDoc()) return;
  const txt = window.prompt('Pages à extraire dans un nouveau PDF (exemple : 1-3,5) :', String(state.page));
  if (!txt) return;
  const list = parseRanges(txt, state.pdf.numPages);
  if (!list.length) { say('Aucune page valide.'); return; }
  try {
    const { doc } = await buildAnnotatedDoc();
    const out = await PDFLib.PDFDocument.create();
    const pages = await out.copyPages(doc, list.map((i) => i - 1));
    pages.forEach((p) => out.addPage(p));
    download(new Blob([await out.save()], { type: 'application/pdf' }), state.fileName + '-pages-' + list[0] + (list.length > 1 ? '-' + list[list.length - 1] : '') + '.pdf');
    say(list.length + ' page(s) extraite(s).');
  } catch (e) { say('Échec : ' + e.message); }
};

/* ---------- Formulaires ---------- */
function captureForm() {
  const o = {};
  state.formSpec.forEach((s) => { o[s.name] = s.kind === 'check' ? s.el.checked : s.el.value; });
  return o;
}
async function buildForm(prev = {}) {
  const box = $('formFields');
  box.innerHTML = '';
  state.formSpec = [];
  try {
    const doc = await loadDoc();
    const fields = doc.getForm().getFields();
    if (!fields.length) { box.textContent = 'Ce document ne contient pas de champs de formulaire.'; return; }
    fields.forEach((f, idx) => {
      const name = f.getName();
      const id = 'ff' + idx;
      let el, kind, init;
      if (f instanceof PDFLib.PDFCheckBox) {
        kind = 'check'; el = document.createElement('input'); el.type = 'checkbox';
        init = f.isChecked(); el.checked = init;
        if (name in prev) el.checked = prev[name];
      } else if (f instanceof PDFLib.PDFTextField) {
        kind = 'text';
        el = f.isMultiline() ? document.createElement('textarea') : document.createElement('input');
        if (!f.isMultiline()) el.type = 'text'; else el.rows = 3;
        init = f.getText() || ''; el.value = init;
        if (name in prev) el.value = prev[name];
      } else if (f instanceof PDFLib.PDFDropdown || f instanceof PDFLib.PDFRadioGroup || f instanceof PDFLib.PDFOptionList) {
        kind = 'choice'; el = document.createElement('select');
        const blank = document.createElement('option'); blank.value = ''; blank.textContent = '—';
        el.appendChild(blank);
        f.getOptions().forEach((o) => { const op = document.createElement('option'); op.value = o; op.textContent = o; el.appendChild(op); });
        const sel = f.getSelected();
        init = (Array.isArray(sel) ? sel[0] : sel) || '';
        el.value = init;
        if (name in prev) el.value = prev[name];
      } else { return; }
      el.id = id;
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = name;
      const row = document.createElement('div');
      row.className = 'formrow';
      row.append(label, el);
      box.appendChild(row);
      state.formSpec.push({ name, kind, el, init });
    });
    if (!state.formSpec.length) box.textContent = 'Ce document ne contient pas de champs remplissables pris en charge.';
  } catch (e) {
    box.textContent = 'Formulaire illisible : ' + e.message;
  }
}
async function applyFormValues(doc) {
  if (!state.formSpec.length) return;
  const form = doc.getForm();
  for (const s of state.formSpec) {
    const cur = s.kind === 'check' ? s.el.checked : s.el.value;
    if (cur === s.init) continue;
    try {
      const f = form.getField(s.name);
      if (s.kind === 'text') f.setText(cur);
      else if (s.kind === 'check') { if (cur) f.check(); else f.uncheck(); }
      else if (cur) f.select(cur);
    } catch (e) { console.warn('Champ non rempli :', s.name, e); }
  }
  try { form.updateFieldAppearances(await doc.embedFont(PDFLib.StandardFonts.Helvetica)); } catch (e) { /* ignore */ }
}

/* ---------- Signature ---------- */
(function signature() {
  const dlg = $('sigDialog'), cv = $('sigCanvas'), g = cv.getContext('2d');
  let drawing = false, box = null;
  const reset = () => { g.clearRect(0, 0, cv.width, cv.height); box = null; };
  const pt = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
  };
  g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  cv.addEventListener('pointerdown', (e) => {
    drawing = true; cv.setPointerCapture(e.pointerId);
    const p = pt(e); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + 0.1, p.y); g.stroke();
    box = box || { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = pt(e); g.lineTo(p.x, p.y); g.stroke();
    box.x1 = Math.min(box.x1, p.x); box.y1 = Math.min(box.y1, p.y);
    box.x2 = Math.max(box.x2, p.x); box.y2 = Math.max(box.y2, p.y);
  });
  const stop = () => { drawing = false; };
  cv.addEventListener('pointerup', stop); cv.addEventListener('pointercancel', stop);
  $('btnSign').onclick = () => { reset(); dlg.showModal(); };
  $('btnSigClear').onclick = reset;
  $('btnSigCancel').onclick = () => dlg.close();
  $('btnSigUse').onclick = () => {
    if (!box) { say('Dessinez d\'abord votre signature.'); return; }
    const m = 8;
    const x = Math.max(0, box.x1 - m), y = Math.max(0, box.y1 - m);
    const w = Math.min(cv.width - x, box.x2 - box.x1 + 2 * m), h = Math.min(cv.height - y, box.y2 - box.y1 + 2 * m);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w)); out.height = Math.max(1, Math.round(h));
    out.getContext('2d').drawImage(cv, x, y, w, h, 0, 0, out.width, out.height);
    state.signature = { dataUrl: out.toDataURL('image/png'), aspect: out.height / out.width };
    dlg.close();
    const r = document.querySelector('input[name=tool][value=sign]');
    r.checked = true; r.dispatchEvent(new Event('change'));
    say('Signature prête : touchez la page à l\'endroit voulu.');
  };
})();

/* ---------- OCR de tout le document : PDF cherchable ---------- */
$('btnSearchable').onclick = async () => {
  if (!needDoc()) return;
  if (!window.confirm('Reconnaître le texte des pages numérisées et créer un PDF cherchable ? Cela peut prendre plusieurs minutes.')) return;
  let worker = null;
  try {
    const n = state.pdf.numPages;
    const src = await loadDoc();
    const out = await PDFLib.PDFDocument.create();
    worker = await Tesseract.createWorker('fra', 1, {
      logger: (m) => { if (m.status === 'recognizing text') say('OCR… ' + Math.round(m.progress * 100) + ' % de la page en cours'); },
    });
    let done = 0;
    for (let i = 1; i <= n; i++) {
      say('Page ' + i + ' sur ' + n + '…');
      const txt = await pageTextOf(i);
      if (txt.trim().length > 20) {
        const [pg] = await out.copyPages(src, [i - 1]);
        out.addPage(pg);
        continue;
      }
      const page = await state.pdf.getPage(i);
      const vp = page.getViewport({ scale: 2 });
      const cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height;
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      let res = await worker.recognize(cv, {}, { pdf: true });
      let data = res.data.pdf;
      if (!data && worker.getPDF) data = (await worker.getPDF('OCR')).data;
      if (!data) throw new Error('le moteur OCR n\'a pas produit de PDF');
      const ocrDoc = await PDFLib.PDFDocument.load(new Uint8Array(data));
      const [pg] = await out.copyPages(ocrDoc, [0]);
      const k = page.getViewport({ scale: 1 }).width / pg.getWidth();
      pg.scale(k, k);
      out.addPage(pg);
      done++;
    }
    const bytes = new Uint8Array(await out.save());
    await loadBytes(bytes, { page: state.page, keepForm: true });
    say(done ? 'PDF cherchable créé (' + done + ' page(s) reconnue(s)). Pensez à l\'enregistrer.' : 'Toutes les pages contenaient déjà du texte.');
  } catch (e) {
    say('Échec de l\'OCR du document : ' + e.message);
  } finally {
    if (worker) { try { await worker.terminate(); } catch (e) { /* ignore */ } }
  }
};

/* ---------- Utilisation hors ligne ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
}
