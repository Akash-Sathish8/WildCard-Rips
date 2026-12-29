import { products } from './catalog.mjs';
import { sheet, photo } from './io.mjs';
for (let k = 0; k < products.length; k += 100) {
  const group = products.slice(k, k + 100), s = sheet(1400, 140 * Math.ceil(group.length / 10));
  group.forEach((p, i) => {
    s.add(photo(p.photo), i % 10 * 140, Math.floor(i / 10) * 140, 130); if (!(i % 10))
      console.log(group.slice(i, i + 10).map(p => p.guess.id).join(' '));
  });
  s.save('products' + k);
}
