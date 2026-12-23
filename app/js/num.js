// num: numbers people type (request 57). Prices come as "$14.07", "$40-60", "$89 (was $120)", "2 x $14.07"; readings as "142,530",
// "142530.5", "142k". Stripping everything but the digits glued two numbers together ($40-60 counted as $4,060).
// store.py `money_of` / `miles_of` do the same on the server: keep them in step.
const N = String.raw`\d+(?:\.\d+)?|\.\d+`;
/** the first amount with a $ in front, else the first number (after a "2 x"); null when there's none */
export const moneyOrNull = (v) => {
  const s = String(v ?? '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const m = s.match(new RegExp(String.raw`\$\s*(${N})`)) || s.replace(/^\s*\d+\s*[x×@]\s*(?=[\d.])/i, '').match(new RegExp(`(${N})`));
  return m ? parseFloat(m[1]) : null;
};
export const moneyOf = (v) => moneyOrNull(v) ?? 0;
/** a whole number of miles (or months): the first number, thousands separators and tenths dropped; null when there's none */
export const milesOf = (v) => {
  let s = String(v ?? '').replace(/,/g, '').replace(/(\d) (?=\d{3}(?!\d))/g, '$1');
  const k = s.match(/^\s*(\d+(?:\.\d+)?)\s*k\b/i);
  if (k) return Math.round(parseFloat(k[1]) * 1000);
  if (/^\s*\d{1,3}(\.\d{3})+(?!\d)/.test(s)) s = s.replace(/\./g, '');
  const m = s.match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
};
