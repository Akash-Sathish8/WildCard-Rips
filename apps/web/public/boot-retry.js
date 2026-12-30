/*
 * Loaded before the app. If its own scripts can't load, try a fresh page. Share the first
 * reload with app/recovery.ts (a missing lazy chunk). Only the next document can try once
 * more, a few seconds later, if the edge is still behind.
 */
/* global addEventListener, document, location */
(function () {
  var KEY = 'wc.chunkReload';
  var FINAL = 'wc.chunkReload.final';
  var first;
  var again;
  try {
    first = sessionStorage.getItem(KEY);
    again = first !== null && Date.now() - Number(first) < 600000;
    if (again && (Date.now() - Number(first) > 30000 || sessionStorage.getItem(FINAL) === first)) return;
  } catch {
    return;
  }
  var pending = false;
  var leaving = false;
  addEventListener('beforeunload', function () { leaving = true; });
  function retry() {
    if (pending || leaving) return;
    try {
      if (sessionStorage.getItem(KEY) !== first) return;
      if (again) {
        if (Date.now() - Number(first) > 30000) return;
        sessionStorage.setItem(FINAL, first);
      } else {
        sessionStorage.setItem(KEY, String(Date.now()));
      }
    } catch {
      return;
    }
    pending = true;
    setTimeout(function () {
      if (!leaving) location.reload();
    }, again ? 6000 : 1500);
  }
  if (again) addEventListener('vite:preloadError', retry);
  addEventListener(
    'error',
    function (e) {
      var el = e.target;
      if (!el || (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK')) return;
      if (el.tagName === 'LINK' && !/\b(stylesheet|modulepreload)\b/.test(el.rel)) return;
      var src = el.src || el.href || '';
      if (src.indexOf(location.origin + '/') !== 0) return;
      var root = document.getElementById('root');
      if (!root || !root.hasChildNodes()) retry();
    },
    true,
  );
})();
