// Scan a store receipt into the shopping list (request 54): a photo / PDF / pasted text of an AutoZone, Advance, O'Reilly, NAPA,
// Harbor Freight… receipt → its lines → you check them → Have it items with the price, the store and the day, or a To buy / Ordered
// item on the list marked Have it instead. Lines are matched to what's on the list already (ui/match.js), items in hand too, so
// nothing goes on it twice. The receipt itself is kept in the car's files (item.receipt = { id, thumb, view, name }).
import { $, $$, canEdit, closeModal, esc, fitText, fmtMoney, money, openModal, toast, ws } from '../main.js';
import { openShopping } from './shopping.js';
import { readDocument } from '../scan.js';
import { fileTexts } from './orders.js';
import { uploadFile } from './history.js';
import { matchLines, pickOpts } from './match.js';
import { warrantyText } from './warranty.js';

const STORES = [[/auto\s*zone/i, 'AutoZone'], [/advance\s*auto/i, 'Advance Auto Parts'], [/o'?\s*reilly/i, "O'Reilly"], [/\bnapa\b/i, 'NAPA'],
  [/harbor\s*freight/i, 'Harbor Freight'], [/pep\s*boys/i, 'Pep Boys'], [/carquest/i, 'Carquest'], [/walmart|wal-mart/i, 'Walmart'],
  [/home\s*depot/i, 'Home Depot'], [/lowe'?s/i, "Lowe's"], [/menards/i, 'Menards'], [/tractor\s*supply/i, 'Tractor Supply'],
  [/costco/i, 'Costco'], [/canadian\s*tire/i, 'Canadian Tire'], [/fleet\s*farm/i, 'Fleet Farm'], [/northern\s*tool/i, 'Northern Tool']];
// lines that aren't things you bought
// (words that are also in part names, like "oil change kit" or "ignition points", only count at the start of the line)
const NOT_ITEM = /\b(sub\s*-?\s*total|total|tax|tender(ed)?|visa|master\s*card|mastercard|amex|debit|credit|gift\s*card|amount\s*due|you\s*saved|savings\s*total|rewards?|auth|approval|invoice\s*total|items?\s*sold|loyalty|thank)\b|\b(card|ref|tran(s|saction)?)\s*#|^(change|cash|discover|points|paid|account|signature|balance(?!\s*(shaft|bar|pipe|tube)))\b/i;
const DISCOUNT = /\b(discount|coupon|savings?|instant\s*rebate|promo|markdown|price\s*adj|member\s*price)\b|\d\s*%?\s*off\b(?![\s-]*road)/i;
const CORE = /^core$|\bcore\s*(charge|deposit|chg|dep)\b/i, CORE_BACK = /\bcore\s*(return|refund|credit)\b/i;
const TOOLS = /\b(wrench|socket|ratchet|pliers?|screwdriver|jack|jack\s*stands?|drill|driver|torque|meter|multimeter|gauge|tester|hammer|pry\s*bar|breaker\s*bar|extension|creeper|vise|clamp|light|flashlight|grinder|sander|compressor|impact|bit\s*set|hex\s*key|allen|file|chisel|punch|puller|press|scanner|code\s*reader|funnel|drain\s*pan|tool)\b/i;
const SUPPLY = /\b(oil|5w-?\d\d|10w-?\d\d|0w-?\d\d|coolant|antifreeze|fluid|atf|dot\s*[345]|cleaner|degreaser|grease|lube|wd-?40|penetrat|spray|wipes|gloves?|tape|rags?|towels?|sealant|rtv|silicone|thread\s*lock|loctite|adhesive|epoxy|zip\s*ties?|cable\s*ties?|washer\s*fluid|wax|polish|soap|fuel\s*treatment|additive|dielectric|anti-?seize|primer|paint|batteries)\b/i;

const PRICE = /(-?\$?\s?\d{1,5}(?:,\d{3})*\.\d{2}-?)\s*(?:[A-Z]{1,2}\b)?\s*$/;   // a price at the end of a line, maybe a tax flag after it
const num = (s) => { const neg = /-/.test(s); const v = parseFloat(String(s).replace(/[^\d.]/g, '')); return Number.isFinite(v) ? (neg ? -v : v) : 0; };

/** a warranty printed on the receipt: { life: true } | { months } | { days } | null */
export function warrantyIn(line) {
  if (!/\bwarr(anty|nty|ty)?\b/i.test(line)) return null;
  if (/\b(life\s*time|ltd\s*life|llt)\b/i.test(line)) return { life: true };
  const m = line.match(/(\d{1,3})\s*-?\s*(years?|yrs?|months?|mos?|days?)\b/i);
  if (!m || !+m[1]) return null;
  return /^y/i.test(m[2]) ? { months: +m[1] * 12 } : /^m/i.test(m[2]) ? { months: +m[1] } : { days: +m[1] };
}
/** guess the item kind from its name (Harbor Freight leans to tools) */
export const kindOf = (name, store = '') => SUPPLY.test(name) ? 'supply' : TOOLS.test(name) || /harbor|northern tool/i.test(store) ? 'tool' : 'part';

/** a receipt's text → { store, date, items: [{ name, pn, qty, price (each), total }], subtotal, tax, total } */
export function parseReceipt(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/[\t ]+/g, ' ').trim()).filter(Boolean);
  const out = { store: '', date: '', items: [], subtotal: null, tax: null, total: null };
  for (const [re, name] of STORES) if (re.test(lines.slice(0, 12).join(' ')) || re.test(text)) { out.store = name; break; }
  const dm = String(text).match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/) || null;
  const iso = String(text).match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) out.date = `${iso[1]}-${iso[2]}-${iso[3]}`;
  else if (dm) {
    const y = dm[3].length === 2 ? '20' + dm[3] : dm[3], mo = +dm[1], d = +dm[2];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  let last = null, pending = '';   // pending = a name line with no price (the price comes on the next line: "2 @ 26.99  53.98")
  lines.forEach((line) => {
    const pm = line.match(PRICE);
    const wt = warrantyIn(line);
    if (wt && !(pm && num(pm[1]) > 0)) { if (last) last.warranty = wt; return; }   // "LIMITED LIFETIME WARRANTY" under an item
    const each = line.match(/(\d+)\s*@\s*\$?\s?(\d+\.\d{2})/);
    if (!pm) {
      // "2 @ 26.99" or a part number on the line under an item
      if (last && each) { last.qty = +each[1]; last.price = num(each[2]); }
      else if (last && !last.pn && /^(?:sku|item|part|#)?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,})$/i.test(line) && /\d/.test(line)) last.pn = line.replace(/^(?:sku|item|part)\s*#?\s*|^#\s*/i, '');
      else if (/[a-z]{3}/i.test(line) && !NOT_ITEM.test(line) && line.length <= 80) pending = line;
      return;
    }
    const amount = num(pm[1]);
    let words = line.slice(0, pm.index).replace(/\s*(\d+)\s*@\s*\$?\s?\d+\.\d{2}\s*/, ' ').trim();
    if (!/[a-z]{3}/i.test(words) && pending) words = (pending + ' ' + words).trim();
    pending = '';
    const low = words.toLowerCase();
    if (/\bsub\s*-?\s*total\b/.test(low)) { out.subtotal = amount; return; }
    if (/\btax\b/.test(low) && !/\btax\s*free\b/.test(low)) { out.tax = (out.tax || 0) + amount; return; }
    if (/^(grand\s*)?total\b|\btotal\s*(due|sale)?$/.test(low)) { out.total = amount; return; }
    if (CORE_BACK.test(words) || (amount < 0 && CORE.test(words))) return;   // money back for an old part, not a discount
    if (NOT_ITEM.test(words)) return;
    if (amount < 0 || DISCOUNT.test(words)) {   // a discount belongs to the item above it
      if (last) { last.total = +Math.max(0, last.total - Math.abs(amount)).toFixed(2); last.price = +(last.total / (last.qty || 1)).toFixed(2); last.off = true; }
      return;
    }
    if (CORE.test(words)) { if (last) last.core = amount; return; }
    if (!/[a-z]{3}/i.test(words)) return;
    // a part number / SKU at the start or the end of the name
    let pn = '';
    const lead = words.match(/^#?\s*(\d{4,}|[A-Z]{1,4}\d{3,}[A-Z0-9-]*)\s+(?=.*[a-z]{3})/i), trail = words.match(/\s#?([A-Z]{1,4}\d[A-Z0-9-]{2,}|\d{5,}|\d{1,4}-\d{3,}[A-Z]?)$/i);
    if (lead) { pn = lead[1]; words = words.slice(lead[0].length); }
    else if (trail && words.length - trail[0].length > 3) { pn = trail[1]; words = words.slice(0, trail.index); }
    const qty = each ? +each[1] : 1;
    const it = { name: words.replace(/\s{2,}/g, ' ').replace(/^[-*.\s]+|[-*.:\s]+$/g, ''), pn, qty, total: amount, price: each ? num(each[2]) : +(amount / qty).toFixed(2) };
    if (!it.name) return;
    out.items.push(it);
    last = it;
  });
  return out;
}

export function openReceipt() {
  if (!canEdit()) { toast('View only'); return; }
  const R = { file: null, made: null, read: null };
  openModal('Scan a receipt', `<div class="rc">
    <p class="small" style="margin:0 0 8px">A photo or PDF of a store receipt (AutoZone, O'Reilly, NAPA, Harbor Freight…), or its text pasted in. You check the lines,
      then they go on the list as Have it with their prices. What was on the list already is matched instead of added twice.</p>
    <div class="row rc-in"><label class="btn primary">Choose a photo or PDF<input type="file" id="rcfile" accept="image/*,.heic,.heif,application/pdf,.txt,.eml,.html" hidden></label>
      <span class="small faint">or paste the text:</span></div>
    <textarea class="field rc-text" id="rctext" rows="4" placeholder="AUTOZONE #1234&#10;DURALAST GOLD BRAKE PAD  DG1234   49.99&#10;5W30 SYN OIL 5QT   2 @ 26.99   53.98&#10;SUBTOTAL 103.97 …"></textarea>
    <div class="row"><button class="btn" id="rcread">Read the text</button><span class="small faint" id="rcst"></span></div>
    <div id="rcform"></div></div>`);
  const st = (s) => { const e = $('#rcst'); if (e) e.textContent = s; };
  $('#rcfile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    R.file = f;
    st('Reading…');
    try {
      let text;
      if (/^(image\/|application\/pdf)/.test(f.type) || /\.(heic|heif|pdf|jpe?g|png|webp)$/i.test(f.name)) {
        R.made = await readDocument(f, (s) => st(s));
        text = R.made.pages.join('\n');
      } else text = (await fileTexts(f, st)).join('\n');
      $('#rctext').value = text;
      fitText($('#rctext'));
      st('');
      form(parseReceipt(text));
    } catch (err) { st(`Couldn't read it: ${err.message}`); }
  };
  $('#rcread').onclick = () => { R.file = null; R.made = null; form(parseReceipt($('#rctext').value)); };

  function form(r) {
    R.read = r;
    const box = $('#rcform');
    if (!r.items.length) { box.innerHTML = '<p class="err small">No lines with prices found. Try a straighter, brighter photo, or paste the text.</p>'; return; }
    const found = matchLines(r.items, { date: r.date });
    r.items.forEach((it, i) => { it.match = found[i]?.s.id || ''; it.kind = kindOf(it.name, r.store); });
    const listOpts = (it) => `<option value="">Add as new</option>${pickOpts(it, it.match, ws.shopping)}`;
    const sum = r.items.reduce((a, it) => a + it.total + (it.core || 0), 0);
    box.innerHTML = `<div class="rc-head">
        <label>Store <input class="field" id="rcstore" value="${esc(r.store)}" placeholder="Store"></label>
        <label>Date <input class="field" id="rcdate" type="date" value="${esc(r.date)}"></label></div>
      <div class="tbl-wrap"><table class="stable rc-table"><thead><tr><th></th><th>Item</th><th>Type</th><th>Qty</th><th>Each</th><th>On your list</th></tr></thead><tbody>
      ${r.items.map((it, i) => `<tr data-i="${i}"><td><input type="checkbox" data-k="on" checked aria-label="Use this line"></td>
        <td data-l="Item"><input class="field" data-k="name" value="${esc(it.name)}">${it.pn ? `<div class="small mono faint">#${esc(it.pn)}</div>` : ''}${it.off ? '<div class="small faint">after a discount</div>' : ''}${it.core ? `<div class="small faint">+ ${esc(fmtMoney(it.core))} core charge</div>` : ''}${it.warranty ? `<div class="small faint">${esc(warrantyText(it.warranty))} warranty</div>` : ''}</td>
        <td data-l="Type"><select class="field" data-k="kind"><option value="part">Part</option><option value="tool">Tool</option><option value="supply">Supply</option></select></td>
        <td data-l="Qty"><input class="field" data-k="qty" type="number" min="1" value="${esc(it.qty)}" style="width:56px"></td>
        <td data-l="Each"><input class="field" data-k="price" value="${esc(it.price.toFixed(2))}" style="width:76px"></td>
        <td data-l="On your list"><select class="field" data-k="match">${listOpts(it)}</select><div class="small rc-what"></div></td></tr>`).join('')}
      </tbody></table></div>
      <div class="small rc-sum">${r.items.length} line${r.items.length === 1 ? '' : 's'} · ${esc(fmtMoney(sum))}${r.subtotal != null ? ` · receipt subtotal ${esc(fmtMoney(r.subtotal))}${Math.abs(r.subtotal - sum) > 0.02 ? ' <span class="warn">(doesn\'t add up: a line may be missing or misread)</span>' : ''}` : ''}${r.tax != null ? ` · tax ${esc(fmtMoney(r.tax))}` : ''}${r.total != null ? ` · total ${esc(fmtMoney(r.total))}` : ''}</div>
      <div class="row"><span class="spacer"></span><button class="btn" id="rccancel">Cancel</button><button class="btn primary" id="rcsave">Put on the list</button></div>`;
    $$('tr[data-i]', box).forEach(tr => { $('[data-k="kind"]', tr).value = r.items[+tr.dataset.i].kind; });
    // what saving does with each line; one item can't be two lines
    const say = () => {
      const n = {}, trs = $$('tr[data-i]', box);
      const picks = trs.map(tr => $('[data-k="on"]', tr).checked && $('[data-k="match"]', tr).value);
      picks.filter(Boolean).forEach(id => { n[id] = (n[id] || 0) + 1; });
      trs.forEach((tr, i) => {
        const s = picks[i] && ws.shopping.find(x => x.id === picks[i]), w = $('.rc-what', tr), twice = s && n[s.id] > 1;
        w.className = 'small rc-what ' + (twice ? 'warn' : 'faint');
        w.textContent = !$('[data-k="on"]', tr).checked ? 'Left out' : !s ? 'A new item' : twice ? 'Picked for two lines: it can only be one'
          : s.receipt?.id && s.bought === $('#rcdate').value ? 'Already here from a receipt: just updated' : s.status === 'have' ? 'Already here: gets this price and receipt' : 'Gets marked Have it';
      });
      return !Object.values(n).some(k => k > 1);
    };
    $$('[data-k="match"], [data-k="on"]', box).forEach(x => { x.onchange = say; });
    $('#rcdate').onchange = say;
    say();
    R.ok = say;
    $('#rccancel').onclick = closeModal;
    $('#rcsave').onclick = save;
  }

  async function save() {
    const r = R.read, btn = $('#rcsave');
    const rows = $$('#rcform tr[data-i]').map(tr => {
      const it = r.items[+tr.dataset.i], v = (k) => $(`[data-k="${k}"]`, tr);
      return { ...it, on: v('on').checked, name: v('name').value.trim(), kind: v('kind').value, qty: Math.max(1, +v('qty').value || 1), price: money(v('price').value), match: v('match').value };
    }).filter(x => x.on && x.name);
    if (!rows.length) { toast('Nothing ticked'); return; }
    if (!R.ok()) { toast('Two lines are matched to the same item: change one of them'); return; }
    const store = $('#rcstore').value.trim(), date = $('#rcdate').value || '';
    btn.disabled = true;
    let receipt = null;
    if (R.file) {
      try {
        st('Saving the receipt…');
        const up = await uploadFile(R.file, R.file.name || 'receipt');
        receipt = { id: up.id, name: R.file.name || 'receipt', thumb: null, view: null };
        if (R.made?.thumb) receipt.thumb = (await uploadFile(R.made.thumb, `preview of ${receipt.name}.jpg`).catch(() => null))?.id || null;
        if (R.made?.copy) receipt.view = (await uploadFile(R.made.copy, receipt.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg').catch(() => null))?.id || null;
      } catch (e) { toast(`The receipt wasn't saved (${e.message}); the items still go on the list`); }
    }
    let added = 0, ticked = 0;
    for (const x of rows) {
      const s = x.match && ws.shopping.find(y => y.id === x.match);
      const fields = { status: 'have', price: fmtMoney(x.price), qty: x.qty, ...(date ? { bought: date } : {}), ...(receipt ? { receipt } : {}),
        ...(x.warranty && !s?.warranty ? { warranty: x.warranty } : {}), ...(x.core && !s?.core ? { core: { amt: fmtMoney(x.core), st: 'owed' } } : {}) };
      if (s) {
        ws.updateShop(s.id, { ...fields, ...(store ? { store } : {}), ...(s.source || !store ? {} : { source: store }), ...(s.pn || !x.pn ? {} : { pn: x.pn }) });
        ticked++;
      } else {
        ws.addShop({ ...fields, name: x.name, kind: x.kind, pn: x.pn || '', source: store, ...(store ? { store } : {}) });
        added++;
      }
    }
    closeModal();
    toast([added && `${added} added`, ticked && `${ticked} matched to the list`].filter(Boolean).join(', ') + (store ? ` from ${store}` : ''));
    openShopping({ view: 'list' });   // shows them (and redraws the list when it's open)
  }
}
