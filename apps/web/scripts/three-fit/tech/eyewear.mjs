// Landmarks on the visible (near) rim, in a 480-wide product view.
// Follow the local normal to the maximum RGB or alpha transition. Project
// back onto the front plane using the two hinge centres as a baseline.
export function traceFrame({ d, w }, variant) {
  const rectangle = variant === 'amber';
  const lens = rectangle ?
    [[133, 95], [141, 88], [159, 87], [186, 92], [215, 103], [229, 113], [234, 127], [233, 152], [229, 177], [222, 187], [206, 188], [183, 182], [158, 170], [146, 154], [136, 128]] :
    [[128, 107], [132, 98], [144, 95], [164, 96], [193, 102], [215, 110], [227, 120], [232, 136], [232, 169], [229, 191], [222, 198], [203, 198], [181, 193], [158, 182], [145, 167], [135, 145], [129, 124]];
  const rim = rectangle ?
    [[119, 95], [125, 80], [143, 74], [169, 76], [212, 88], [247, 102], [253, 111], [252, 133], [246, 145], [240, 176], [230, 191], [215, 196], [187, 191], [158, 178], [144, 166], [132, 145], [123, 121]] :
    [[115, 100], [119, 85], [138, 80], [163, 81], [203, 89], [250, 101], [255, 106], [254, 134], [249, 144], [245, 181], [239, 196], [227, 205], [206, 207], [179, 201], [155, 190], [139, 174], [125, 144]];
  const pixel = (x, y) => 4 * (Math.round(y * w / 480) * w + Math.round(x * w / 480));
  function refine(points) {
    return points.map(([x, y], i) => {
      const [u, v] = points[(i + 1) % points.length], [a, b] = points[(i + points.length - 1) % points.length];
      const len = Math.hypot(u - a, v - b), dx = (v - b) / len, dy = (a - u) / len;
      let best = 0, shift = 0;
      for (let j = -3; j <= 3; j += .5) {
        const p = pixel(x + dx * (j + 1), y + dy * (j + 1)), q = pixel(x + dx * (j - 1), y + dy * (j - 1));
        const diff = Math.hypot(...[0, 1, 2, 3].map(c => d[p + c] - d[q + c])) / (1 + .12 * j * j);
        if (diff > best) { best = diff; shift = j; }
      }
      const X = x + dx * shift, Y = y + dy * shift;
      return [X - .083 * (Y - 140), (X - 180) * .276 - Y];
    });
  }
  const inner = refine(lens), outer = refine(rim);
  const range = [0, 1].map(c => [Math.min(...inner.map(p => p[c])), Math.max(...inner.map(p => p[c]))]);
  const normalize = points => points.map(p => p.map((x, i) => +((x - range[i][0]) / (range[i][1] - range[i][0]) - .5).toFixed(4)));
  return { lens: normalize(inner), rim: normalize(outer) };
}
