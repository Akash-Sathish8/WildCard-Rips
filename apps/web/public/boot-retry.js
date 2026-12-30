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
      var last;
      var again;
      try {
        last = sessionStorage.getItem(KEY);
        again = last !== null && Date.now() - Number(last) < 600000;
        if (again && sessionStorage.getItem(FINAL) === last) return;
      } catch {
        return;
      }
      pending = true;
      setTimeout(function retry() {
        var root = document.getElementById('root');
        if (leaving || !root || root.hasChildNodes()) return;
        if (!navigator.onLine) {
          addEventListener('online', retry, { once: true });
          return;
        }
        try {
          if (sessionStorage.getItem(KEY) !== last) return;
          // The phone may have slept for hours. Count from the actual reload.
          var at = String(Date.now());
          if (again) sessionStorage.setItem(FINAL, at);
          sessionStorage.setItem(KEY, at);
        } catch {
          return;
        }
        location.reload();
      }, again ? 6000 : 1500);
    },
    true,
  );
})();
