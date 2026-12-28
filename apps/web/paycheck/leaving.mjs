/**
 * WebKit reports a request it cancelled because the page was left as an uncaught error: "Fetch API
 * cannot load <url> due to access control checks". Nothing is wrong (the page is gone, and the app
 * catches it), but the words are the same as for a real CORS failure. On 2026-12-28 it stopped one
 * good web deploy and rolled another back: the check left the page while /packs was still loading.
 *
 * So only a request that was still unanswered when the check itself left the page is forgiven, once
 * each. One made by the page it went to, or while staying, still fails the check.
 */
export function watchLeaving(page) {
  const open = new Map();
  const dropped = [];
  const where = (url) => { const u = new URL(url); return `${u.host}${u.pathname}`; };
  page.on('request', (r) => open.set(r, where(r.url())));
  page.on('requestfinished', (r) => open.delete(r));
  page.on('requestfailed', (r) => open.delete(r));
  return {
    /** Runs a goto or a reload, remembering what was still loading when it began. */
    async leave(go) {
      dropped.length = 0;
      dropped.push(...open.values());
      return await go();
    },
    /** True, once per request, when this error is only a request dropped by leaving. */
    isDropped(message) {
      const m = /([^/\s]+\/\S*?)(?:\?\S*)? due to access control checks\.?$/.exec(message);
      const i = m ? dropped.indexOf(m[1]) : -1;
      if (i < 0) return false;
      dropped.splice(i, 1);
      return true;
    },
  };
}
