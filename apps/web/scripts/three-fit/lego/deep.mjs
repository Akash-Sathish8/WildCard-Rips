// Marks LEGO sets that were packed and scored with the deep depth picture (mesh.ts of all-lego): writes `deep: 1` into the header of <id>.mesh.bin.
// node deep.mjs <folder with the .mesh.bin files> [id ...]   Without ids: the list below. Safe to run twice; run again after such a set is packed anew.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
// Mirrored sets were scored without it; this one was looked at from all sides and scored again with it (29 Dec).
const MIRRORED = ['lego-lego-time-machine-from-back-to-the-future'];
const DEEP = [
  ...MIRRORED,
  'lego-lego-alien-with-pizza-planet-rocket-ride',
  'lego-lego-boba-fett',
  'lego-lego-darth-maul-mech',
  'lego-lego-dragon-ball-shenron-goku',
  'lego-lego-e-t-the-extra-terrestrial',
  'lego-lego-gremlins-gizmo-and-stripe-figures',
  'lego-lego-grogu-with-hover-pram',
  'lego-lego-joy-sadness-anxiety',
  'lego-lego-munchlax',
  'lego-lego-pikachu-and-poke-ball',
  'lego-lego-smart-play-charizard-vs-jolteon-ultimate-battle',
  'lego-lego-smart-play-cubone-and-gengar-s-spooky-showdown',
  'lego-lego-spider-man-hero-figure',
  'lego-lego-teenage-mutant-ninja-turtles-figures',
  'lego-lego-the-fantastic-four-h-e-r-b-i-e',
  'lego-lego-tony-tony-chopper',
  'lego-lego-toy-story',
  'lego-lego-up-scaled-darth-vader-minifigure',
  'lego-lego-up-scaled-mrs-claus-minifigure',
  'lego-lego-venusaur-charizard-and-blastoise',
];
const [dir, ...ids] = process.argv.slice(2);
if (!dir) throw Error('Which folder?');
for (const id of ids.length ? ids : DEEP) {
  const file = `${dir.replace(/\/$/, '')}/${id}.mesh.bin`;
  if (!ids.length && !existsSync(file)) { console.log(id, 'NOT HERE'); continue; }
  const b = gunzipSync(readFileSync(file)), end = 4 + b.readUInt32LE(0), head = JSON.parse(b.subarray(4, end));
  if (head.deep) { console.log(id, 'already marked'); continue; }
  if (head.mirror !== undefined && !MIRRORED.includes(id)) throw Error(id + ' is a mirrored set: not scored deep');
  const text = Buffer.from(JSON.stringify({ ...head, deep: 1 })), long = Buffer.alloc(4);
  long.writeUInt32LE(text.length);
  const out = gzipSync(Buffer.concat([long, text, b.subarray(end)]), { level: 9 });
  writeFileSync(file, out);
  console.log(id, 'marked,', out.length, 'bytes');
}
