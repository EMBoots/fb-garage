// Light / dark theme. Loaded as a plain script in <head> so the saved theme applies before the page draws.
// The Christmas theme (ui/xmas.js) goes on top of either one: from the day after Thanksgiving (the fourth Thursday in November) until
// the new year starts, every year. View › Christmas theme turns it off.
window.peegXmas = function (now) {
  var d = now || new Date(), m = d.getMonth();
  if (m !== 10) return m === 11;
  var first = new Date(d.getFullYear(), 10, 1).getDay();        // 0 = Sunday
  return d.getDate() > 22 + (4 - first + 7) % 7;
};
(function () {
  var t = 'dark', x = true;
  try { t = JSON.parse(localStorage.getItem('garage:theme')) === 'light' ? 'light' : 'dark'; } catch (e) { /* private mode */ }
  try { x = JSON.parse(localStorage.getItem('garage:xmas')) !== false; } catch (e) { /* private mode */ }
  if (t === 'light') document.documentElement.dataset.theme = 'light';
  if (x && window.peegXmas()) document.documentElement.dataset.xmas = '1';
})();
