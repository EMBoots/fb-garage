// Service reports → text → a history entry, all in the browser (phone or computer).
//  - readDocument(file): a photo is read with OCR (Tesseract.js); a PDF's own text is used when it has some, and pages
//    that are just a scanned picture are rendered (pdf.js) and read with OCR. Also makes a small JPEG preview.
//  - parseReport(text): best guesses for date, mileage, shop, total, what was done, and which parts of the car.
// Both libraries load (from Peeg's /lib/, libs.py) only when a report is scanned (Tesseract's English data is ~3 MB, cached after).
// iPhone photos (HEIC) are decoded with heic-to (libheif in a worker, ~3 MB, loaded only for a HEIC file) and get a JPEG copy, because
// most browsers other than Safari can't show HEIC. Full addresses: Tesseract's worker starts from a blob: and resolves them there.
const LIB = location.origin + '/lib/npm/';
const TESS = LIB + 'tesseract.js@5.1.1/dist/tesseract.esm.min.js';
const TESS_PATHS = { workerPath: LIB + 'tesseract.js@5.1.1/dist/worker.min.js', corePath: LIB + 'tesseract.js-core@5.1.1', langPath: LIB + '@tesseract.js-data/eng@1.0.0/4.0.0_best_int' };
const PDFJS = LIB + 'pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = LIB + 'pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
// fonts PDFs name without embedding them (Helvetica…) and character maps for CJK text
const PDFJS_FILES = LIB + 'pdfjs-dist@4.10.38/';
const HEIC = LIB + 'heic-to@1.6.7/dist/heic-to.min.js';
const COPY_MAX = 4096;   // long side of the JPEG copy of a HEIC photo
export const MAX_PAGES = 20;
const OCR_SIDE = 3200;    // long side a photo is scaled to (up or down) before OCR: small print needs ~30 px tall capitals
const PDF_OCR_WIDTH = 2550;   // a scanned PDF page is rendered at 300 dpi (letter width) for OCR
const THUMB = 480;

let pdfjsP = null;
const pdfjs = () => pdfjsP ||= import(PDFJS).then(m => { m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return m; });

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const toBlob = (c, type = 'image/jpeg', q = 0.82) => new Promise(r => c.toBlob(r, type, q));
function drawScaled(src, w, h, maxSide, up = false) {
  const k = up ? maxSide / Math.max(w, h) : Math.min(1, maxSide / Math.max(w, h));
  const c = canvasOf(w * k, h * k), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
async function renderPage(page, width) {
  const v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / v1.width });
  const c = canvasOf(vp.width, vp.height), g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return c;
}
/**
 * Black text on white for OCR: a pixel is ink when it's clearly darker than the average of the area around it, so shadows,
 * creases, stains and uneven light on a photo of a page don't turn into blotches (Tesseract's own threshold is one value for the
 * whole picture). Works in place.
 */
function binarize(c, C = 25) {
  const g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height;
  const im = g.getImageData(0, 0, W, H), d = im.data, gray = new Float32Array(W * H);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const S = new Float64Array((W + 1) * (H + 1));   // integral image: area sums in constant time
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += gray[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
  const r = Math.max(10, Math.round(Math.max(W, H) / 52)) >> 1;   // ~60 px window at 3200 px: a few letters wide
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const mean = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      const v = gray[y * W + x] < mean - C ? 0 : 255, i = (y * W + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}
const letters = (t) => (t.match(/[a-z]/gi) || []).length;

/** pdf.js text items → lines (top to bottom, left to right) */
function pdfLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const x = it.transform[4], y = it.transform[5];
    let r = rows.find(r => Math.abs(r.y - y) < 3);
    if (!r) rows.push(r = { y, parts: [] });
    r.parts.push({ x, s: it.str });
  }
  return rows.sort((a, b) => b.y - a.y).map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s.trim()).join('  ')).join('\n');
}

/** is this file a HEIC / HEIF picture (iPhone photos)? Checked from its first bytes, not the name. */
export async function isHeic(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = (a, z) => String.fromCharCode(...b.slice(a, z));
  return tag(4, 8) === 'ftyp' && ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(tag(8, 12));
}
/** a HEIC photo → ImageBitmap: the browser's own decoder if it has one (Safari), else heic-to */
async function heicBitmap(file, report) {
  try { return await createImageBitmap(file); } catch { /* not built in */ }
  report('Photo: loading the HEIC decoder…');
  const { heicTo } = await import(HEIC);
  report('Photo: converting the HEIC photo…');
  return heicTo({ blob: file, type: 'bitmap' });
}

/**
 * Read a photo or PDF. report(message) is called with progress text.
 * → { pages: [text per page], thumb: Blob|null (JPEG preview), copy: Blob|null (JPEG of a HEIC photo, to show it anywhere),
 *     kind: 'pdf'|'image', note?: string }
 */
export async function readDocument(file, report = () => {}) {
  return readDoc(file, report);
}

/**
 * A job / part photo: nothing is read, it just gets a preview (and a JPEG copy if it's HEIC, so it opens in any browser).
 * → { thumb: Blob|null, copy: Blob|null, note }
 */
export async function preparePhoto(file, report = () => {}) {
  const heic = await isHeic(file);
  let bmp;
  try { bmp = heic ? await heicBitmap(file, report) : await createImageBitmap(file); } catch {
    return { thumb: null, copy: null, note: `Couldn't open ${file.name || 'that picture'} here${heic ? ' (HEIC)' : ''}; it's still attached.` };
  }
  try {
    const copy = heic ? await toBlob(drawScaled(bmp, bmp.width, bmp.height, COPY_MAX), 'image/jpeg', 0.9) : null;
    return { thumb: await toBlob(drawScaled(bmp, bmp.width, bmp.height, THUMB)), copy, note: '' };
  } finally { bmp.close?.(); }
}

async function readDoc(file, report) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  let worker = null, label = '';
  const ocr = async (canvas) => {
    if (!worker) {
      report(`${label}: loading the text reader…`);
      const T = (await import(TESS)).default;
      worker = await T.createWorker('eng', 1, {
        ...TESS_PATHS,
        logger: (m) => { if (m.status === 'recognizing text') report(`${label}: reading text ${Math.round(m.progress * 100)}%`); },
      });
    }
    report(`${label}: reading text…`);
    const plain = canvasOf(canvas.width, canvas.height);
    plain.getContext('2d').drawImage(canvas, 0, 0);
    const a = (await worker.recognize(binarize(canvas))).data;
    // OCR is touchy (one pixel more or less in the clean-up can garble a line), so when it isn't sure of the cleaned-up page
    // (or very faint print vanished in it), read the plain picture too and keep the reading it's more confident about
    if (letters(a.text) >= 40 && a.confidence >= 70) return a.text;
    report(`${label}: reading again without clean-up…`);
    const b = (await worker.recognize(plain)).data;
    if (letters(a.text) < 40 || letters(b.text) < 40) return letters(b.text) > letters(a.text) ? b.text : a.text;
    return b.confidence > a.confidence ? b.text : a.text;
  };
  try {
    if (isPdf) {
      const lib = await pdfjs();
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), standardFontDataUrl: PDFJS_FILES + 'standard_fonts/', cMapUrl: PDFJS_FILES + 'cmaps/', cMapPacked: true }).promise;
      const n = Math.min(doc.numPages, MAX_PAGES);
      const pages = [];
      let thumb = null;
      for (let i = 1; i <= n; i++) {
        label = n > 1 ? `Page ${i} of ${n}` : 'PDF';
        report(`${label}: opening…`);
        const page = await doc.getPage(i);
        if (i === 1) thumb = await toBlob(await renderPage(page, THUMB));
        let text = pdfLines((await page.getTextContent()).items);
        // a scanned PDF is pictures of pages: little or no text of its own
        if (text.replace(/\s/g, '').length < 40) text = await ocr(await renderPage(page, PDF_OCR_WIDTH));
        pages.push(text.trim());
      }
      return { pages, thumb, kind: 'pdf', note: doc.numPages > n ? `Only the first ${n} of ${doc.numPages} pages were read.` : '' };
    }
    label = 'Photo';
    const heic = await isHeic(file);
    let bmp, copy = null;
    try { bmp = heic ? await heicBitmap(file, report) : await createImageBitmap(file); } catch (e) {
      return { pages: [''], thumb: null, copy: null, kind: 'image',
        note: `Couldn't open that picture${heic ? ` (HEIC: ${e?.message || e})` : ''}, so its text wasn't read. It's still attached.` };
    }
    if (heic) copy = await toBlob(drawScaled(bmp, bmp.width, bmp.height, COPY_MAX), 'image/jpeg', 0.9);
    const thumb = await toBlob(drawScaled(bmp, bmp.width, bmp.height, THUMB));
    const text = await ocr(drawScaled(bmp, bmp.width, bmp.height, OCR_SIDE, true));
    bmp.close?.();
    return { pages: [text.trim()], thumb, copy, kind: 'image' };
  } finally {
    worker?.terminate();
  }
}

// ---------------------------------------------------------------- understanding the text
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
function isoDate(y, m, d) {
  y = +y; m = +m; d = +d;
  if (y < 100) y += y <= (new Date().getFullYear() % 100) + 1 ? 2000 : 1900;
  if (y < 1950 || y > new Date().getFullYear() + 1 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
}
/** every date in the text with where it is */
export function findDates(text) {
  const out = [];
  const add = (iso, idx) => { if (iso) out.push({ iso, idx }); };
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) {
    const [a, b] = [+m[1], +m[2]];
    add(a > 12 && b <= 12 ? isoDate(m[3], b, a) : isoDate(m[3], a, b), m.index);   // US month/day unless that can't be
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) add(isoDate(m[1], m[2], m[3]), m.index);
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi)) add(isoDate(m[3], MONTHS[m[1].toLowerCase()], m[2]), m.index);
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})\b/gi)) add(isoDate(m[3], MONTHS[m[2].toLowerCase()], m[1]), m.index);
  return out.sort((a, b) => a.idx - b.idx);
}
function pickDate(text) {
  const ds = findDates(text);
  if (!ds.length) return '';
  const before = (d) => text.slice(Math.max(0, d.idx - 40), d.idx).toLowerCase();
  return (ds.find(d => /(completed|closed|date out|posted date|posted|service date|repair date|invoice date|date of service)\W*$/.test(before(d)))
    || ds.find(d => /(invoice|date)\W*[:#]?\s*$/.test(before(d)))
    || ds.find(d => !/(promised|due|expires?|next|birth)\W*[a-z ]*$/.test(before(d)))
    || ds[0]).iso;
}
const num = (s) => parseInt(String(s).replace(/[^\d]/g, ''), 10);
function pickMileage(text) {
  const c = [];
  const re = /(mileage|odometer|odo|miles|mi|km)\b\.?\s*(in|out)?\s*[:#.]?\s*(\d{1,3}(?:[,.]\d{3})+|\d{3,7})\b(?:\s*(?:\/|out|-)\s*[:#]?\s*(\d{1,3}(?:[,.]\d{3})+|\d{3,7}))?/gi;
  for (const m of text.matchAll(re)) {
    c.push({ n: num(m[3]), out: /out/i.test(m[2] || '') });
    if (m[4]) c.push({ n: num(m[4]), out: true });
  }
  for (const m of text.matchAll(/\b(\d{1,3}(?:,\d{3})+|\d{4,7})\s*(?:miles|mi\b)/gi)) c.push({ n: num(m[1]), out: false });
  const ok = c.filter(x => x.n >= 10 && x.n < 2000000 && !(x.n >= 1950 && x.n <= 2100 && c.length > 1));
  if (!ok.length) return '';
  return String((ok.find(x => x.out) || ok.reduce((a, b) => (b.n > a.n ? b : a))).n);
}
const AMT = String.raw`(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})`;
const fmt$ = (n) => '$' + n.toFixed(2);
const amount = (s) => parseFloat(String(s).replace(/,/g, ''));
/** the last "$12.34" on a line (OCR often drops the point: "$17500" → $175.00); plain "12.34" only if there's no $ amount */
function lineAmount(l) {
  const withSign = [...l.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}|\d{3,6})(?![\d.])/g)].map(m => (m[1].includes('.') ? amount(m[1]) : amount(m[1]) / 100));
  if (withSign.length) return withSign[withSign.length - 1];
  const plain = [...l.matchAll(new RegExp(String.raw`(?<![\d.])` + AMT + String.raw`(?![\d.])`, 'g'))].map(m => amount(m[1]));
  return plain.length ? plain[plain.length - 1] : null;
}
/** the amount after a label (last match in the text, not $0.00) */
function labelled(text, label) {
  const hits = [...text.matchAll(new RegExp(String.raw`(?:^|[^a-z])(?:` + label + String.raw`)\b[^\d$\n]{0,24}\$?\s?` + AMT, 'gim'))].map(m => amount(m[1])).filter(n => n > 0);
  return hits.length ? hits[hits.length - 1] : null;
}
/** what the job cost in all: the grand total, not the subtotal, parts / labor or tax, and not "balance due" (that's $0 once paid) */
function pickTotal(text) {
  const tiers = [String.raw`grand\s*total|invoice\s*total|total\s*invoice|total\s*amount|amount\s*paid|total\s*charges?`,
    String.raw`total\s*due|please\s*pay`,
    String.raw`total(?!\s*(?:jobs?|fees?|parts?|labou?r|tax))`,
    String.raw`amount\s*due|balance\s*due`];
  for (const t of tiers) {
    const n = labelled(text.split('\n').filter(l => !/sub\s*-?\s*\w{0,2}tal|parts\s*total|labou?r\s*total|\btax/i.test(l)).join('\n'), t);
    if (n) return fmt$(n);
  }
  const all = [...text.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})/g)].map(m => amount(m[1]));
  return all.length ? fmt$(Math.max(...all)) : '';
}
/** start time of the job: "Time-In: 11:59 AM" (or drop-off / check-in) → "11:59" */
function pickTime(text) {
  const m = text.match(/\b(?:time\s*-?\s*\w?n|drop\s*-?\s*off|check\s*-?\s*in|arrived?)\b[^\n]{0,28}?\b(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\b/i);
  if (!m) return '';
  let h = +m[1] % 12;
  if (/p/i.test(m[3])) h += 12;
  return h < 24 && +m[2] < 60 ? `${pad(h)}:${m[2]}` : '';
}
const CHAINS = ['jiffy lube', 'valvoline', 'firestone', 'pep boys', 'goodyear', 'discount tire', 'meineke', 'midas', 'monro', 'ntb', 'les schwab', 'walmart', 'costco', 'sears auto', 'aamco', 'mavis', 'christian brothers', 'take 5', 'grease monkey', 'big o tires', 'tire kingdom', 'belle tire', 'caliber', 'safelite', 'precision tune', 'quick lane', 'mr. lube', 'canadian tire', 'kal tire'];
const BRANDS = /\b(chevrolet|chevy|ford|lincoln|toyota|lexus|honda|acura|nissan|infiniti|subaru|mazda|kia|hyundai|genesis|volkswagen|vw|audi|bmw|mini|mercedes|porsche|volvo|cadillac|buick|gmc|chrysler|dodge|jeep|ram|mitsubishi)\b/i;
const BIZ = /\b(auto(motive)?|service[s]?|repair|motors?|garage|tires?|collision|lube|transmissions?|muffler|imports?|performance|car care|body shop|dealership)\b/i;
const SUFFIX = /\b(inc|llc|corp|ltd|co)\.?$/i;
// where a second column starts on a merged line ("Waterville Import Auto Service Inc.   Invoice for RO #13847")
const COLUMN = /\s+(invoice|repair order|work order|r\.?o\.?\s*#|service advisor|advisor|posted|date|phone|tel|fax|client|customer|vehicle|estimate|page)\b.*$/i;
const titleCase = (s) => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (_, p, c) => p + c.toUpperCase()) : s;
/** real words (3+ letters with a vowel) vs. OCR noise in a piece of text */
const realWord = (w) => /^[A-Za-z][a-z']*[aeiouy][a-z']*[.,:]?$/.test(w) && w.replace(/\W/g, '').length >= 3 || /^[A-Z']*[AEIOUY][A-Z']*\.?$/.test(w) && w.length >= 3 || /^(&|of|and|Co\.|Inc\.?|LLC)$/.test(w);
const wordy = (s) => { const ws = s.split(/\s+/).filter(Boolean); return ws.length ? ws.filter(realWord).length / ws.length : 0; };
function pickShop(text) {
  const low = text.toLowerCase();
  const chain = CHAINS.find(c => low.includes(c));
  const head = text.split('\n').slice(0, 18).map(l => l.replace(/[|_~=*«»“”"]+/g, ' ').replace(COLUMN, '').replace(/\s+/g, ' ').trim())
    .filter(l => l.length >= 6 && l.length <= 60 && letters(l) >= 6 && !/@|www\.|\d{3}\W*\d{3}\W*\d{4}/.test(l) && wordy(l) >= 0.75);
  // the business name: shop words (Auto, Service, Repair…) and a company suffix (Inc., LLC) count; the best line wins
  const score = (l) => (l.match(new RegExp(BIZ.source, 'gi')) || []).length * 2 + (SUFFIX.test(l) ? 2 : 0) + wordy(l);
  const biz = head.filter(l => score(l) >= 2.75).sort((a, b) => score(b) - score(a))[0] || '';
  if (chain && !biz.toLowerCase().includes(chain)) return chain.replace(/\b[a-z]/g, c => c.toUpperCase());
  const name = titleCase(biz || head.find(l => !/^(bill|sold|ship)\s*to|^(address|city|state)\b/i.test(l)) || '');
  // OCR leftovers: a stray "- " or "'" at the ends, a word read in lower case ("Waterville import Auto Service")
  return name.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, '').replace(/\b(?!(?:and|of|the|for)\b)[a-z](?=[a-z]{2})/g, c => c.toUpperCase());
}
const JOBS = [
  [/\b(oil\s*(and|&)\s*filter|oil change|lube,?\s*oil|\blof\b|synthetic oil|oil service)/i, 'Oil change', 'maintenance'],
  [/\b(tire rotation|rotate tires|rotate & balance|rotate and balance)\b/i, 'Tire rotation', 'maintenance'],
  [/\b(mount (and|&) balance|new tires?|tire install|tires? mounted)\b/i, 'Tires', 'maintenance'],
  [/\balignment\b/i, 'Wheel alignment', 'maintenance'],
  [/\b(brake pads?|pads? (and|&) rotors|(brake )?rotors?)\b/i, 'Brake pads & rotors', 'repair'],
  [/\b(brake shoes?|brake drums?|wheel cylinders?)\b/i, 'Drum brakes', 'repair'],
  [/\b(calipers?)\b/i, 'Brake calipers', 'repair'],
  [/\b(brake fluid|brake flush|bleed brakes|brake bleed)\b/i, 'Brake fluid flush', 'maintenance'],
  [/\b(brake lines?|brake hoses?)\b/i, 'Brake lines', 'repair'],
  [/\b(brake job|brake service|brakes)\b/i, 'Brakes', 'repair'],
  [/\b(state inspection|safety inspection|emissions?( test)?|smog|vehicle inspection)\b/i, 'Inspection', 'inspection'],
  [/\b(transmission (fluid|flush|service)|trans(mission)? fluid)\b/i, 'Transmission service', 'maintenance'],
  [/\b(coolant (flush|exchange|service)|radiator flush|antifreeze)\b/i, 'Coolant service', 'maintenance'],
  [/\bbattery\b/i, 'Battery', 'repair'],
  [/\b(spark plugs?|tune.?up)\b/i, 'Spark plugs', 'maintenance'],
  [/\btiming (belt|chain)\b/i, 'Timing belt', 'repair'],
  [/\b(serpentine belt|drive belt|accessory belt)\b/i, 'Drive belt', 'repair'],
  [/\bwater pump\b/i, 'Water pump', 'repair'],
  [/\b(engine air filter|air filter|cabin (air )?filter)\b/i, 'Air filter', 'maintenance'],
  [/\bwiper/i, 'Wipers', 'maintenance'],
  [/\b(diagnos\w*|check engine|engine light)\b/i, 'Diagnosis', 'repair'],
  [/\b(a\/c|air condition\w*|refrigerant|r-?134a?|freon)\b/i, 'A/C service', 'repair'],
  [/\b(exhaust|muffler|catalytic)\b/i, 'Exhaust', 'repair'],
  [/\b(shocks?|struts?)\b/i, 'Shocks / struts', 'repair'],
  [/\b(fuel pump|fuel filter|fuel injectors?)\b/i, 'Fuel system', 'repair'],
  [/\b(multi.?point inspection|courtesy inspection)\b/i, 'Inspection', 'inspection'],
];
const WORK = /\b(replace[ds]?|replacing|install(ed|ing)?|r\s*&\s*r|remove[ds]? (and|&) replace[ds]?|rotate[ds]?|inspect(ed|ion)?|perform(ed)?|change[ds]?|flush(ed)?|repair(ed)?|diagnos\w*|adjust(ed)?|align\w*|balance[ds]?|mount(ed)?|test(ed)?|clean(ed)?|top(ped)? off|recommend\w*|resurface[ds]?|machine[ds]?|bleed|bled)\b/i;
// the small print: warranty terms, authorizations, liens, refund rules… (not part of the job)
const BOILER = /warrant|authori[sz]|\blien\b|responsib|liab(le|ility)|refund|handling charge|deposits?\b|at my risk|customer'?s expense|not be held|whichever comes first|terms and conditions|signature|disclaim|teardown|thank you|employees may|special orders|discontinued items|storage (fee|charge)/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** a word, a part number or a joiner; anything else is likely OCR noise from a stain, a logo or the table lines */
const goodToken = (w) => /^[A-Za-z][a-z]{2,}[.,:;)]?$|^[A-Z][A-Za-z]{2,}[.,:]?$|^\(?[A-Z0-9][A-Za-z0-9/.-]*\d[A-Za-z0-9/.-]*$|^[A-Za-z]{1,3}\d[\w-]*$|^(&|-|\/|a|A|of|to|in|on|at|or|by|w\/|x|A\/C|AC|LF|RF|LR|RR|OE|OEM)$|^\$?\d[\d,]*(\.\d{2})?$/.test(w);
// capitals that do belong at the end of a job line
const ABBR = new Set(['AC', 'OE', 'OEM', 'ABS', 'ATF', 'BMW', 'CV', 'CVT', 'DOT', 'ECM', 'ECU', 'EGR', 'EVAP', 'HID', 'IAC', 'LED', 'LF', 'LR', 'MAF', 'MAP',
  'OBD', 'PCM', 'PCV', 'RF', 'RR', 'SRS', 'TCM', 'TPMS', 'TPS', 'VIN', 'VVT', 'HVAC', 'CEL', 'GM', 'VW', 'LH', 'RH', 'FWD', 'RWD', 'AWD', 'II']);
/** text up to where OCR noise starts (two noise tokens in a row), without trailing prices */
function cleanDesc(s) {
  const ws = s.replace(/[|~=_«»“”©®°*]+/g, ' ').trim().split(/\s+/);
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    if (goodToken(ws[i])) { out.push(ws[i]); continue; }
    // one stray mark between real words is skipped; otherwise the rest of the line is noise
    const next = ws.slice(i + 1, i + 3);
    if (next.length === 2 && next.every(goodToken) && next.some(w => /^[A-Za-z][a-z]{2,}/.test(w))) continue;
    break;
  }
  // specks and stains next to a line read as capitals ("Condenser ERE", "… CONE"): in a line written in normal case, drop
  // ALL-CAPS scraps at the end unless they're a known abbreviation. A line that's all capitals is left alone.
  const caps = (w) => /^[A-Z]{2,}[.,:]?$/.test(w) && !ABBR.has(w.replace(/[.,:]$/, ''));
  const trim = () => { while (out.length && (/^\$?\d[\d,]*(\.\d{2})?$|^[-&/]$/.test(out[out.length - 1]))) out.pop(); };
  trim();
  if (out.some(w => /[a-z]/.test(w))) while (out.length > 1 && caps(out[out.length - 1])) { out.pop(); trim(); }
  return out.join(' ').replace(/\s*&\s*/g, ' & ').replace(/&(?=[A-Za-z])/g, '& ').trim();
}

/**
 * Best guesses from a report's text. parts = [{ id, name, terms, kw }] of the open car.
 * → { title, date, end, time, mileage, who, by, kind, cost, notes, parts: [id] }
 */
export function parseReport(text, parts = []) {
  const t = String(text || '');
  const lines = t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 2);
  const body = lines.filter(l => !BOILER.test(l));
  // the invoice's own job list: "1 - Remove & Replace A/C Condenser", then "Labor: …  $260.59" / "Part: R134a Freon kit  1  $175.00"
  const jobs = [], items = [];
  for (const l of body) {
    let m = l.match(/^\W{0,3}(?:job\s*)?(\d{1,2})\s*[-.):]\s+([A-Za-z].{5,})$/i);
    if (m && !/^\d{1,2}[-.)]\d/.test(l)) { const d = cleanDesc(m[2]); if (d.split(' ').length >= 2) { jobs.push(d); continue; } }
    m = l.match(/^\W{0,3}(labou?r|parts?|pat|sublet|fees?|shop supplies|supplies|hazmat|disposal)\b\s*[:.]?\s*(.*)$/i);
    if (m) {
      const kind = /^lab/i.test(m[1]) ? 'Labor' : /^pa/i.test(m[1]) ? 'Part' : titleCase(m[1].toLowerCase().replace(/^\w/, c => c.toUpperCase()));
      const d = cleanDesc(m[2]), a = lineAmount(m[2]);
      if (d) items.push({ kind, d, a });   // "Parts  $214.50" alone is a summary line, not an item
    }
  }
  // without such a list: the lines that describe work (not the small print)
  const work = jobs.length || items.length ? [] : [...new Set(body.filter(l => WORK.test(l) && letters(l) > 8 && wordy(l) >= 0.5))].slice(0, 12)
    .map(l => { const d = cleanDesc(l), a = lineAmount(l); return d ? d + (a ? ' · ' + fmt$(a) : '') : l; }).map(l => (/recommend/i.test(l) && !/^recommend/i.test(l) ? 'Recommended: ' + l : l));
  const recs = jobs.length || items.length ? body.filter(l => /^\W{0,3}(recommend|suggest|advis(ed|e)\b)/i.test(l) && !/service advisor/i.test(l)).map(l => cleanDesc(l)).filter(Boolean) : [];
  const workText = [...jobs, ...items.map(x => x.d), ...work.filter(l => !/^recommended/i.test(l))].join('\n');
  // what kind of job: from the work only (not the small print, not recommendations)
  const labels = [];
  let kind = '';
  for (const [re, label, k] of JOBS) {
    if (!re.test(workText) || labels.includes(label) || (label === 'Brakes' && labels.some(j => /^Brake|^Drum/.test(j)))) continue;
    labels.push(label); kind ||= k;
  }
  const inv = t.match(/\b(?:invoice|ro|r\.o\.|repair order|work order)(?![a-z])\.?\s*(?:for\s+ro\s*)?(?:no\.?|number|#)?\s*[:#]?\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{2,15})\b/i);
  const advisor = t.match(/\b([Ss]ervice[ \t]*[Aa]dvisor|[Aa]dvisor|[Ss]ervice[ \t]*[Ww]riter|[Tt]echnician|[Tt]ech)[ \t]*[:#-][ \t]*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z'-]+){0,2})/);
  const who = pickShop(t);
  const date = pickDate(t);
  const cost = pickTotal(t);
  const sub = labelled(t, String.raw`sub\s*-?\s*\w{0,2}tal`), tax = labelled(t, String.raw`taxes|tax|t[ao]x`);
  const paid = /\bpaid\b|completed transactions|payment\s*(received|auth)|amount paid/i.test(t) || (/balance\s*due\W{0,6}\$?\s?0\.00/i.test(t) && cost);
  const notes = [
    [inv ? `Invoice #${inv[1]}` : '', advisor ? `${titleCase(advisor[1].replace(/\s+/g, ' ').replace(/^\w/, c => c.toUpperCase()))}: ${advisor[2]}` : ''].filter(Boolean).join(' · '),
    ...(jobs.length ? jobs.map((j, i) => `${jobs.length > 1 ? `${i + 1}. ` : ''}${j}`) : []),
    ...items.map(x => `${jobs.length ? '  ' : ''}${x.kind}: ${x.d || '—'}${x.a ? ' · ' + fmt$(x.a) : ''}`),
    ...work,
    ...recs.map(r => (/^recommend/i.test(r) ? r : 'Recommended: ' + r)),
    [sub ? `Subtotal ${fmt$(sub)}` : '', tax ? `Tax ${fmt$(tax)}` : '', cost && (sub || tax) ? `Total ${cost}` : '', paid ? 'Paid' : ''].filter(Boolean).join(' · '),
  ].filter(Boolean);
  // which parts of the car: their names / manual terms in the work lines. A word several of the car's parts use ("rotor": brake
  // rotors and the distributor rotor) counts for less, by how many share it.
  const wordsOf = (p) => [...new Set([p.name.replace(/\(.*?\)|\{.*?\}/g, ''), ...(p.terms || []), ...(p.kw || [])].map(w => w.trim().toLowerCase()).filter(w => w.length >= 4))];
  const shared = {};
  parts.forEach(p => wordsOf(p).forEach(w => { shared[w] = (shared[w] || 0) + 1; }));
  const scored = parts.map(p => {
    const hits = wordsOf(p).reduce((a, w) => a + (new RegExp(`\\b${esc(w)}s?\\b`, 'i').test(workText) ? (w.length > 8 ? 2 : 1) / shared[w] : 0), 0);
    // "front brake pads and rotors" is not about the rear discs (and the other way round)
    const side = (w) => new RegExp(String.raw`\b${w}\b`, 'i');
    const wrongSide = ['front', 'rear'].some((sd, i) => side(sd).test(p.name) && !side(sd).test(workText) && side(['rear', 'front'][i]).test(workText));
    return { id: p.id, hits: wrongSide ? 0 : hits };
  }).filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits)
    .filter((x, i, all) => x.hits >= all[0].hits / 2)   // a lone short word ("rotors" → distributor rotor) next to strong matches is noise
    .slice(0, 4).map(x => x.id);
  return {
    title: (jobs.length ? jobs.slice(0, 3).join(', ') : labels.length ? labels.slice(0, 3).join(', ') : work[0]?.slice(0, 80) || (who ? `Service at ${who}` : 'Service')).slice(0, 140),
    date,
    end: date,   // a shop invoice is for finished work: done the day it's dated
    time: pickTime(t),
    mileage: pickMileage(t),
    who,
    by: who && BRANDS.test(who) ? 'dealer' : 'shop',
    kind: kind || 'repair',
    cost,
    notes: notes.join('\n'),
    parts: scored,
  };
}
