import { readFileSync, writeFileSync } from 'node:fs';
import { quantile } from '../lib/image.mjs';

// Visual checks of the rendered products, including the closed covers.
// This only vetoes scored passes. A fresh fit has no review and stays on
// its photo until the sheets have been reviewed and this step is run.
const seen = new Set([54, 57, 83, 110, 125, 267, 270, 280, 812, 814, 815, 835, 840, 844]);
const objections = new Map([
  [108, 'The portrait is missing and the brown cover is too generic'],
  [142, 'The unprinted peach lid loses the identifying floral design']
]);
const dir = '../../out/';
const scores = JSON.parse(readFileSync(dir + '_scores.json'));

const decisions = scores.map(s => {
  const file = 'three-items-cases/' + s.id + '.json';
  const item = JSON.parse(readFileSync(file));
  if (item.id !== s.id || item.title !== s.title || item.kind !== s.kind)
    throw Error(s.id);
  const eligible = s.verdict === 'pass' && !s.risk.length && !item.flags.length;
  const review = eligible && seen.has(s.n) ? 'pass' : 'photo';
  const objection = eligible && review === 'photo' ? (objections.get(s.n) ?? 'Needs visual review') : undefined;
  const json = JSON.stringify({ ...item, review });
  if (Buffer.byteLength(json) > 15000)
    throw Error('over budget ' + s.id);
  writeFileSync(file, json);
  return { ...s, review, objection, omissions: item.omissions };
});
writeFileSync(dir + 'decisions.json', JSON.stringify(decisions, null, 2));
for (const kind of ['palette', 'compact', 'jar']) {
  const group = decisions.filter(s => s.kind === kind);
  const pass = group.filter(s => s.review === 'pass').length;
  const measured = group.filter(s => s.outline !== undefined).map(s => s.outline);
  const [median, p10] = [.5, .1].map(q => quantile(measured, q).toFixed(3));
  console.log({ kind, pass, photo: group.length - pass, measured: measured.length, median, p10 });
}

const rows = decisions.filter(s => s.omissions.length).map(s =>
  '| ' + s.n + ' | ' + s.title + ' | ' + s.review + ' | ' + s.omissions.join(', ') + ' |');
writeFileSync(dir + 'omissions.md', [
  '# Case omissions', '',
  'Rows describe the fitted previews. Products marked photo keep the complete original photo. No separate swatch or second view was removed from the scored photos.',
  '',
  '## Accessories and secondary views', '',
  'The six fitted exceptions were 242, 243, 246, 247, 248 and 823. The tray slots are visible, so the previews leave the slots empty. The complete image, including each applicator, still counts against the fit. All six retain photos.',
  '',
  'I kept the original photos for touching swatches or spilled product (65, 75, 76, 79, 274, 804), for overlapping views or packaging (71, 249, 259, 846), and for loose lids with other pieces (52, 159, 818, 820). The small Tatcha applicator is separate, but the lid overlaps the pot. The Dior applicators in 56 sit beside an irregular pan layout.',
  '',
  '## Fitted previews', '',
  'A plain lid omits exterior graphics, including portraits, foil, embossed lettering and all-over illustrations. Clear covers and windows are approximated as opaque in rejected previews. Mirror reflections simplify the pan surface to its base color. Fine powder lettering, pressed patterns and shade names can be incomplete.',
  '', '| ID | Item | Decision | Details omitted or simplified |',
  '| --- | --- | --- | --- |', ...rows, '',
  '## Unfitted photos', '',
  'The following products retain the original composition. Overlapping lids, swatches, puffs, packages and secondary views were left intact. No detached element was used to infer the main silhouette.',
  '', ...decisions.filter(s => s.outline === undefined).map(s => '- ' + s.n + ' ' + s.title), ''
].join('\n'));

// Reuse the exact sheet images so the index and offline review cannot
// disagree. Keep the higher resolution groups for all numeric passes.
const escaped = str => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const order = readFileSync(dir + 'review-order.txt', 'utf8').trim().split('\n').map(row => Number(row.split(' ')[0]));
const kept = decisions.filter(s => s.review === 'pass').length;
function card(s, i) {
  const reviewIndex = order.indexOf(s.n);
  const pos = reviewIndex < 0 ? i % 20 : reviewIndex % 20;
  const length = reviewIndex < 0 ? decisions.length : order.length;
  const image = reviewIndex < 0 ? 'sheet' + (1 + Math.floor(i / 20)) : 'review' + (1 + Math.floor(reviewIndex / 20));
  const lines = Math.ceil(Math.min(20, length - 20 * Math.floor((reviewIndex < 0 ? i : reviewIndex) / 20)) / 2);
  const crop = 'background-image:url(' + image + '.png);background-size:200% ' + lines * 100 + '%;background-position:' + (pos % 2 * 100) + '% ' + (100 * Math.floor(pos / 2) / Math.max(1, lines - 1)) + '%';
  const stats = s.outline === undefined ? 'Unfitted' : [
    (s.outline * 100).toFixed(1) + '% outline', s.color.toFixed(2) + ' color error',
    s.label === null ? 'No print detected' : s.label.toFixed(3) + ' print'
  ].join(' · ');
  const missed = [];
  if (s.outline < .97) missed.push('outline below 97%');
  if (s.color > 9) missed.push('color error above 9');
  if (s.label != null && s.label < .65) missed.push('print below 0.65');
  const reasons = [s.objection, ...missed, ...s.risk, ...s.omissions].filter(Boolean).join(' · ');
  return `<article class="${s.review}" id="item${s.n}">
  <small>${s.n} &nbsp; ${s.kind} &nbsp; / &nbsp; ${s.review === 'pass' ? '3D' : 'Photo'}</small>
  <h2>${escaped(s.title)}</h2>
  <a href="${image}.png" aria-label="Open full comparison sheet"><div class="row" style="${crop}"></div></a>
  <p>${stats}</p><p>${escaped(reasons)}</p></article>`;
}
writeFileSync(dir + 'index.html', `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Makeup case review</title>
<style>
body{background:#f7f5f1;color:#231f21;font:16px/1.45 system-ui;max-width:1100px;margin:3em auto;padding:0 3%}
h1{font:normal 2.6em Georgia;margin:0} h2{font-size:1.1em;margin:.2em 0 1em}
a{color:#60475c} article{border-top:1px solid #ccc5c0;padding:1.4em 0}
small{font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#785042}
.pass small{color:#196453}p{margin:.4em 0} article p+p{color:#675f63;font-size:.9em}
.row{aspect-ratio:4;background-repeat:no-repeat}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(475px,100%),1fr));gap:0 2em;margin-top:1.4em}
#kept:checked~main .photo,#photos:checked~main .pass{display:none}
label{margin-right:1em;cursor:pointer}nav{margin:1em 0}input{accent-color:#196453}
</style><h1>Makeup cases</h1>
<p>Each group shows the original, the scored front, a three-quarter view and the closed case or open jar. Select a group for the full sheet.</p>
<nav><a href="mirrors.png">Open mirrors</a> · <a href="relief.png">Pressed patterns</a> · <a href="omissions.md">Omissions</a></nav>
<input type="radio" name="view" id="all" checked><label for="all">All ${decisions.length}</label>
<input type="radio" name="view" id="kept"><label for="kept">3D (${kept})</label>
<input type="radio" name="view" id="photos"><label for="photos">Photo (${decisions.length - kept})</label>
<main>${decisions.map(card).join('\n')}</main></html>`);
