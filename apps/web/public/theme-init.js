// Applied before first paint to avoid a light/dark flash. Kept external for CSP.
(function () {
  try {
    var pref = localStorage.getItem('ai1p-theme') || 'system';
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {}
})();
