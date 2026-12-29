/** What stops an item from being built well even when its front view matches. */
export function risks(item, s, render) {
  const r = [...item.flags];
  if (item.footprint && (item.footprint.value === 'other' || item.footprint.confidence < 0.5)) r.push('depth unknown');
  if (item.category !== 'wallets') {
    if (item.symmetry < 0.95) r.push('uneven shape');
    if (item.split.confidence < 0.5) r.push('cap line unsure');
  } else if (item.wallet.texture.value === 'monogram' || item.wallet.texture.value === 'weave') r.push('patterned leather');
  // Legacy fits discounted the ink by the fraction of contours discarded.
  // High pixel overlap can hide a word made of just a few surviving strokes.
  if (item.art?.some((a) => a.kind === 'ink' && a.confidence <= 0.2)) r.push('fragmented lettering');
  // A model read the flat redraw; a real render has to be read again.
  if (!render && item.read && item.read.name !== 'readable' && item.read.name !== 'none on product') r.push('name not readable');
  if (!render && item.read?.stray) r.push('stray marks');
  if (s.missed > 0.1) r.push('busy surface');
  return [...new Set(r)];
}

export function verdict(s, risk) {
  if (s.outline < 0.93 || s.color > 16 || (s.label !== null && s.label < 0.35)) return 'photo';
  if (risk.includes('lopsided') || risk.includes('patterned leather')) return 'photo';
  if (s.outline >= 0.97 && s.color <= 9 && (s.label === null || s.label >= 0.65) && !risk.length) return 'pass';
  return 'fix';
}
