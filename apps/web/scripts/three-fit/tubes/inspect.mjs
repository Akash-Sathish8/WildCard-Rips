import { listItems } from '../lib/items.mjs';
import { browser, out } from './io.mjs';
import { existsSync, readFileSync } from 'node:fs';

if (!existsSync(process.env.THREE_CATALOG)) throw Error('Local catalog required');
const items = await listItems(['makeup']);
const b = await browser(), p = await b.newPage({ viewport: { width: 1750, height: 690 } });
await p.setContent('<style>body{margin:0;background:#e3e6eb;display:flex;justify-content:space-around;text-align:center;font:14px sans-serif}img{max-height:640px;max-width:100%}</style>' + process.argv.slice(2).map(j => '<section><img src="data:image/webp;base64,' + readFileSync(items[j].photo).toString('base64') + '"><br>' + j + '</section>').join(''));
await p.screenshot({ path: out + 'detail.png' });
await b.close();
