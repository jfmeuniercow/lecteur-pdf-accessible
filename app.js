'use strict';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const $ = (id) => document.getElementById(id);
const state = {
  pdf: null, bytes: null, fileName: 'document',
  page: 1, scale: 1.3, tool: 'select',
  ann: {},              // { numeroDePage: [formes] }, coordonnées normalisées 0..1 (origine en haut à gauche)
  drawing: null, token: 0, textCache: {}, query: '',
  recorder: null, recChunks: [], recs: [],
  parts: [], speechId: 0, audio: null, audioDone: null,
  imgCache: {}, signature: null, formSpec: [],
};
function say(msg) { $('status').textContent = msg; }

/* ---------- Réglages enregistrés dans le navigateur ---------- */
const SETTINGS = ['theme', 'pdfMode', 'uiSize', 'rate', 'voice', 'engine', 'piperVoice', 'color', 'hlColor',
  'rvFont', 'rvSize', 'rvLine', 'rvSpace', 'attach', 'flatten'];
let savedVoice = '';
let savedPiper = '';
function saveSettings() {
  const o = {};
  SETTINGS.forEach((k) => { const el = $(k); o[k] = el.type === 'checkbox' ? el.checked : el.value; });
  try { localStorage.setItem('settings', JSON.stringify(o)); } catch (e) { /* ignore */ }
}
function loadSettings() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem('settings') || '{}') || {}; } catch (e) { /* ignore */ }
  SETTINGS.forEach((k) => {
    if (!(k in o)) return;
    const el = $(k);
    if (el.type === 'checkbox') el.checked = !!o[k]; else el.value = o[k];
  });
  savedVoice = o.voice || '';
  savedPiper = o.piperVoice || '';
  applyDisplay();
}
function applyDisplay() {
  const b = document.body;
  ['theme-clair', 'theme-sombre', 'theme-contraste'].forEach((c) => b.classList.remove(c));
  b.classList.add($('theme').value);
  ['mode-normal', 'mode-inverse', 'mode-sepia', 'mode-gris', 'mode-contraste'].forEach((c) => b.classList.remove(c));
  b.classList.add($('pdfMode').value);
  document.documentElement.style.fontSize = $('uiSize').value + 'px';
  const rv = $('readView').style;
  rv.setProperty('--rv-font', $('rvFont').value);
  rv.setProperty('--rv-size', $('rvSize').value + 'px');
  rv.setProperty('--rv-line', $('rvLine').value);
  rv.setProperty('--rv-space', $('rvSpace').value + 'em');
}
SETTINGS.forEach((k) => {
  $(k).addEventListener('input', () => { applyDisplay(); saveSettings(); });
  $(k).addEventListener('change', () => { applyDisplay(); saveSettings(); });
});

/* ---------- Raccourcis clavier personnalisables ---------- */
const ACTIONS = {
  prev: ['Page précédente', 'Alt+J'],
  next: ['Page suivante', 'Alt+K'],
  gotoPage: ['Aller au numéro de page', 'Alt+P'],
  zoomIn: ['Zoom avant', 'Alt+='],
  zoomOut: ['Zoom arrière', 'Alt+-'],
  find: ['Aller à la recherche', 'Alt+Q'],
  read: ['Lire à voix haute', 'Alt+R'],
  stop: ['Arrêter la lecture', 'Alt+S'],
  hl: ['Surligner la sélection', 'Alt+H'],
  ul: ['Souligner la sélection', 'Alt+U'],
  st: ['Barrer la sélection', 'Alt+X'],
  undo: ['Annuler la dernière annotation', 'Alt+Z'],
  ocr: ['Reconnaissance de texte', 'Alt+O'],
  rec: ['Enregistrement oral', 'Alt+M'],
};
let keymap = loadKeymap();
function loadKeymap() {
  const map = {};
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('keymap') || '{}'); } catch (e) { /* ignore */ }
  for (const k in ACTIONS) map[k] = saved[k] || ACTIONS[k][1];
  return map;
}
function saveKeymap() {
  try { localStorage.setItem('keymap', JSON.stringify(keymap)); } catch (e) { /* ignore */ }
}
function comboFromEvent(e) {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null;
  let k = e.key;
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  else if (e.code === 'Equal') k = '=';
  else if (e.code === 'Minus') k = '-';
  else if (k.length === 1) k = k.toUpperCase();
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(k);
  return parts.join('+');
}
function runAction(name) {
  const fn = {
    prev: () => goPage(state.page - 1), next: () => goPage(state.page + 1),
    gotoPage: () => { $('pageInput').focus(); $('pageInput').select(); },
    zoomIn: () => setScale(state.scale + 0.2), zoomOut: () => setScale(state.scale - 0.2),
    find: () => $('searchInput').focus(),
    read: readCurrent, stop: stopSpeaking,
    hl: () => markSelection('highlight'), ul: () => markSelection('underline'), st: () => markSelection('strike'),
    undo: undoAnn, ocr: () => { ocrPage(); }, rec: toggleRecording,
  }[name];
  if (fn) fn();
}
let capturing = null;
document.addEventListener('keydown', (e) => {
  if (capturing) {
    const combo = comboFromEvent(e);
    if (!combo) return;
    e.preventDefault();
    keymap[capturing] = combo;
    saveKeymap();
    capturing = null;
    buildKeysTable();
    return;
  }
  if ($('keysDialog').open) return;
  const combo = comboFromEvent(e);
  if (!combo) return;
  for (const name in keymap) {
    if (keymap[name] === combo) { e.preventDefault(); runAction(name); return; }
  }
});
function buildKeysTable() {
  const t = $('keysTable');
  t.innerHTML = '';
  for (const name in ACTIONS) {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td'); td1.textContent = ACTIONS[name][0];
    const td2 = document.createElement('td');
    td2.textContent = capturing === name ? 'Appuyez sur une touche…' : keymap[name];
    const td3 = document.createElement('td');
    const b = document.createElement('button');
    b.textContent = 'Changer';
    b.setAttribute('aria-label', 'Changer le raccourci : ' + ACTIONS[name][0]);
    b.onclick = () => { capturing = name; buildKeysTable(); };
    td3.appendChild(b);
    tr.append(td1, td2, td3);
    t.appendChild(tr);
  }
}
$('btnKeys').onclick = () => { buildKeysTable(); $('keysDialog').showModal(); };
$('btnKeysClose').onclick = () => { capturing = null; $('keysDialog').close(); };
$('btnKeysReset').onclick = () => {
  keymap = {};
  for (const k in ACTIONS) keymap[k] = ACTIONS[k][1];
  saveKeymap(); buildKeysTable();
};

/* ---------- Ouverture et affichage ---------- */
// Charge (ou recharge) un document à partir de ses octets.
async function loadBytes(bytes, opts = {}) {
  const { ann = state.ann, page = state.page, keepForm = false } = opts;
  const prevForm = keepForm && typeof captureForm === 'function' ? captureForm() : {};
  state.bytes = bytes;
  state.pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  state.ann = ann;
  state.textCache = {};
  state.query = '';
  state.page = Math.min(Math.max(1, page), state.pdf.numPages);
  $('pageInput').max = state.pdf.numPages;
  await render();
  buildOutline();
  if (typeof buildForm === 'function') buildForm(prevForm);
}
$('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    state.fileName = file.name.replace(/\.pdf$/i, '');
    state.recs = []; $('recList').innerHTML = '';
    await loadBytes(bytes, { ann: {}, page: 1 });
    say('Document ouvert : ' + state.pdf.numPages + ' pages.');
  } catch (err) {
    say('Impossible d\'ouvrir ce PDF : ' + err.message);
  }
});

async function render() {
  if (!state.pdf) return;
  const token = ++state.token;
  const page = await state.pdf.getPage(state.page);
  const vp = page.getViewport({ scale: state.scale });
  const dpr = window.devicePixelRatio || 1;
  const c = $('pdfCanvas'), a = $('annCanvas');
  c.width = vp.width * dpr; c.height = vp.height * dpr;
  c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
  a.width = vp.width; a.height = vp.height;
  a.style.width = vp.width + 'px'; a.style.height = vp.height + 'px';
  $('pageBox').style.width = vp.width + 'px';
  $('pageBox').style.height = vp.height + 'px';
  await page.render({
    canvasContext: c.getContext('2d'), viewport: vp,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
  }).promise;
  if (token !== state.token) return;
  const tl = $('textLayer');
  tl.innerHTML = '';
  const tc = await page.getTextContent();
  if (token !== state.token) return;
  const divs = [];
  await pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: divs }).promise;
  if (token !== state.token) return;
  if (state.query) {
    divs.forEach((d) => { if (d.textContent.toLowerCase().includes(state.query)) d.classList.add('hit'); });
  }
  drawAnn();
  $('pageInput').value = state.page;
  $('pageTotal').textContent = '/ ' + state.pdf.numPages;
}
function goPage(n) {
  if (!state.pdf || n < 1 || n > state.pdf.numPages) return;
  stopSpeaking();
  state.page = n;
  render();
}
function setScale(s) {
  state.scale = Math.min(4, Math.max(0.5, s));
  render();
}
$('btnPrev').onclick = () => goPage(state.page - 1);
$('btnNext').onclick = () => goPage(state.page + 1);
$('btnZoomIn').onclick = () => setScale(state.scale + 0.2);
$('btnZoomOut').onclick = () => setScale(state.scale - 0.2);
$('pageInput').onchange = (e) => goPage(parseInt(e.target.value, 10));
$('btnFit').onclick = async () => {
  if (!state.pdf) return;
  const page = await state.pdf.getPage(state.page);
  const w = page.getViewport({ scale: 1 }).width;
  setScale(($('viewer').clientWidth - 40) / w);
};

/* ---------- Table des matières ---------- */
async function buildOutline() {
  const ul = $('outlineList');
  ul.innerHTML = '';
  let outline = null;
  try { outline = await state.pdf.getOutline(); } catch (e) { /* ignore */ }
  if (!outline || !outline.length) { ul.innerHTML = '<li>Ce document n\'a pas de table des matières.</li>'; return; }
  const add = (items, depth) => {
    items.forEach((it) => {
      const li = document.createElement('li');
      li.style.paddingLeft = depth * 1 + 'rem';
      const b = document.createElement('button');
      b.textContent = it.title || '(sans titre)';
      b.onclick = async () => {
        try {
          let dest = it.dest;
          if (typeof dest === 'string') dest = await state.pdf.getDestination(dest);
          if (!dest) return;
          const idx = await state.pdf.getPageIndex(dest[0]);
          goPage(idx + 1);
        } catch (err) { say('Impossible d\'atteindre cette section.'); }
      };
      li.appendChild(b);
      ul.appendChild(li);
      if (it.items && it.items.length) add(it.items, depth + 1);
    });
  };
  add(outline, 0);
}

/* ---------- Recherche ---------- */
async function pageTextOf(p) {
  if (state.textCache[p] !== undefined) return state.textCache[p];
  const page = await state.pdf.getPage(p);
  const tc = await page.getTextContent();
  const t = tc.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('');
  state.textCache[p] = t;
  return t;
}
async function find(dir) {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  const q = $('searchInput').value.trim().toLowerCase();
  if (!q) return;
  state.query = q;
  const n = state.pdf.numPages;
  say('Recherche…');
  for (let i = 1; i <= n; i++) {
    const p = ((((state.page - 1 + dir * i) % n) + n) % n) + 1;
    if ((await pageTextOf(p)).toLowerCase().includes(q)) {
      state.page = p;
      await render();
      say('Trouvé à la page ' + p + '.');
      return;
    }
  }
  say('Aucun résultat pour « ' + q + ' ».');
  render();
}
$('btnFindNext').onclick = () => find(1);
$('btnFindPrev').onclick = () => find(-1);
$('searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey ? -1 : 1); } });

/* ---------- Lecture à voix haute avec vue lecture ---------- */
function fillVoices() {
  const sel = $('voice');
  const all = speechSynthesis.getVoices();
  const fr = all.filter((v) => v.lang.toLowerCase().startsWith('fr'));
  const list = fr.length ? fr : all;
  sel.innerHTML = '';
  list.forEach((v) => {
    const o = document.createElement('option');
    o.value = v.name; o.textContent = v.name + ' (' + v.lang + ')';
    sel.appendChild(o);
  });
  if (savedVoice && list.some((v) => v.name === savedVoice)) sel.value = savedVoice;
}
if ('speechSynthesis' in window) {
  fillVoices();
  speechSynthesis.onvoiceschanged = fillVoices;
}
function splitText(text) {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || [];
  const parts = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > 200 && cur) { parts.push(cur.trim()); cur = ''; }
    cur += s + ' ';
    while (cur.length > 300) {
      const cut = cur.lastIndexOf(' ', 250);
      parts.push(cur.slice(0, cut > 0 ? cut : 250).trim());
      cur = cur.slice(cut > 0 ? cut : 250);
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
function showReading(parts) {
  const rv = $('readView');
  rv.innerHTML = '';
  parts.forEach((t, i) => {
    const s = document.createElement('span');
    s.textContent = t + ' ';
    s.dataset.i = i;
    s.onclick = () => speakParts(i);
    rv.appendChild(s);
  });
}
function highlightPart(i) {
  const rv = $('readView');
  rv.querySelectorAll('span.current').forEach((s) => s.classList.remove('current'));
  const s = rv.children[i];
  if (s) { s.classList.add('current'); s.scrollIntoView({ block: 'nearest' }); }
}
// Voix du navigateur (de qualité variable selon le système)
function speakBrowser(start, id) {
  if (!('speechSynthesis' in window)) { say('La lecture vocale n\'est pas disponible dans ce navigateur.'); return; }
  const voice = speechSynthesis.getVoices().find((v) => v.name === $('voice').value);
  const parts = state.parts;
  for (let i = start; i < parts.length; i++) {
    const u = new SpeechSynthesisUtterance(parts[i]);
    u.lang = voice ? voice.lang : 'fr-CA';
    if (voice) u.voice = voice;
    u.rate = parseFloat($('rate').value);
    u.onstart = () => { if (id === state.speechId) highlightPart(i); };
    if (i === parts.length - 1) u.onend = () => { if (id === state.speechId) say('Lecture terminée.'); };
    speechSynthesis.speak(u);
  }
  say('Lecture en cours.');
}
function speakParts(start) {
  if (typeof unlockAudio === 'function') unlockAudio();
  stopSpeaking();
  const id = ++state.speechId;
  if ($('engine').value === 'piper' && window.piperTts && typeof speakPiper === 'function') {
    speakPiper(start, id);
  } else {
    if ($('engine').value === 'piper') say('Les voix naturelles ne sont pas encore chargées : voix du navigateur utilisée.');
    speakBrowser(start, id);
  }
}
function speak(text) {
  state.parts = splitText(text || '');
  showReading(state.parts);
  if (!state.parts.length) { say('Aucun texte à lire.'); return; }
  speakParts(0);
}
function stopSpeaking() {
  state.speechId++;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (state.audio) {
    try { state.audio.pause(); } catch (e) { /* ignore */ }
    state.audio = null;
    if (state.audioDone) state.audioDone();
  }
}
async function readCurrent() {
  if (typeof unlockAudio === 'function') unlockAudio();
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  const sel = window.getSelection().toString().trim();
  if (sel) { speak(sel); return; }
  const text = await pageTextOf(state.page);
  if (text.trim().length > 20) { speak(text); return; }
  say('Cette page ne contient pas de texte : reconnaissance en cours…');
  const ocr = await ocrPage();
  if (ocr) speak(ocr);
}
$('btnRead').onclick = readCurrent;
$('btnStop').onclick = () => { stopSpeaking(); say('Lecture arrêtée.'); };
$('btnReadOcr').onclick = () => speak($('ocrText').value);

/* ---------- Annotations ---------- */
document.querySelectorAll('input[name=tool]').forEach((r) => {
  r.onchange = () => {
    state.tool = r.value;
    $('annCanvas').style.pointerEvents = state.tool === 'select' ? 'none' : 'auto';
  };
});
function imgFor(url) {
  let img = state.imgCache[url];
  if (!img) {
    img = new Image();
    img.onload = () => drawAnn();
    img.src = url;
    state.imgCache[url] = img;
  }
  return img;
}
function drawShape(g, s, w, h) {
  g.save();
  if (s.type === 'note') {
    g.font = '16px sans-serif';
    const m = g.measureText(s.text).width + 12;
    g.fillStyle = '#fff7a8'; g.strokeStyle = '#333';
    g.fillRect(s.x * w, s.y * h, m, 26); g.strokeRect(s.x * w, s.y * h, m, 26);
    g.fillStyle = '#000'; g.fillText(s.text, s.x * w + 6, s.y * h + 18);
  } else if (s.type === 'text') {
    const px = s.size * w;
    g.font = px + 'px Helvetica, Arial, sans-serif';
    g.fillStyle = s.color;
    s.text.split('\n').forEach((ln, i) => g.fillText(ln, s.x * w, s.y * h + px * 0.9 + i * px * 1.2));
  } else if (s.type === 'image') {
    const img = imgFor(s.dataUrl);
    if (img.complete && img.naturalWidth) g.drawImage(img, s.x * w, s.y * h, s.w * w, s.h * h);
  } else if (s.type === 'pen') {
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = s.color; g.lineWidth = s.w * w;
    g.beginPath();
    s.points.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
    if (s.points.length === 1) g.lineTo(s.points[0].x * w + 0.1, s.points[0].y * h);
    g.stroke();
  } else {
    s.rects.forEach((r) => {
      if (s.type === 'highlight') {
        g.globalAlpha = 0.4; g.globalCompositeOperation = 'multiply';
        g.fillStyle = s.color;
        g.fillRect(r.x * w, r.y * h, r.w * w, r.h * h);
      } else {
        const y = s.type === 'underline' ? (r.y + r.h * 0.92) * h : (r.y + r.h * 0.55) * h;
        g.strokeStyle = s.color; g.lineWidth = Math.max(1.5, r.h * h * 0.08);
        g.beginPath(); g.moveTo(r.x * w, y); g.lineTo((r.x + r.w) * w, y); g.stroke();
      }
    });
  }
  g.restore();
}
function drawAnn() {
  const a = $('annCanvas'), g = a.getContext('2d');
  g.clearRect(0, 0, a.width, a.height);
  (state.ann[state.page] || []).forEach((s) => drawShape(g, s, a.width, a.height));
  if (state.drawing) drawShape(g, state.drawing, a.width, a.height);
}
function pos(e) {
  const r = $('annCanvas').getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
const ann = $('annCanvas');
ann.addEventListener('pointerdown', (e) => {
  if (!state.pdf) return;
  const p = pos(e);
  const list = () => (state.ann[state.page] ||= []);
  if (state.tool === 'note') {
    const text = window.prompt('Texte de la note :');
    if (text) { list().push({ type: 'note', x: p.x, y: p.y, text }); drawAnn(); }
    return;
  }
  if (state.tool === 'text') {
    const text = window.prompt('Texte à écrire dans la page (utilisez Entrée pour valider) :');
    if (text) { list().push({ type: 'text', x: p.x, y: p.y, text, size: 0.022, color: $('color').value }); drawAnn(); }
    return;
  }
  if (state.tool === 'sign') {
    if (!state.signature) { say('Créez d\'abord une signature avec le bouton « Créer ma signature ».'); return; }
    const a = $('annCanvas');
    const w = 0.25;
    const h = w * state.signature.aspect * (a.width / a.height);
    list().push({ type: 'image', x: Math.min(p.x, 1 - w), y: Math.min(p.y, 1 - h), w, h, dataUrl: state.signature.dataUrl });
    drawAnn();
    say('Signature placée.');
    return;
  }
  ann.setPointerCapture(e.pointerId);
  state.drawing = { type: 'pen', color: $('color').value, w: 0.003, points: [p] };
});
ann.addEventListener('pointermove', (e) => {
  if (!state.drawing) return;
  state.drawing.points.push(pos(e));
  drawAnn();
});
function endStroke() {
  if (!state.drawing) return;
  (state.ann[state.page] ||= []).push(state.drawing);
  state.drawing = null;
  drawAnn();
}
ann.addEventListener('pointerup', endStroke);
ann.addEventListener('pointercancel', endStroke);

function markSelection(type) {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) { say('Sélectionnez d\'abord du texte dans le document.'); return; }
  const range = sel.getRangeAt(0);
  const box = $('pageBox').getBoundingClientRect();
  const rects = [];
  Array.from($('textLayer').children).forEach((span) => {
    if (!range.intersectsNode(span)) return;
    const rr = document.createRange();
    rr.selectNodeContents(span);
    if (span.contains(range.startContainer)) rr.setStart(range.startContainer, range.startOffset);
    if (span.contains(range.endContainer)) rr.setEnd(range.endContainer, range.endOffset);
    const r = rr.getBoundingClientRect();
    const x = Math.max(r.left, box.left), y = Math.max(r.top, box.top);
    const x2 = Math.min(r.right, box.right), y2 = Math.min(r.bottom, box.bottom);
    if (x2 - x < 1 || y2 - y < 1) return;
    rects.push({ x: (x - box.left) / box.width, y: (y - box.top) / box.height, w: (x2 - x) / box.width, h: (y2 - y) / box.height });
  });
  if (!rects.length) { say('La sélection n\'est pas sur la page affichée.'); return; }
  (state.ann[state.page] ||= []).push({
    type, rects, text: sel.toString(),
    color: type === 'highlight' ? $('hlColor').value : $('color').value,
  });
  sel.removeAllRanges();
  drawAnn();
  say({ highlight: 'Texte surligné.', underline: 'Texte souligné.', strike: 'Texte barré.' }[type]);
}
$('btnHl').onclick = () => markSelection('highlight');
$('btnUl').onclick = () => markSelection('underline');
$('btnSt').onclick = () => markSelection('strike');

function undoAnn() {
  const list = state.ann[state.page];
  if (list && list.length) { list.pop(); drawAnn(); say('Dernière annotation annulée.'); }
}
$('btnUndo').onclick = undoAnn;
$('btnClear').onclick = () => {
  if ((state.ann[state.page] || []).length && window.confirm('Effacer toutes les annotations de cette page ?')) {
    state.ann[state.page] = []; drawAnn();
  }
};

/* ---------- Construction et enregistrement du PDF annoté ---------- */
function hexToArr(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function addAnnot(doc, page, dict) {
  const ref = doc.context.register(doc.context.obj(dict));
  const annots = page.node.Annots();
  if (annots) annots.push(ref);
  else page.node.set(PDFLib.PDFName.of('Annots'), doc.context.obj([ref]));
}
async function buildAnnotatedDoc() {
  const flatten = $('flatten').checked;
  const doc = await PDFLib.PDFDocument.load(state.bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const pages = doc.getPages();
  const hex = (s) => PDFLib.PDFHexString.fromText(s || '');
  const safe = (t) => Array.from(t).map((ch) => { try { font.encodeText(ch); return ch; } catch (e) { return '?'; } }).join('');
  const skipped = [];

  for (const [num, shapes] of Object.entries(state.ann)) {
    const p = pages[Number(num) - 1];
    if (!p || !shapes.length) continue;
    const rot = ((p.getRotation().angle % 360) + 360) % 360;
    const cb = p.getCropBox();
    const W = cb.width, H = cb.height, ox = cb.x, oy = cb.y;
    const swap = rot === 90 || rot === 270;
    const dW = swap ? H : W;          // largeur affichée de la page
    // Conversion (u,v) affichés (0..1, origine en haut à gauche) vers coordonnées PDF
    const M = (u, v) => {
      let x, y;
      if (rot === 0) { x = u * W; y = H - v * H; }
      else if (rot === 90) { x = v * W; y = u * H; }
      else if (rot === 180) { x = W - u * W; y = v * H; }
      else { x = W - v * W; y = H - u * H; }
      return [ox + x, oy + y];
    };
    const flat = flatten && rot === 0;

    for (const s of shapes) {
      const col = hexToArr(s.color || '#000000');
      if (s.type === 'note') {
        const [x, y] = M(s.x, s.y);
        if (flat) {
          const t = safe(s.text);
          const tw = font.widthOfTextAtSize(t, 12) + 8;
          p.drawRectangle({ x, y: y - 16, width: tw, height: 16, color: PDFLib.rgb(1, 0.97, 0.66), borderColor: PDFLib.rgb(0.2, 0.2, 0.2), borderWidth: 0.5 });
          p.drawText(t, { x: x + 4, y: y - 12, size: 12, font, color: PDFLib.rgb(0, 0, 0) });
        } else {
          addAnnot(doc, p, {
            Type: 'Annot', Subtype: 'Text', Rect: [x, y - 24, x + 24, y],
            Contents: hex(s.text), T: hex('Lecteur PDF accessible'), Name: 'Note', C: [1, 0.85, 0], F: 28,
          });
        }
      } else if (s.type === 'text') {
        if (rot !== 0) { skipped.push('texte p.' + num); continue; }
        const fs = s.size * W;
        s.text.split('\n').forEach((ln, i) => {
          const vbase = s.y + (s.size * 0.9 + i * s.size * 1.2) * (W / H);
          p.drawText(safe(ln), { x: ox + s.x * W, y: oy + H - vbase * H, size: fs, font, color: PDFLib.rgb(...col) });
        });
      } else if (s.type === 'image') {
        if (rot !== 0) { skipped.push('signature p.' + num); continue; }
        const bytes = await (await fetch(s.dataUrl)).arrayBuffer();
        const img = await doc.embedPng(bytes);
        p.drawImage(img, { x: ox + s.x * W, y: oy + H - (s.y + s.h) * H, width: s.w * W, height: s.h * H });
      } else if (s.type === 'pen') {
        if (flat) {
          for (let i = 1; i < s.points.length; i++) {
            const [x1, y1] = M(s.points[i - 1].x, s.points[i - 1].y);
            const [x2, y2] = M(s.points[i].x, s.points[i].y);
            p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: s.w * dW, color: PDFLib.rgb(...col), lineCap: PDFLib.LineCapStyle.Round });
          }
        } else {
          const pts = s.points.length === 1 ? [s.points[0], s.points[0]] : s.points;
          const flatPts = [];
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          pts.forEach((q) => {
            const [x, y] = M(q.x, q.y);
            flatPts.push(x, y);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          });
          const pad = s.w * dW;
          addAnnot(doc, p, {
            Type: 'Annot', Subtype: 'Ink', Rect: [minX - pad, minY - pad, maxX + pad, maxY + pad],
            InkList: [flatPts], C: col, BS: { W: s.w * dW }, F: 4, T: hex('Lecteur PDF accessible'),
          });
        }
      } else {
        // surlignage, soulignement, barré
        if (flat) {
          s.rects.forEach((r) => {
            const x = ox + r.x * W, w = r.w * W, h = r.h * H, y = oy + H - (r.y + r.h) * H;
            if (s.type === 'highlight') {
              p.drawRectangle({ x, y, width: w, height: h, color: PDFLib.rgb(...col), opacity: 0.4 });
            } else {
              const ly = s.type === 'underline' ? y + h * 0.08 : y + h * 0.45;
              p.drawLine({ start: { x, y: ly }, end: { x: x + w, y: ly }, thickness: Math.max(0.8, h * 0.07), color: PDFLib.rgb(...col) });
            }
          });
        } else {
          const quads = [];
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          s.rects.forEach((r) => {
            [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].forEach(([u, v]) => {
              const [x, y] = M(u, v);
              quads.push(x, y);
              minX = Math.min(minX, x); maxX = Math.max(maxX, x);
              minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            });
          });
          addAnnot(doc, p, {
            Type: 'Annot',
            Subtype: { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut' }[s.type],
            Rect: [minX, minY, maxX, maxY], QuadPoints: quads, C: col, F: 4,
            Contents: hex(s.text), T: hex('Lecteur PDF accessible'),
          });
        }
      }
    }
  }

  if (typeof applyFormValues === 'function') await applyFormValues(doc);

  let attached = 0;
  if ($('attach').checked) {
    for (const r of state.recs) {
      await doc.attach(new Uint8Array(await r.blob.arrayBuffer()), r.name, {
        mimeType: (r.blob.type || 'audio/webm').split(';')[0],
        description: 'Réponse orale (page ' + r.page + ')',
        creationDate: new Date(), modificationDate: new Date(),
      });
      attached++;
    }
  }
  return { doc, skipped, attached };
}
async function exportPdf() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  try {
    say('Préparation du PDF…');
    const { doc, skipped, attached } = await buildAnnotatedDoc();
    const out = await doc.save();
    download(new Blob([out], { type: 'application/pdf' }), state.fileName + '-annote.pdf');
    let msg = 'PDF enregistré.';
    if (attached) msg += ' ' + attached + ' enregistrement(s) joint(s).';
    if (skipped.length) msg += ' Non inclus (page pivotée) : ' + skipped.join(', ') + '.';
    say(msg);
  } catch (err) {
    say('Échec de l\'enregistrement : ' + err.message);
  }
}
$('btnExport').onclick = exportPdf;
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- OCR (Tesseract.js, en français, dans le navigateur) ---------- */
async function ocrPage() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return ''; }
  try {
    say('Reconnaissance du texte en cours… (le premier lancement télécharge la langue)');
    const page = await state.pdf.getPage(state.page);
    const vp = page.getViewport({ scale: 2 });
    const cv = document.createElement('canvas');
    cv.width = vp.width; cv.height = vp.height;
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    const res = await Tesseract.recognize(cv, 'fra', {
      logger: (m) => { if (m.status === 'recognizing text') say('OCR : ' + Math.round(m.progress * 100) + ' %'); },
    });
    $('ocrText').value = res.data.text;
    say('Reconnaissance terminée.');
    return res.data.text;
  } catch (err) {
    say('Échec de l\'OCR : ' + err.message);
    return '';
  }
}
$('btnOcr').onclick = () => { ocrPage(); };

/* ---------- Enregistrement des réponses orales ---------- */
async function toggleRecording() {
  const btn = $('btnRec');
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recChunks = [];
    const recPage = state.page;
    const rec = new MediaRecorder(stream);
    state.recorder = rec;
    rec.ondataavailable = (e) => state.recChunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(state.recChunks, { type: rec.mimeType });
      const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
      const name = state.fileName + '-reponse-p' + recPage + '-' + (state.recs.length + 1) + '.' + ext;
      state.recs.push({ name, blob, page: recPage });
      const li = document.createElement('li');
      const audio = document.createElement('audio');
      audio.controls = true; audio.src = URL.createObjectURL(blob);
      audio.setAttribute('aria-label', 'Enregistrement, page ' + recPage);
      const b = document.createElement('button');
      b.textContent = 'Télécharger ' + name;
      b.onclick = () => download(blob, name);
      li.append(audio, b);
      $('recList').appendChild(li);
      btn.textContent = 'Démarrer l\'enregistrement';
      btn.setAttribute('aria-pressed', 'false');
      say('Enregistrement terminé (page ' + recPage + ').');
    };
    rec.start();
    btn.textContent = 'Arrêter l\'enregistrement';
    btn.setAttribute('aria-pressed', 'true');
    say('Enregistrement en cours.');
  } catch (err) {
    say('Microphone inaccessible : ' + err.message);
  }
}
$('btnRec').onclick = toggleRecording;

loadSettings();
