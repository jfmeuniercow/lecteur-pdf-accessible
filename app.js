'use strict';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const $ = (id) => document.getElementById(id);
const state = {
  pdf: null, bytes: null, fileName: 'document',
  page: 1, scale: 1.3, tool: 'select',
  ann: {},            // { numeroDePage: [formes] } (coordonnées normalisées 0..1)
  drawing: null, token: 0,
  recorder: null, chunks: [], recCount: 0,
};

function say(msg) { $('status').textContent = msg; }

/* ---------- Raccourcis clavier personnalisables ---------- */
const ACTIONS = {
  prev: ['Page précédente', 'Alt+J'],
  next: ['Page suivante', 'Alt+K'],
  zoomIn: ['Zoom avant', 'Alt+='],
  zoomOut: ['Zoom arrière', 'Alt+-'],
  read: ['Lire à voix haute', 'Alt+R'],
  stop: ['Arrêter la lecture', 'Alt+S'],
  ocr: ['Reconnaissance de texte', 'Alt+O'],
  rec: ['Enregistrement oral', 'Alt+M'],
  undo: ['Annuler la dernière annotation', 'Alt+Z'],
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
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null;
  parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
  return parts.join('+');
}
function runAction(name) {
  const fn = {
    prev: () => goPage(state.page - 1), next: () => goPage(state.page + 1),
    zoomIn: () => setScale(state.scale + 0.2), zoomOut: () => setScale(state.scale - 0.2),
    read: readCurrent, stop: stopSpeaking, ocr: runOcr, rec: toggleRecording, undo: undoAnn,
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
$('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    state.bytes = new Uint8Array(await file.arrayBuffer());
    state.fileName = file.name.replace(/\.pdf$/i, '');
    state.pdf = await pdfjsLib.getDocument({ data: state.bytes.slice() }).promise;
    state.page = 1; state.ann = {};
    say('Document ouvert : ' + state.pdf.numPages + ' pages.');
    await render();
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
  const ctx = c.getContext('2d');
  await page.render({
    canvasContext: ctx, viewport: vp,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
  }).promise;
  if (token !== state.token) return;
  const tl = $('textLayer');
  tl.innerHTML = '';
  const tc = await page.getTextContent();
  if (token !== state.token) return;
  pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: [] });
  drawAnn();
  $('pageLabel').textContent = 'Page ' + state.page + ' sur ' + state.pdf.numPages;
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

/* ---------- Affichage : thème, taille, inversion ---------- */
$('theme').onchange = (e) => {
  document.body.classList.remove('theme-clair', 'theme-sombre', 'theme-contraste');
  document.body.classList.add(e.target.value);
};
$('uiSize').oninput = (e) => { document.documentElement.style.fontSize = e.target.value + 'px'; };
$('invert').onchange = (e) => document.body.classList.toggle('invert', e.target.checked);

/* ---------- Lecture à voix haute ---------- */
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
}
if ('speechSynthesis' in window) {
  fillVoices();
  speechSynthesis.onvoiceschanged = fillVoices;
}
function splitText(text) {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || [text];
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
function speak(text) {
  stopSpeaking();
  if (!('speechSynthesis' in window)) { say('La lecture vocale n\'est pas disponible dans ce navigateur.'); return; }
  if (!text.trim()) { say('Aucun texte à lire. Essayez la reconnaissance de texte (OCR).'); return; }
  const voice = speechSynthesis.getVoices().find((v) => v.name === $('voice').value);
  splitText(text).forEach((part) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = voice ? voice.lang : 'fr-CA';
    if (voice) u.voice = voice;
    u.rate = parseFloat($('rate').value);
    speechSynthesis.speak(u);
  });
  say('Lecture en cours.');
}
function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
async function pageText() {
  const page = await state.pdf.getPage(state.page);
  const tc = await page.getTextContent();
  return tc.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(' ');
}
async function readCurrent() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  const sel = window.getSelection().toString().trim();
  speak(sel || await pageText());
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
function drawShape(g, s, w, h) {
  if (s.type === 'note') {
    g.save();
    g.font = '16px sans-serif';
    const m = g.measureText(s.text).width + 12;
    g.fillStyle = '#fff7a8'; g.strokeStyle = '#333';
    g.fillRect(s.x * w, s.y * h, m, 26); g.strokeRect(s.x * w, s.y * h, m, 26);
    g.fillStyle = '#000'; g.fillText(s.text, s.x * w + 6, s.y * h + 18);
    g.restore();
    return;
  }
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = s.color;
  g.globalAlpha = s.type === 'highlight' ? 0.35 : 1;
  g.lineWidth = s.w * w;
  g.beginPath();
  s.points.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
  if (s.points.length === 1) g.lineTo(s.points[0].x * w + 0.1, s.points[0].y * h);
  g.stroke();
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
  if (state.tool === 'note') {
    const text = window.prompt('Texte de la note :');
    if (text) {
      (state.ann[state.page] ||= []).push({ type: 'note', x: p.x, y: p.y, text });
      drawAnn();
    }
    return;
  }
  ann.setPointerCapture(e.pointerId);
  state.drawing = {
    type: state.tool, color: $('color').value,
    w: state.tool === 'highlight' ? 0.02 : 0.003, points: [p],
  };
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

function undoAnn() {
  const list = state.ann[state.page];
  if (list && list.length) { list.pop(); drawAnn(); say('Dernière annotation annulée.'); }
}
$('btnUndo').onclick = undoAnn;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
async function exportPdf() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
  try {
    const doc = await PDFLib.PDFDocument.load(state.bytes);
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const pages = doc.getPages();
    for (const [num, shapes] of Object.entries(state.ann)) {
      const p = pages[Number(num) - 1];
      if (!p) continue;
      const { width: W, height: H } = p.getSize();
      for (const s of shapes) {
        if (s.type === 'note') {
          const text = s.text.normalize('NFC').replace(/[^\x20-\x7E -ÿ]/g, '?');
          const tw = font.widthOfTextAtSize(text, 12) + 8;
          const y = H - s.y * H - 16;
          p.drawRectangle({ x: s.x * W, y, width: tw, height: 16, color: PDFLib.rgb(1, 0.97, 0.66), borderColor: PDFLib.rgb(0.2, 0.2, 0.2), borderWidth: 0.5 });
          p.drawText(text, { x: s.x * W + 4, y: y + 4, size: 12, font, color: PDFLib.rgb(0, 0, 0) });
          continue;
        }
        const color = hexToRgb(s.color);
        const opacity = s.type === 'highlight' ? 0.35 : 1;
        const pts = s.points.length === 1 ? [s.points[0], s.points[0]] : s.points;
        for (let i = 1; i < pts.length; i++) {
          p.drawLine({
            start: { x: pts[i - 1].x * W, y: H - pts[i - 1].y * H },
            end: { x: pts[i].x * W, y: H - pts[i].y * H },
            thickness: s.w * W, color, opacity, lineCap: PDFLib.LineCapStyle.Round,
          });
        }
      }
    }
    const out = await doc.save();
    download(new Blob([out], { type: 'application/pdf' }), state.fileName + '-annote.pdf');
    say('PDF annoté enregistré.');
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
async function runOcr() {
  if (!state.pdf) { say('Ouvrez d\'abord un PDF.'); return; }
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
  } catch (err) {
    say('Échec de l\'OCR : ' + err.message);
  }
}
$('btnOcr').onclick = runOcr;

/* ---------- Enregistrement des réponses orales ---------- */
async function toggleRecording() {
  const btn = $('btnRec');
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.chunks = [];
    state.recorder = new MediaRecorder(stream);
    state.recorder.ondataavailable = (e) => state.chunks.push(e.data);
    state.recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(state.chunks, { type: state.recorder.mimeType });
      const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
      const name = state.fileName + '-reponse-' + (++state.recCount) + '.' + ext;
      const li = document.createElement('li');
      const audio = document.createElement('audio');
      audio.controls = true; audio.src = URL.createObjectURL(blob);
      const b = document.createElement('button');
      b.textContent = 'Télécharger ' + name;
      b.onclick = () => download(blob, name);
      li.append(audio, b);
      $('recList').appendChild(li);
      btn.textContent = 'Démarrer l\'enregistrement';
      btn.setAttribute('aria-pressed', 'false');
      say('Enregistrement terminé.');
    };
    state.recorder.start();
    btn.textContent = 'Arrêter l\'enregistrement';
    btn.setAttribute('aria-pressed', 'true');
    say('Enregistrement en cours.');
  } catch (err) {
    say('Microphone inaccessible : ' + err.message);
  }
}
$('btnRec').onclick = toggleRecording;
