// Service reports → text → a history entry, all in the browser (phone or computer).
//  - readDocument(file): a photo is read with OCR (Tesseract.js); a PDF's own text is used when it has some, and pages
//    that are just a scanned picture are rendered (pdf.js) and read with OCR. Also makes a small JPEG preview.
//  - parseReport(text): best guesses for date, mileage, shop, total, what was done, and which parts of the car.
// Both libraries load from the CDN only when a report is scanned (Tesseract's English data is ~3 MB, cached after).
// iPhone photos (HEIC) are decoded with heic-to (libheif in a worker, ~3 MB, loaded only for a HEIC file) and get a JPEG copy, because
// most browsers other than Safari can't show HEIC.
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
const TESS_LANG = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
// fonts PDFs name without embedding them (Helvetica…) and character maps for CJK text
const PDFJS_FILES = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const HEIC = 'https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/heic-to.min.js';
const COPY_MAX = 4096;   // long side of the JPEG copy of a HEIC photo
export const MAX_PAGES = 20;
const OCR_WIDTH = 2400;   // long side a page / photo is scaled to before OCR
const THUMB = 480;

let pdfjsP = null;
const pdfjs = () => pdfjsP ||= import(PDFJS).then(m => { m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return m; });

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const toBlob = (c, type = 'image/jpeg', q = 0.82) => new Promise(r => c.toBlob(r, type, q));
function drawScaled(src, w, h, maxSide) {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = canvasOf(w * k, h * k), g = c.getContext('2d');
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
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  let worker = null, label = '';
  const ocr = async (canvas) => {
    if (!worker) {
      report(`${label}: loading the text reader…`);
      const T = (await import(TESS)).default;
      worker = await T.createWorker('eng', 1, {
        langPath: TESS_LANG,
        logger: (m) => { if (m.status === 'recognizing text') report(`${label}: reading text ${Math.round(m.progress * 100)}%`); },
      });
    }
    report(`${label}: reading text…`);
    return (await worker.recognize(canvas)).data.text;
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
        if (text.replace(/\s/g, '').length < 40) text = await ocr(await renderPage(page, OCR_WIDTH));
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
    const text = await ocr(drawScaled(bmp, bmp.width, bmp.height, OCR_WIDTH));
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
  return (ds.find(d => /(completed|closed|date out|service date|repair date|invoice date|date of service)\W*$/.test(before(d)))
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
const MONEY = String.raw`\$?\s*(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})`;
function pickTotal(text) {
  const tiers = [
    new RegExp(String.raw`(grand\s*total|total\s*due|amount\s*due|balance\s*due|total\s*amount|please\s*pay|amount\s*paid)\b[^\d$\n]{0,24}` + MONEY, 'gi'),
    new RegExp(String.raw`(invoice\s*total|total\s*charges?|total\s*invoice)\b[^\d$\n]{0,24}` + MONEY, 'gi'),
    new RegExp(String.raw`(^|[^a-z])(total)\b[^\d$\n]{0,24}` + MONEY, 'gim'),
  ];
  for (const re of tiers) {
    const hits = [...text.matchAll(re)].filter(m => {
      const line = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index + m[0].length).toLowerCase();
      return !/sub\s*-?\s*total|parts\s*total|labou?r\s*total|total\s*(parts|labou?r|tax)|tax/.test(line);
    });
    if (hits.length) return '$' + hits[hits.length - 1][hits[hits.length - 1].length - 1];
  }
  const all = [...text.matchAll(/\$\s*(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})/g)].map(m => m[1]);
  return all.length ? '$' + all.reduce((a, b) => (num(b) > num(a) ? b : a)) : '';
}
const CHAINS = ['jiffy lube', 'valvoline', 'firestone', 'pep boys', 'goodyear', 'discount tire', 'meineke', 'midas', 'monro', 'ntb', 'les schwab', 'walmart', 'costco', 'sears auto', 'aamco', 'mavis', 'christian brothers', 'take 5', 'grease monkey', 'big o tires', 'tire kingdom', 'belle tire', 'caliber', 'safelite', 'precision tune', 'quick lane', 'mr. lube', 'canadian tire', 'kal tire'];
const BRANDS = /\b(chevrolet|chevy|ford|lincoln|toyota|lexus|honda|acura|nissan|infiniti|subaru|mazda|kia|hyundai|genesis|volkswagen|vw|audi|bmw|mini|mercedes|porsche|volvo|cadillac|buick|gmc|chrysler|dodge|jeep|ram|mitsubishi)\b/i;
const titleCase = (s) => s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : s;
function pickShop(text) {
  const low = text.toLowerCase();
  const chain = CHAINS.find(c => low.includes(c));
  const lines = text.split('\n').map(l => l.replace(/[|_~=*]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 10);
  const head = lines.find(l => {
    const letters = (l.match(/[a-z]/gi) || []).length, digits = (l.match(/\d/g) || []).length;
    return letters >= 4 && digits * 2 < letters && l.length <= 60
      && !/(invoice|repair order|work order|estimate|receipt|customer|bill to|sold to|date|phone|tel\b|fax|www\.|@|page \d|vin\b|year|make|model|license)/i.test(l);
  });
  if (chain && !(head && head.toLowerCase().includes(chain))) return titleCase(chain);
  return head ? titleCase(head) : '';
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
  [/\b(a\/c|air condition\w*|refrigerant|r-?134a?)\b/i, 'A/C service', 'repair'],
  [/\b(exhaust|muffler|catalytic)\b/i, 'Exhaust', 'repair'],
  [/\b(shocks?|struts?)\b/i, 'Shocks / struts', 'repair'],
  [/\b(fuel pump|fuel filter|fuel injectors?)\b/i, 'Fuel system', 'repair'],
  [/\b(multi.?point inspection|courtesy inspection)\b/i, 'Inspection', 'inspection'],
];
const WORK = /\b(replace[ds]?|replacing|install(ed|ing)?|r\s*&\s*r|remove[ds]? (and|&) replace[ds]?|rotate[ds]?|inspect(ed|ion)?|perform(ed)?|change[ds]?|flush(ed)?|repair(ed)?|diagnos\w*|adjust(ed)?|align\w*|balance[ds]?|mount(ed)?|test(ed)?|clean(ed)?|top(ped)? off|recommend\w*|resurface[ds]?|machine[ds]?|bleed|bled)\b/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Best guesses from a report's text. parts = [{ id, name, terms, kw }] of the open car.
 * → { title, date, mileage, who, by, kind, cost, notes, parts: [id] }
 */
export function parseReport(text, parts = []) {
  const t = String(text || '');
  const who = pickShop(t);
  const jobs = [];
  let kind = '';
  // what was done: recommendations ("Recommended: rear wheel cylinders leaking") aren't jobs
  const done = t.split('\n').filter(l => !/recommend|suggest|advis|declined/i.test(l)).join('\n');
  for (const [re, label, k] of JOBS) {
    if (!re.test(done) || jobs.includes(label) || (label === 'Brakes' && jobs.some(j => /^Brake|^Drum/.test(j)))) continue;
    jobs.push(label); kind ||= k;
  }
  const lines = t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 6);
  const work = [...new Set(lines.filter(l => WORK.test(l) && (l.match(/[a-z]/gi) || []).length > 8))].slice(0, 14)
    .map(l => (/recommend/i.test(l) && !/^recommend/i.test(l) ? 'Recommended: ' + l : l));
  const inv = t.match(/\b(?:invoice|ro|r\.o\.|repair order|work order)(?![a-z])\.?\s*(?:no\.?|number|#)?\s*[:#]?\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{2,15})\b/i);
  const scored = parts.map(p => {
    const words = [...new Set([p.name.replace(/\(.*?\)/g, ''), ...(p.terms || []), ...(p.kw || [])])].map(w => w.trim()).filter(w => w.length >= 4);
    const hits = words.reduce((a, w) => a + (new RegExp(`\\b${esc(w)}s?\\b`, 'i').test(done) ? (w.length > 8 ? 2 : 1) : 0), 0);
    return { id: p.id, hits };
  }).filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, 4).map(x => x.id);
  return {
    title: jobs.length ? jobs.slice(0, 3).join(', ') : work[0]?.slice(0, 80) || (who ? `Service at ${who}` : 'Service'),
    date: pickDate(t),
    mileage: pickMileage(t),
    who,
    by: who && BRANDS.test(who) ? 'dealer' : 'shop',
    kind: kind || 'repair',
    cost: pickTotal(t),
    notes: [inv ? `Invoice #${inv[1]}` : '', ...work].filter(Boolean).join('\n'),
    parts: scored,
  };
}
