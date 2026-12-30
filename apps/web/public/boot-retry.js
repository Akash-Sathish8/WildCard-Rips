/*
 * Only for a page that never started. A second try gives a slow edge a few more seconds.
 * Lazy chunks have their own single attempt in app/recovery.ts.
 */
/* global addEventListener, document, location */
(function () {
  var KEY = 'rip:boot-retry';
  var FINAL = 'rip:boot-retry.final';
  var pending = false;
  var leaving = false;
  addEventListener('beforeunload', function () { leaving = true; });
  addEventListener(
    'error',
    function (e) {
      if (pending || leaving) return;
      var el = e.target;
      if (!el || (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK')) return;
      if (el.tagName === 'LINK' && !/\b(stylesheet|modulepreload)\b/.test(el.rel)) return;
      var src = el.src || el.href || '';
      if (src.indexOf(location.origin + '/') !== 0) return;
      var root = document.getElementById('root');
      if (root && root.hasChildNodes()) return;
      var now = Date.now();
      var first;
      var again;
      try {
        first = sessionStorage.getItem(KEY);
        again = first !== null && now - Number(first) < 600000;
        if (again && (now - Number(first) > 30000 || sessionStorage.getItem(FINAL) === first)) return;
      } catch {
        return;
      }
      pending = true;
      setTimeout(function () {
        var root = document.getElementById('root');
        if (leaving || !root || root.hasChildNodes() || !navigator.onLine) return;
        if (Date.now() - (again ? Number(first) : now) > 30000) return;
        try {
          if (sessionStorage.getItem(KEY) !== first) return;
          if (again) sessionStorage.setItem(FINAL, first);
          else sessionStorage.setItem(KEY, String(now));
        } catch {
          return;
        }
        location.reload();
      }, again ? 6000 : 1500);
    },
    true,
  );
})();
