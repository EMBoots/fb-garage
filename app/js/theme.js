// Light / dark theme. Loaded as a plain script in <head> so the saved theme applies before the page draws.
(function () {
  var t = 'dark';
  try { t = JSON.parse(localStorage.getItem('garage:theme')) === 'light' ? 'light' : 'dark'; } catch (e) { /* private mode */ }
  if (t === 'light') document.documentElement.dataset.theme = 'light';
})();
