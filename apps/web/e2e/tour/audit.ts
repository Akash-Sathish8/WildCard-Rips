/**
 * The checks the UI tour runs on every screen. Each returns findings (never throws) so one run
 * reports everything; the spec decides whether findings fail it.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export interface Finding {
  check: string;
  detail: string;
}

/**
 * Layout checks inside the page:
 * - overflow: a visible element reaches past the viewport's sides and nothing clips it;
 * - covered: at the end of the scroll, the last piece of content sits under a fixed bar;
 * - target: a control smaller than 44×44 on a touch screen (inline text links excepted);
 * - input-zoom: a text input under 16px on a touch screen (iOS zooms the page in);
 * - truncated: text cut short with an ellipsis or a clamp (a hint, not always wrong).
 */
export async function layoutAudit(page: Page, touch: boolean): Promise<Finding[]> {
  // Scroll the document (and any open sheet) to the end first, so "covered" sees the last row.
  await page.evaluate(async () => {
    const scrollers = [document.scrollingElement, ...document.querySelectorAll('.sheet, .sheet-body, [data-scroll]')];
    for (const el of scrollers) if (el) el.scrollTop = el.scrollHeight;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(250);
  return page.evaluate((touch: boolean) => {
    const out: { check: string; detail: string }[] = [];
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const describe = (el: Element) => {
      const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      const label = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${el.tagName.toLowerCase()}${cls}${label ? ` "${label}"` : ''}`;
    };
    const visible = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const hiddenByAncestor = (el: Element) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return true;
        if (p.getAttribute('aria-hidden') === 'true' && p.closest('[inert]')) return true;
      }
      return false;
    };
    /** True when some ancestor clips the element on the x axis (overflow other than visible). */
    const clippedX = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox !== 'visible') {
          const pr = p.getBoundingClientRect();
          if (pr.left >= -1 && pr.right <= vw + 1) return true;
        }
      }
      return false;
    };

    const all = [...document.body.querySelectorAll('*')];
    // overflow
    const seen = new Set<Element>();
    for (const el of all) {
      if (!visible(el) || hiddenByAncestor(el)) continue;
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      const r = el.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && !clippedX(el)) {
        if ([...seen].some((s) => s.contains(el))) continue;
        seen.add(el);
        out.push({ check: 'overflow', detail: `${describe(el)} spans ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}` });
      }
    }

    // covered: fixed or sticky bars at the bottom against the last content above them.
    const bars = all.filter((el) => {
      const s = getComputedStyle(el);
      if (s.position !== 'fixed' && s.position !== 'sticky') return false;
      if (!visible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.bottom >= vh - 2 && r.top > vh * 0.5 && r.width > vw * 0.3;
    });
    const content = all.filter((el) => {
      if (!visible(el) || hiddenByAncestor(el)) return false;
      if (bars.some((b) => b.contains(el) || el.contains(b))) return false;
      const s = getComputedStyle(el);
      if (s.position === 'fixed') return false;
      // Part of a bar itself (a tab in the tab bar): a bar over another bar, as the tab bar sits
      // over the page's soft bottom edge, isn't content covered.
      for (let n = el.parentElement; n; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return false;
      const tag = el.tagName.toLowerCase();
      const leaf = el.children.length === 0 && (el.textContent ?? '').trim().length > 0;
      return leaf || ['button', 'a', 'input', 'img', 'select', 'textarea'].includes(tag);
    });
    for (const bar of bars) {
      const br = bar.getBoundingClientRect();
      for (const el of content) {
        const r = el.getBoundingClientRect();
        // Only things that end inside the bar's band and can't scroll out from under it.
        if (r.bottom > br.top + 2 && r.top < br.bottom && r.right > br.left && r.left < br.right) {
          // A bar only covers what's in its own layer: the page, one sheet, or the rip stage. A
          // sheet's pinned action over the page behind it (or the page's bar under a modal) isn't.
          const layer = (n: Element) => n.closest('.sheet, .rip');
          if (layer(el) !== layer(bar)) continue;
          out.push({ check: 'covered', detail: `${describe(el)} under ${describe(bar)}` });
          break;
        }
      }
    }

    if (touch) {
      for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="switch"], [role="link"]')) {
        if (!visible(el) || hiddenByAncestor(el)) continue;
        if ((el as HTMLInputElement).type === 'hidden') continue;
        const r = el.getBoundingClientRect();
        const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
        // The hit area: the box, grown by an absolutely positioned ::after (base.css .hit-44), or
        // the whole <label> a switch or checkbox sits in.
        let w = r.width;
        let h = r.height;
        const after = getComputedStyle(el, '::after');
        if (after.content !== 'none' && after.position === 'absolute') {
          const px = (v: string) => (v.endsWith('px') ? Math.min(0, parseFloat(v)) : 0);
          w -= px(after.left) + px(after.right);
          h -= px(after.top) + px(after.bottom);
        }
        const label = el.closest('label');
        if (label) {
          const lr = label.getBoundingClientRect();
          w = Math.max(w, lr.width);
          h = Math.max(h, lr.height);
        }
        // Medium sheets are drawn scaled to (W - 16) / W, as on iOS: allow for it.
        const scaled = el.closest('.sheet.detent-medium') ? (vw - 16) / vw : 1;
        if (!inline && (w < 44 * scaled - 0.5 || h < 44 * scaled - 0.5)) {
          out.push({ check: 'target', detail: `${describe(el)} is ${Math.round(w)}×${Math.round(h)}` });
        }
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
          const size = parseFloat(getComputedStyle(el).fontSize);
          const type = (el as HTMLInputElement).type;
          if (size < 16 && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(type)) {
            out.push({ check: 'input-zoom', detail: `${describe(el)} has ${size}px text` });
          }
        }
      }
    }

    // clipped: a line of text, a button or an image cut through by the edge of a box that clips
    // (a sheet's scrolling body over its pinned actions, the rip panel's details): on a short
    // phone (Safari with its bars) it reads as one card on top of another. Long lists that run on
    // past a scroll edge are fine: mark their scroller data-scroll-list.
    for (const el of all) {
      if (!visible(el) || hiddenByAncestor(el)) continue;
      const tag = el.tagName.toLowerCase();
      const leaf = el.children.length === 0 && (el.textContent ?? '').trim().length > 0;
      // A card: a box drawn with its own edge or fill (cut through, it reads as one card over another).
      const st = getComputedStyle(el);
      const card = parseFloat(st.borderBottomWidth) > 0 || (st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent');
      if (!leaf && !card && !['button', 'img'].includes(tag)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 4) continue;
      // Every box on the way up that clips (a card's rounded corners, the sheet's scrolling body).
      for (let clip = el.parentElement; clip && clip !== document.body; clip = clip.parentElement) {
        if (getComputedStyle(clip).overflowY === 'visible') continue;
        if (clip.closest('[data-scroll-list]')) break;
        const c = clip.getBoundingClientRect();
        if (c.height < 4) continue;
        // Cut at the bottom edge while scrolled to the top: what the player sees on arrival.
        const cutBottom = clip.scrollTop < 2 && r.top < c.bottom - 2 && r.bottom > c.bottom + 2;
        if (cutBottom) {
          out.push({ check: 'clipped', detail: `${describe(el)} cut by ${describe(clip)} (${Math.round(r.top)}..${Math.round(r.bottom)} in ${Math.round(c.top)}..${Math.round(c.bottom)})` });
          break;
        }
      }
    }

    for (const el of all) {
      if (!visible(el) || el.children.length > 0) continue;
      const s = getComputedStyle(el);
      const ellipsis = s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
      const clamped = s.webkitLineClamp !== 'none' && s.webkitLineClamp !== '' && el.scrollHeight > el.clientHeight + 1;
      if (ellipsis || clamped) out.push({ check: 'truncated', detail: describe(el) });
    }
    return out;
  }, touch);
}

/** axe-core, serious and critical only. */
export async function axeAudit(page: Page): Promise<Finding[]> {
  const res = await new AxeBuilder({ page }).disableRules(['region']).analyze();
  return res.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.slice(0, 4).map((n) => ({ check: `axe:${v.id}`, detail: `${n.target.join(' ')}: ${v.help}` })));
}
