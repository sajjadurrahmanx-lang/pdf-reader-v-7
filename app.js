const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const $ = id => document.getElementById(id);
const main = document.querySelector('main'), aside = document.querySelector('aside');
let lib, pdf, pages = [], cur = 1, zoom = 1, key = '', marks = [], gen = 0, texts = [], found = [], at = -1, term = '';

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const norm = s => s.normalize('NFC').toLowerCase();

const io = new IntersectionObserver(es => es.forEach(e => {
  const p = pages[e.target.dataset.n - 1];
  if (!p) return;
  p.near = e.isIntersecting;
  p.near ? render(p) : clear(p);
}), { root: main, rootMargin: '800px 0px' });

async function openFile(file) {
  if (!file || (dirty && !confirm('আপনার পরিবর্তন এখনো নামানো হয়নি। তবুও অন্য ফাইল খুলবেন?'))) return;
  try {
    if (!lib) { lib = await import(CDN + 'legacy/build/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = CDN + 'legacy/build/pdf.worker.min.mjs'; }
    const task = lib.getDocument({ data: await file.arrayBuffer(), cMapUrl: CDN + 'cmaps/', cMapPacked: true, standardFontDataUrl: CDN + 'standard_fonts/', isEvalSupported: false });
    task.onPassword = (give, why) => { const pw = prompt(why === 2 ? 'পাসওয়ার্ড ভুল। আবার দিন:' : 'এই PDF-এর পাসওয়ার্ড দিন:'); pw === null ? task.destroy() : give(pw); };
    const doc = await task.promise;
    const first = await doc.getPage(1);
    gen++; io.disconnect(); pages.forEach(clear); pdf?.destroy(); pdf = doc; dirty = false; fileName = file.name;
    key = 'doc:' + doc.fingerprints[0];
    const saved = load(key, {});
    marks = saved.marks || []; notes = load('notes:' + doc.fingerprints[0], []); $('selbar').hidden = true; texts = []; found = []; at = -1; term = ''; $('q').value = ''; $('hits').textContent = '';
    main.replaceChildren();
    const size = first.getViewport({ scale: 1 });
    pages = Array.from({ length: doc.numPages }, (_, i) => {
      const box = el('div', { className: 'page' }); box.dataset.n = i + 1; main.append(box);
      return { n: i + 1, box, size, page: i ? null : first };
    });
    groups = await radioGroups(doc); zoom = 1; layout(); go(saved.page || 1); drawMarks(); listNotes(); toc();
    document.title = file.name;
  } catch (e) { alert('ফাইলটি খোলা যায়নি। ফাইলটি সঠিক PDF কি না এবং নেট সংযোগ দেখুন।'); console.error(e); }
}

const scaleOf = p => Math.max(.1, (main.clientWidth - 28) / p.size.width) * zoom;
function resize(p) { const s = scaleOf(p); p.box.style.width = p.size.width * s + 'px'; p.box.style.height = p.size.height * s + 'px'; }
function layout() {
  if (!pdf) return;
  const keep = cur;
  io.disconnect();
  pages.forEach(p => { clear(p); resize(p); });
  go(keep);
  pages.forEach(p => io.observe(p.box));
}
function clear(p) { p.task?.cancel(); p.task = null; p.drawn = false; p.vp = null; p.run = (p.run || 0) + 1; p.box.replaceChildren(); }

async function render(p) {
  if (p.drawn) return;
  p.drawn = true;
  const g = gen, run = p.run = (p.run || 0) + 1, stale = () => g !== gen || run !== p.run;
  try {
    p.page ??= await pdf.getPage(p.n);
    if (stale()) return;
    const real = p.page.getViewport({ scale: 1 });
    if (real.width !== p.size.width || real.height !== p.size.height) { p.size = real; resize(p); }
    const s = scaleOf(p), vp = p.page.getViewport({ scale: s });
    const q = Math.min(devicePixelRatio || 1, 2, Math.sqrt(12e6 / (vp.width * vp.height)));
    const canvas = el('canvas', { width: vp.width * q, height: vp.height * q });
    p.task = p.page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: [q, 0, 0, q, 0, 0], annotationMode: lib.AnnotationMode.ENABLE_FORMS });
    await p.task.promise;
    if (stale()) return;
    const layer = el('div', { className: 'textLayer' });
    p.box.style.setProperty('--scale-factor', s);
    p.box.replaceChildren(canvas, layer);
    const text = new lib.TextLayer({ textContentSource: await p.page.getTextContent(), container: layer, viewport: vp });
    await text.render();
    if (stale()) return;
    p.spans = text.textDivs; highlight(p); p.vp = vp; paint(p);
    for (const a of await p.page.getAnnotations()) {
      if (stale()) return;
      if (a.subtype === 'Widget') { field(p, vp, a); continue; }
      if (a.subtype !== 'Link' || !(a.url || a.dest)) continue;
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
      const link = el('a', { className: 'link', href: a.url || '#', target: '_blank', rel: 'noopener noreferrer' });
      Object.assign(link.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
      if (!a.url) link.onclick = e => { e.preventDefault(); goDest(a.dest); };
      p.box.append(link);
    }
  } catch (e) { if (e?.name !== 'RenderingCancelledException') { p.drawn = false; console.error(e); } }
}

function setCur(n) {
  cur = n; $('page').value = n; $('total').textContent = '/ ' + pages.length;
  $('ribbon').style.width = n / pages.length * 100 + '%';
  $('mark').textContent = marks.includes(n) ? '★' : '☆';
  save(key, { page: n, marks });
}
function go(n) {
  if (!pdf) return;
  n = Math.min(pages.length, Math.max(1, Math.round(+n) || 1));
  main.scrollTop = pages[n - 1].box.offsetTop - 14;
  setCur(n);
}
async function goDest(d) {
  try { if (typeof d === 'string') d = await pdf.getDestination(d); go(1 + (typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0])); } catch {}
}
main.addEventListener('scroll', () => {
  if (!pdf) return;
  const y = main.scrollTop + main.clientHeight / 3;
  let lo = 0, hi = pages.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; pages[m].box.offsetTop <= y ? lo = m : hi = m - 1; }
  if (lo + 1 !== cur) setCur(lo + 1);
}, { passive: true });

function drawMarks() {
  $('marks').replaceChildren(...marks.map(n => el('button', { textContent: 'পাতা ' + n, onclick: () => go(n) })));
}
function toggleMark() {
  if (!pdf) return;
  marks = marks.includes(cur) ? marks.filter(n => n !== cur) : [...marks, cur].sort((a, b) => a - b);
  setCur(cur); drawMarks();
}
async function toc() {
  const g = gen, items = await pdf.getOutline() || [], list = [];
  const walk = (a, depth) => a.forEach(i => {
    const b = el('button', { textContent: i.title, onclick: () => goDest(i.dest) });
    b.style.paddingLeft = 8 + depth * 14 + 'px'; list.push(b); walk(i.items, depth + 1);
  });
  walk(items, 0);
  if (g === gen) $('toc').replaceChildren(...(list.length ? list : ['এই ফাইলে সূচিপত্র নেই।']));
}

function highlight(p) { p.spans?.forEach(s => s.classList.toggle('hit', !!term && norm(s.textContent).includes(term))); }
async function search(back) {
  const t = norm($('q').value.trim());
  if (!pdf || !t) { term = ''; pages.forEach(highlight); $('hits').textContent = ''; return; }
  if (t !== term) {
    term = t; found = []; at = -1; const g = gen;
    for (let i = 0; i < pages.length; i++) {
      $('hits').textContent = 'খোঁজা হচ্ছে ' + (i + 1) + '/' + pages.length;
      texts[i] ??= norm((await (await pdf.getPage(i + 1)).getTextContent()).items.map(x => x.str + (x.hasEOL ? ' ' : '')).join(''));
      if (g !== gen || t !== term) return;
      if (texts[i].includes(t)) found.push(i + 1);
    }
    pages.forEach(highlight);
  }
  if (!found.length) { $('hits').textContent = 'পাওয়া যায়নি'; return; }
  at = at < 0 ? 0 : (at + (back ? -1 : 1) + found.length) % found.length;
  go(found[at]);
  $('hits').textContent = (at + 1) + '/' + found.length + ' পাতা';
}

function setZoom(z) { zoom = Math.min(5, Math.max(.3, z)); layout(); }
function night(on) { document.body.classList.toggle('night', on); save('night', on); }

$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('prev').onclick = () => go(cur - 1); $('next').onclick = () => go(cur + 1);
$('page').onchange = e => go(e.target.value);
$('in').onclick = () => setZoom(zoom * 1.25); $('out').onclick = () => setZoom(zoom / 1.25); $('fit').onclick = () => setZoom(1);
$('mark').onclick = toggleMark;
$('theme').onclick = () => night(!document.body.classList.contains('night'));
$('side').onclick = () => { aside.hidden = !aside.hidden; };
$('q').onkeydown = e => { if (e.key === 'Enter') search(e.shiftKey); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (!$('editor').open) openFile(e.dataTransfer.files[0]); });
addEventListener('keydown', e => {
  if ($('editor').open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input') || (e.key === ' ' && e.target.matches('button,a'))) return;
  if (e.key === ' ') { e.preventDefault(); main.scrollBy({ top: (e.shiftKey ? -1 : 1) * (main.clientHeight - 48) }); }
  else if (e.key === 'ArrowRight') go(cur + 1);
  else if (e.key === 'ArrowLeft') go(cur - 1);
  else if (e.key === 'b') toggleMark();
  else if (e.key === 'd') $('theme').click();
});
let width = main.clientWidth, timer;
new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => { if (main.clientWidth !== width) { width = main.clientWidth; layout(); } }, 150); }).observe(main);
night(load('night', matchMedia('(prefers-color-scheme: dark)').matches));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---- highlights and notes: rectangles are stored in PDF units, so zoom does not move them ---- */
let notes = [], picked = [];
function paint(p) {
  if (!p.vp) return;
  p.box.querySelectorAll('.hl,.pin').forEach(n => n.remove());
  for (const note of notes) for (const part of note.parts.filter(x => x.page === p.n)) {
    part.rects.forEach((r, i) => {
      const [a, b, c, d] = p.vp.convertToViewportRectangle(r);
      const mark = el('div', { className: 'hl' });
      Object.assign(mark.style, { left: Math.min(a, c) + 'px', top: Math.min(b, d) + 'px', width: Math.abs(c - a) + 'px', height: Math.abs(d - b) + 'px', background: note.color });
      p.box.append(mark);
      if (i === 0 && note.text && part === note.parts[0]) {
        const pin = el('button', { className: 'pin', textContent: '✎', title: note.text, onclick: () => editNote(note) });
        Object.assign(pin.style, { left: Math.max(a, c) + 'px', top: Math.min(b, d) + 'px' });
        p.box.append(pin);
      }
    });
  }
}
function keepNotes() {
  try { localStorage.setItem('notes:' + pdf.fingerprints[0], JSON.stringify(notes)); }
  catch { alert('জায়গা না থাকায় নোট সেভ করা যায়নি।'); }
  pages.forEach(paint); listNotes();
}
function editNote(note) {
  const text = prompt('নোট লিখুন:', note.text);
  if (text !== null) { note.text = text.trim(); keepNotes(); }
}
function listNotes() {
  $('notes').replaceChildren(...[...notes].sort((a, b) => a.parts[0].page - b.parts[0].page).map(note => {
    const row = el('div', { className: 'note' });
    row.style.borderColor = note.color;
    row.append(
      el('button', { textContent: 'পাতা ' + note.parts[0].page + ': ' + (note.text || note.quote), onclick: () => go(note.parts[0].page) }),
      el('button', { className: 'small', textContent: '✎', title: 'নোট সম্পাদনা', onclick: () => editNote(note) }),
      el('button', { className: 'small', textContent: '✕', title: 'মুছুন', onclick: () => { if (confirm('এই হাইলাইটটি মুছবেন?')) { notes = notes.filter(n => n !== note); keepNotes(); } } }));
    return row;
  }));
}
function readSelection() {
  const sel = getSelection(), parts = [];
  if (!sel.rangeCount || sel.isCollapsed) return parts;
  const range = sel.getRangeAt(0);
  for (const p of pages) {
    if (!p.vp) continue;
    const box = p.box.getBoundingClientRect(), rects = [];
    for (const span of p.spans || []) {
      const node = span.firstChild;
      if (!node || !range.intersectsNode(node)) continue;
      const piece = document.createRange();
      piece.selectNodeContents(node);
      if (node === range.startContainer) piece.setStart(node, range.startOffset);
      if (node === range.endContainer) piece.setEnd(node, range.endOffset);
      for (const r of piece.getClientRects()) if (r.width > 1) rects.push([
        ...p.vp.convertToPdfPoint(r.left - box.left, r.top - box.top),
        ...p.vp.convertToPdfPoint(r.right - box.left, r.bottom - box.top)]);
    }
    if (rects.length) parts.push({ page: p.n, rects });
  }
  return parts;
}
let selTimer;
document.addEventListener('selectionchange', () => {
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const parts = readSelection();
    $('selbar').hidden = !parts.length;
    if (parts.length) picked = { parts, quote: getSelection().toString().replace(/\s+/g, ' ').slice(0, 80) };
  }, 200);
});
$('selbar').onpointerdown = e => e.preventDefault();   // keep the text selected while tapping a colour
$('selbar').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const note = { ...picked, color: b.dataset.color || '#ffd84d', text: '' };
  notes.push(note);
  getSelection().removeAllRanges(); $('selbar').hidden = true;
  if (b.dataset.color) keepNotes(); else { keepNotes(); editNote(note); }
};

/* ---- form filling: values live in pdf.js annotationStorage until the PDF is downloaded ---- */
let dirty = false, fileName = '', groups = {};
function field(p, vp, a) {
  const store = pdf.annotationStorage;
  const saved = (id, fallback) => store.getRawValue(id)?.value ?? fallback;
  let input;
  if (a.fieldType === 'Tx') {
    input = el(a.multiLine ? 'textarea' : 'input', { value: saved(a.id, a.fieldValue || '') });
    if (a.maxLen) input.maxLength = a.maxLen;
    if (a.password) input.type = 'password';
  } else if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) {
    const on = a.checkBox ? a.fieldValue && a.fieldValue !== 'Off' : a.fieldValue === a.buttonValue;
    input = el('input', { type: a.checkBox ? 'checkbox' : 'radio', name: a.fieldName, checked: !!saved(a.id, on) });
    input.dataset.id = a.id;
  } else if (a.fieldType === 'Ch') {
    input = el('select', { multiple: !!a.multiSelect });
    const now = [].concat(saved(a.id, a.fieldValue) || []);
    for (const o of a.options) input.add(new Option(o.displayValue, o.exportValue, false, now.includes(o.exportValue)));
    if (!now.length) input.selectedIndex = -1;
  } else return;
  const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect), height = Math.abs(y2 - y1);
  input.className = 'field';
  input.disabled = !!a.readOnly;
  input.setAttribute('aria-label', a.alternativeText || a.fieldName || 'ফর্মের ঘর');
  Object.assign(input.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: height + 'px', fontSize: Math.max(8, Math.min(height * .65, 14 * vp.scale)) + 'px' });
  const changed = () => {
    dirty = true;
    if (input.type === 'radio') {
      store.setValue(a.id, { value: true });
      for (const other of groups[a.fieldName] || []) if (other !== a.id) store.setValue(other, { value: false });
    } else if (input.type === 'checkbox') store.setValue(a.id, { value: input.checked });
    else if (input.multiple) store.setValue(a.id, { value: [...input.selectedOptions].map(o => o.value) });
    else store.setValue(a.id, { value: input.value });
  };
  input.oninput = changed; input.onchange = changed;
  p.box.append(input);
}
// every button of a radio group has to be told when another one is chosen, even on pages not drawn yet
async function radioGroups(doc) {
  const groups = {};
  for (const list of Object.values(await doc.getFieldObjects() || {})) for (const f of list) if (f.type === 'radiobutton') (groups[f.name] ||= []).push(f.id);
  return groups;
}
async function download() {
  if (!pdf) return;
  try {
    const bytes = await pdf.saveDocument();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    el('a', { href: url, download: fileName.replace(/\.pdf$/i, '') + '-filled.pdf' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    dirty = false;
  } catch (e) { alert('PDF তৈরি করা যায়নি।'); console.error(e); }
}

/* ---- printing: each chosen page becomes a 150 dpi picture with highlights and form values ---- */
let printing = false, cancelled = false;
function pageList(text, total) {
  const out = new Set();
  for (const part of text.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) return null;
    const a = +m[1], b = +(m[2] || m[1]);
    if (a < 1 || b > total || a > b) return null;
    for (let i = a; i <= b; i++) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}
function endPrint() {
  document.querySelectorAll('#printarea img').forEach(i => URL.revokeObjectURL(i.src));
  $('printarea').replaceChildren();
}
async function printDoc() {
  if (!pdf || printing) return;
  const answer = prompt('কোন পাতা প্রিন্ট করবেন? যেমন: 1-3, 5', '1-' + pages.length);
  if (answer === null) return;
  const list = pageList(answer, pages.length);
  if (!list) { alert('পাতার নম্বর ঠিক নেই।'); return; }
  if (list.length > 100 && !confirm(list.length + ' পাতা তৈরি করতে অনেক সময় ও মেমরি লাগবে। চালিয়ে যাবেন?')) return;
  printing = true; cancelled = false; endPrint();
  const g = gen;
  try {
    for (const [i, n] of list.entries()) {
      $('hits').textContent = 'প্রিন্ট তৈরি ' + (i + 1) + '/' + list.length + ' (বাতিল: Esc)';
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: 150 / 72 });
      const fit = Math.min(1, Math.sqrt(12e6 / (vp.width * vp.height)));
      const view = page.getViewport({ scale: 150 / 72 * fit });
      const canvas = el('canvas', { width: view.width, height: view.height }), ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport: view, intent: 'print', annotationMode: lib.AnnotationMode.ENABLE_STORAGE }).promise;
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = .45;
      for (const note of notes) for (const part of note.parts.filter(x => x.page === n)) for (const r of part.rects) {
        const [a, b, c, d] = view.convertToViewportRectangle(r);
        ctx.fillStyle = note.color; ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      }
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .92));
      canvas.width = canvas.height = 0;
      if (cancelled || g !== gen) { endPrint(); return; }
      const img = el('img', { src: URL.createObjectURL(blob), alt: '' });
      $('printarea').append(img);
      await img.decode();
    }
    window.print();
  } catch (e) { endPrint(); alert('প্রিন্ট তৈরি করা যায়নি।'); console.error(e); }
  finally { printing = false; $('hits').textContent = ''; }
}
$('print').onclick = printDoc;
$('save').onclick = download;
addEventListener('afterprint', endPrint);
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
addEventListener('keydown', e => {
  if (e.key === 'Escape') cancelled = true;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); if (!$('editor').open) printDoc(); }
});

/* ---- page editing: order, rotation and merging are only a list until the new PDF is built (pdf-lib) ---- */
let sources = [], items = [], building = false;
function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve();
  return new Promise((ok, fail) => {
    const tag = el('script', { src: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js', integrity: 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI', crossOrigin: 'anonymous', onload: ok });
    tag.onerror = () => { tag.remove(); fail(new Error('pdf-lib')); };
    document.head.append(tag);
  });
}
const status = text => { $('estatus').textContent = text; };
async function addSource(bytes, view) {
  const doc = await PDFLib.PDFDocument.load(bytes);        // throws for password protected files
  const src = sources.push({ doc, view: view || await lib.getDocument({ data: bytes.slice(0), cMapUrl: CDN + 'cmaps/', cMapPacked: true, standardFontDataUrl: CDN + 'standard_fonts/', isEvalSupported: false }).promise }) - 1;
  for (let i = 0; i < doc.getPageCount(); i++) items.push({ src, index: i, turn: 0, picked: false });
}
async function openEditor() {
  if (!pdf) { alert('আগে একটি PDF খুলুন।'); return; }
  try {
    await loadPdfLib();
    sources = []; items = [];
    await addSource(dirty ? await pdf.saveDocument() : await pdf.getData(), pdf);
    drawItems(); status(''); $('editor').showModal();
  } catch (e) { console.error(e); alert('এই ফাইলটি সম্পাদনা করা যাচ্ছে না। পাসওয়ার্ড দেওয়া PDF সমর্থিত নয়, আর প্রথমবার নেট সংযোগ লাগে।'); }
}
const thumbs = new IntersectionObserver(list => list.forEach(async e => {
  if (!e.isIntersecting) return;
  thumbs.unobserve(e.target);
  const { item } = e.target;
  try {
    const page = await sources[item.src].view.getPage(item.index + 1);
    const base = page.getViewport({ scale: 1, rotation: (page.rotate + item.turn) % 360 });
    const vp = page.getViewport({ scale: 150 / Math.max(base.width, base.height), rotation: base.rotation });
    const canvas = el('canvas', { width: vp.width, height: vp.height });
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    e.target.replaceChildren(canvas);
  } catch (err) { console.error(err); }
}), { rootMargin: '200px' });
function drawItems() {
  thumbs.disconnect();
  const top = $('grid').scrollTop;
  $('grid').replaceChildren(...items.map((item, i) => {
    const box = el('button', { className: 'item' + (item.picked ? ' on' : '') });
    box.setAttribute('aria-pressed', item.picked);
    const pic = el('span', { className: 'pic' }); pic.item = item;
    box.append(pic, el('span', { textContent: i + 1 }));
    box.onclick = () => { item.picked = !item.picked; box.classList.toggle('on', item.picked); box.setAttribute('aria-pressed', item.picked); };
    thumbs.observe(pic);
    return box;
  }));
  $('grid').scrollTop = top;
}
const picks = () => items.filter(i => i.picked);
function act(what) {
  if (what === 'all') { const on = picks().length < items.length; items.forEach(i => i.picked = on); }
  else if (!picks().length) { status('আগে পাতা বাছাই করুন।'); return; }
  else if (what === 'turn') picks().forEach(i => i.turn = (i.turn + 90) % 360);
  else if (what === 'delete') {
    if (picks().length === items.length) { status('সব পাতা মোছা যাবে না।'); return; }
    items = items.filter(i => !i.picked);
  } else {
    const step = what === 'up' ? -1 : 1, order = [...items.keys()];
    for (const k of step < 0 ? order : order.reverse())
      if (items[k].picked && items[k + step] && !items[k + step].picked) [items[k], items[k + step]] = [items[k + step], items[k]];
  }
  status(''); drawItems();
}
async function build(list) {
  const out = await PDFLib.PDFDocument.create(), copies = new Map();
  for (const [n, source] of sources.entries()) {
    const wanted = list.filter(i => i.src === n);
    if (!wanted.length) continue;
    const pagesOut = await out.copyPages(source.doc, wanted.map(i => i.index));
    wanted.forEach((item, k) => copies.set(item, pagesOut[k]));
  }
  for (const item of list) {
    const page = out.addPage(copies.get(item));
    page.setRotation(PDFLib.degrees((page.getRotation().angle + item.turn) % 360));
  }
  return out.save();
}
async function finish(list, suffix, reopen) {
  if (building) return;
  if (!list.length) { status('আগে পাতা বাছাই করুন।'); return; }
  building = true; status('PDF তৈরি হচ্ছে…');
  try {
    const bytes = await build(list), name = fileName.replace(/\.pdf$/i, '') + suffix + '.pdf';
    const file = new File([bytes], name, { type: 'application/pdf' });
    if (reopen) { dirty = false; $('editor').close(); await openFile(file); dirty = true; }
    else {
      const url = URL.createObjectURL(file);
      el('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      status('নামানো হয়েছে।');
    }
  } catch (e) { console.error(e); status('PDF তৈরি করা যায়নি।'); }
  finally { building = false; }
}
$('edit').onclick = openEditor;
$('editor').addEventListener('click', e => { if (e.target.dataset.act) act(e.target.dataset.act); });
$('add').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    status(f.name + ' যোগ হচ্ছে…');
    try { await addSource(new Uint8Array(await f.arrayBuffer())); status(''); }
    catch (err) { console.error(err); status(f.name + ' যোগ করা যায়নি (পাসওয়ার্ড বা নষ্ট ফাইল)।'); }
  }
  drawItems();
};
$('split').onclick = () => finish(picks(), '-part', false);
$('whole').onclick = () => finish(items, '-edited', false);
$('apply').onclick = () => finish(items, '-edited', true);
$('closeEditor').onclick = () => $('editor').close();
