/** Dense print only. Each ! starts a closed polygon. Coordinates are successive
 * signed deltas in units of the leading scale, in printable base 45 varints.
 * Expand once at load time so the flat proof and the canvas see the same SVG. */
export function printPath(path: string): string {
  if (!path.startsWith('~')) return path;
  const step = Number(path[1]);
  let i = 2;
  const delta = () => {
    let n = 0;
    for (let m = 1; i < path.length; m *= 45) {
      const code = path.charCodeAt(i++);
      const digit = code - (code > 92 ? 36 : 35);
      n += (digit % 45) * m;
      if (digit < 45) break;
    }
    return (n % 2 ? -(n + 1) / 2 : n / 2) * step;
  };
  let x = 0, y = 0, svg = '';
  while (i < path.length) {
    const move = path[i] === '!';
    if (move) i++;
    const dx = delta();
    const dy = delta();
    x += dx;
    y += dy;
    svg += move ? (svg ? 'Z' : '') + `M${x} ${y}l` : ` ${dx} ${dy}`;
  }
  return svg && svg + 'Z';
}
