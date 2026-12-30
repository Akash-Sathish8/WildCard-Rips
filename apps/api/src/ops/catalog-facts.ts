import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { sql } from 'drizzle-orm';
import { rawAll, rawRun } from '@rip/db';
import type { Actor, CoreContext } from '@rip/core';
import { lookupCatalogs } from '../catalog';
import type { OpsIO } from './commands';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function parseIds(text: string) {
  const ids = text.trim() ? text.trim().split(/\r?\n/) : [];
  if (!ids.every((id) => uuid.test(id))) throw new Error('Expected one item id per line');
  return ids;
}

/** Run on the operator's machine, including when the database is remote. */
export async function saveFactIds(text: string, out: OpsIO['out']) {
  const ids = parseIds(text);
  const path = join(tmpdir(), `catalog-facts-${randomUUID()}.txt`);
  await writeFile(path, ids.join('\n') + (ids.length ? '\n' : ''), { flag: 'wx', mode: 0o600 });
  out(`Item ids saved to ${path}`);
  return path;
}

async function missingFacts(ctx: CoreContext) {
  const products = new Map<string, unknown>();
  for (const { categoryId, pools } of await lookupCatalogs(ctx.registry)) {
    for (const product of Object.values(pools).flat()) {
      const { retailer, retailerSku, confirmed } = product.unitAttributes(0) as Record<string, unknown>;
      if (confirmed) products.set(product.key, { key: product.key, category: categoryId, retailer, sku: retailerSku, confirmed });
    }
  }
  return sql`
    SELECT i.id, i.attributes, coalesce(i.attributes->'confirmed', '{}'::jsonb) || jsonb_object_agg(f.key, f.value) AS replacement
    FROM jsonb_to_recordset(${JSON.stringify([...products.values()])}::jsonb)
      AS p(key text, category text, retailer text, sku text, confirmed jsonb)
    JOIN items i ON i.product_key = p.key AND i.category_id = p.category
      AND i.attributes->>'retailer' = p.retailer AND i.attributes->>'retailerSku' = p.sku
    CROSS JOIN LATERAL jsonb_each(p.confirmed) f
    WHERE f.key IN ('spec', 'shade', 'size') AND i.attributes->>f.key IS NULL
      AND i.attributes->'confirmed'->>f.key IS NULL
    GROUP BY i.id`;
}

export async function catalogFacts(ctx: CoreContext, args: string[], io: OpsIO, adminActor: () => Promise<Actor>, readTextFile: (path: string) => Promise<string>) {
  const dry = args[0] === '--dry-run';
  const undo = args[0] === '--undo';
  const preview = dry && (args.length === 1 || (args.length === 2 && args[1] === '--ids'));
  const fromFile = (undo || args[0] === '--apply') && args.length === 2 && args[1] && !args[1].startsWith('-');
  if (args.length && !preview && !fromFile) {
    throw new Error('Usage: catalog:facts [--dry-run | --undo <saved ids>]');
  }
  const actor = dry ? null : await adminActor();
  const batch = args[1] && basename(args[1]);
  const facts = undo ? sql`
    SELECT i.id, i.attributes, a.before AS replacement
    FROM items i JOIN audit_log a ON a.entity_id = i.id::text
    WHERE a.action = 'ops.catalog_facts' AND a.entity_type = 'item' AND a.reason = ${batch}
      AND i.attributes->'confirmed' = a.after` : await missingFacts(ctx);

  let file = args[1];
  if (dry || !file) {
    const rows = await rawAll<{ id: string }>(ctx.db, sql`SELECT id FROM (${facts}) f ORDER BY id`);
    const text = rows.map((r) => r.id).join('\n');
    if (dry) return io.out(file === '--ids' ? text : `${rows.length} items need confirmed details.`);
    file = await saveFactIds(text, io.out);
  }
  const name = basename(file);
  if (!/^catalog-facts-[0-9a-f-]{36}\.txt$/.test(name)) throw new Error('Use the original catalog-facts filename');
  const ids = parseIds(await readTextFile(file));
  if (actor?.type !== 'admin') throw new Error('Admin required');
  const action = undo ? 'ops.catalog_facts_undone' : 'ops.catalog_facts';
  // Apply only saved ids still matching the snapshot. The update and its audit rows commit together.
  const result = await rawRun(ctx.db, sql`
    WITH changed AS (
      UPDATE items i SET attributes = CASE WHEN f.replacement IS NULL THEN i.attributes - 'confirmed'
        ELSE jsonb_set(i.attributes, '{confirmed}', f.replacement) END
      FROM (${facts}) f
      WHERE i.id = f.id AND i.attributes = f.attributes
        AND i.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
        AND NOT EXISTS (SELECT 1 FROM audit_log WHERE entity_type = 'item' AND entity_id = i.id::text
          AND action = ${action} AND reason = ${name})
      RETURNING i.id, f.attributes->'confirmed' AS previous, i.attributes->'confirmed' AS current_facts
    )
    INSERT INTO audit_log (actor_type, actor_user_id, action, entity_type, entity_id, before, after, reason)
    SELECT 'admin', ${actor.userId}, ${action}, 'item', id::text, previous, current_facts, ${name} FROM changed`);
  io.out(`${undo ? 'Restored' : 'Updated'} ${result.changes} items.`);
}
