/*
 * Loaded before the app (index.html). In the seconds a new deploy takes to reach every edge, a
 * page from one version can ask for the other version's scripts and get 404s: the app never
 * starts and the page stays blank (2026-12-16, seen in Cloudflare's logs during two deploys).
 * Then reload once: a moment later the page and its scripts come from the same version. Only
 * before the app has drawn anything (after that, app/recovery.ts handles a missing chunk), and at
 * most once every 10 minutes, so a real outage is never a reload loop. Not a module, no imports:
 * it must work when the app's own scripts don't.
 */
/* global addEventListener, document, location */
(function () {
  var KEY = 'rip:boot-retry';
  addEventListener(
    'error',
    function (e) {
      var el = e.target;
      if (!el || (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK')) return;
      if (el.tagName === 'LINK' && !/\b(stylesheet|modulepreload)\b/.test(el.rel)) return;
      var src = el.src || el.href || '';
      if (src.indexOf(location.origin + '/') !== 0) return;
      var root = document.getElementById('root');
      if (root && root.hasChildNodes()) return;
      try {
        if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 600000) return;
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch {
        return;
      }
      setTimeout(function () {
        location.reload();
      }, 1500);
    },
    true,
  );
})();
