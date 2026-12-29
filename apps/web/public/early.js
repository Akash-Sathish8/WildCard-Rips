/*
 * What the first screen needs, asked for with the page instead of after the app's script (index.html;
 * the tag's data- attributes are written by the build, vite.config.ts). On a slow phone the app's
 * script takes a second and a half to arrive, and the packs and the pack's own page used to be asked
 * for only then, one after the other. The screen's own code is asked for here too, but as the least
 * urgent of it all: at the usual urgency it only pushed the app's script back on a slow line, and
 * everything was ready to tap later (measured, 27 Dec 2026); behind it, it fills the wait instead.
 *
 * The build puts this file inside index.html, so that it runs with the page instead of a round trip
 * later. The site's security headers allow it by its hash (public/_headers): after a change here the
 * build, and test/inline.test.ts, say the new one.
 *
 * The packs are asked for by the page itself, exactly as the app would (api/client.ts: same address,
 * same cookie rule, never from a cache), and handed over once (app/early.ts). Only the catalog: who
 * is signed in is never asked here (CLAUDE.md, Signing in). Anything that goes wrong is nothing: the
 * app asks again itself. Not a module, no imports, and only old syntax: a browser too old for it
 * must still reach the app.
 */
/* global document, location, window */
(function () {
  var tag = document.currentScript;
  var pack = /^\/packs\/([^/]+)\/?$/.exec(location.pathname);
  var shelf = /^\/(packs\/?)?$/.test(location.pathname);
  if (!tag || (!pack && !shelf)) return;
  // Which first screen (index.html).
  document.documentElement.setAttribute('data-early', pack ? 'pack' : 'shelf');

  var api = tag.getAttribute('data-api');
  if (!api || typeof fetch !== 'function') return;
  var shared = false;
  try {
    shared = localStorage.getItem('rip.catalogShared') === '1';
  } catch {
    // Private mode: with the cookie, as the app does.
  }
  var region = tag.getAttribute('data-region');
  var ask = function (path) {
    return fetch(api + path, { credentials: shared ? 'omit' : 'include', cache: 'no-store', headers: region ? { 'x-dev-region': region } : {} }).then(function (res) {
      return res.ok ? res.json() : null;
    });
  };
  var nothing = function () {
    return null;
  };
  var packs = ask('/packs').catch(nothing);
  /** The linked pack, from the list. */
  var linked = function (list) {
    var all = (list && list.packs) || [];
    for (var j = 0; j < all.length; j++) if (encodeURIComponent(all[j].slug) === pack[1]) return all[j];
    return null;
  };
  var fill = function (name, text) {
    var el = document.querySelector('#early [data-fill="' + name + '"]');
    if (el) el.textContent = text;
  };
  window.__early = {
    api: api,
    shared: shared,
    packs: packs,
    pack: !pack
      ? null
      : packs
          .then(function (list) {
            var it = linked(list);
            if (!it) return null;
            // Its name and price, on screen while the app is still on its way (cents, as formatMoney).
            if (document.documentElement.getAttribute('data-early') === 'pack' && /^\d+$/.test(it.priceCents)) {
              fill('name', it.name);
              fill('price', '$' + String(Math.floor(it.priceCents / 100)).replace(/\B(?=(\d{3})+$)/g, ',') + '.' + ('0' + (it.priceCents % 100)).slice(-2));
            }
            return ask('/packs/' + it.id);
          })
          .catch(nothing),
  };
  // The pack's box, drawn before the app is in: app/earlyBox.ts, after the files it is made of.
  var files = (tag.getAttribute('data-box') || '').split(' ');
  for (var i = 0; i < files.length; i++) {
    if (!files[i]) continue;
    var last = i === files.length - 1;
    var el = document.createElement(last ? 'script' : 'link');
    el.crossOrigin = '';
    if (last) {
      el.type = 'module';
      el.src = files[i];
    } else {
      el.rel = 'modulepreload';
      el.href = files[i];
    }
    document.head.appendChild(el);
  }
  // This screen's own code and styles, ready for when the app asks for them.
  var screen = (tag.getAttribute(pack ? 'data-pack' : 'data-shelf') || '').split(' ');
  for (var k = 0; k < screen.length; k++) {
    if (!screen[k]) continue;
    var ahead = document.createElement('link');
    ahead.setAttribute('fetchpriority', 'low');
    if (/\.css$/.test(screen[k])) {
      ahead.rel = 'preload';
      ahead.as = 'style';
    } else {
      ahead.rel = 'modulepreload';
    }
    ahead.crossOrigin = '';
    ahead.href = screen[k];
    document.head.appendChild(ahead);
  }
})();
