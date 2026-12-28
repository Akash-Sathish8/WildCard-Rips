# A cheap Android phone on a slow line, 2026-12-27

The production build in Chromium at 390 px, processor slowed 4 times, 1.6 Mbps and 150 ms each way.
There is no graphics card here, so the processor paints everything: worse than a real phone, and useful for comparing.
**Not tried on a real Android phone.**

| | Before | Now | Budget (fails the test) |
|---|---|---|---|
| Packs page, tap to tappable pack | 2.7 s, 296 KB (473 KB for the whole visit) | same | 3 round trips, 290 KB and 250 ms of processor before the tap; 490 KB for the visit |
| Pack link, tap to tappable | 2.6 s, 310 KB (468 KB for the whole visit) | same | the same |
| First paint | 0.9 s (pack link 1.2 s) | same | |
| Layout shift | 0 | 0 | 0.05 |
| The opening, first rip | 21 fps | 27 fps | |
| The opening, rips after that | 20 fps | 31 fps | 28 ms of processor a frame (now 16 to 19); 2.2 million pixels in the heaviest frame (now 2.05), 0.9 on average |
| Memory, 5th to 30th rip in a row | 8.4 to 9.2 MB | same | 4 MB more |
| Page elements, 5th to 30th rip | 755 to 758 | same | 80 more |

**What was slow.** Seven tenths of an opening's time went on repainting its canvases at full sharpness; our own
code was a tenth. **The fix.** A phone that falls behind now gets 1.25 pixels to a point, not 2, and the next opening
starts that way. Side by side the two look almost the same. Phones that keep up are untouched.

The budgets are `apps/web/e2e/budget.spec.ts` (Chromium phone, in the normal e2e run). **None is held to a clock**
(2026-12-28): a deploy waits for these tests, and on a busy 2-core machine the old limits failed (5.9 s against 5, 2.9 frames
a second against 5) with nothing wrong. They count what makes a phone slow, which came out the same on two crowded cores
as on a quiet machine:

- **Before the first tap:** round trips in a row, KB, and processor time. All of that budget is about 3 s on the phone above; the old limit was 5.
- **The opening:** processor time a frame for the whole browser, drawing included, and the pixels in its heaviest frame. It fails at about
  1.6 times today's cost; the old floor failed at about 4. Checked to fail: 20 ms of extra work a frame (35 ms against 28) and the fix above removed. Not caught: a full-screen blur alone (23 ms).

Processor time is measured against a fixed piece of work, so a slower machine counts the same. Downloads are counted for the whole visit. **Correction, 2026-12-28:** the tappable figures were measured on a computer
with our text font installed. A phone also fetches Inter (47 KB), so the visit totals above are GitHub's, and measured without the font installed the times are 2.9 s (packs) and 3.3 s (pack link).
