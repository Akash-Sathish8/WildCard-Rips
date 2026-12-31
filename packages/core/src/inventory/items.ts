import { randomUUID } from 'node:crypto';
import type { ProductFields } from '../fairness/fairness';
import { eq, sql } from 'drizzle-orm';
import { schema, type DbOrTx, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import type { AuthResult, Item } from '../categories/plugin';
import { joinTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { postInventoryIntake } from '../ledger/operations';
import type { Cents } from '../money';
import { quoteItem, saveQuote, type ItemQuote } from '../pricing/pricing';

export type ItemRow = typeof schema.items.$inferSelect;

/** Map a DB row to the plugin-facing Item, re-validating attributes against the category schema. */
export function toPluginItem(ctx: CoreContext, row: ItemRow): Item {
  const plugin = ctx.registry.get(row.categoryId);
  const parsed = plugin.itemSchema.safeParse(row.attributes);
  if (!parsed.success) throw new Error(`item ${row.id} has attributes invalid for ${row.categoryId}`);
  return { id: row.id, categoryId: row.categoryId, title: row.title, attributes: parsed.data, costBasisCents: row.costBasisCents };
}

export async function getItem(db: DbOrTx, itemId: string): Promise<ItemRow> {
  const [row] = await db.select().from(schema.items).where(eq(schema.items.id, itemId));
  if (!row) throw new DomainError('NOT_FOUND', 'Item not found', { itemId });
  return row;
}

export interface IntakeInput {
  categoryId: string;
  title: string;
  attributes: unknown;
  costBasisCents: Cents;
  storageLocation?: string;
  photos?: string[];
  /** Credit line shown with photos[0]. */
  photoCredit?: string | null;
  /** Catalog product key (items.product_key), which the daily price feed matches on. */
  productKey?: string | null;
}

export interface IntakeResult {
  item: ItemRow;
  authenticated: boolean;
  reasons: string[];
}

/** A unit checked and priced, ready to be booked. Nothing is saved yet. */
export interface PreparedIntake {
  id: string;
  input: IntakeInput;
  attributes: Record<string, unknown>;
  auth: AuthResult;
  /** Its value, or null when it failed authentication. */
  quote: ItemQuote | null;
}

/**
 * Receive an item into inventory: validate category fields, authenticate and price it
 * (outside any DB transaction, since both may call an external service), then record it with its
 * price, and its cost basis on the ledger.
 */
export async function intakeItem(ctx: CoreContext, actor: Actor, input: IntakeInput): Promise<IntakeResult> {
  return bookIntake(ctx, actor, await prepareIntake(ctx, input));
}

/** The part of intakeItem before anything is saved. */
export async function prepareIntake(ctx: CoreContext, input: IntakeInput): Promise<PreparedIntake> {
  const plugin = ctx.registry.get(input.categoryId);
  const parsed = plugin.itemSchema.safeParse(input.attributes);
  if (!parsed.success) {
    throw new DomainError('VALIDATION', 'Item attributes are invalid for this category', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (!input.title.trim()) throw new DomainError('VALIDATION', 'Title is required');
  if (input.costBasisCents < 0n) throw new DomainError('VALIDATION', 'Cost basis cannot be negative');

  const auth = await plugin.authenticate({ categoryId: input.categoryId, title: input.title, attributes: parsed.data });
  const id = randomUUID();
  const attributes = parsed.data as Record<string, unknown>;
  const quote = auth.ok ? await quoteItem(ctx, { id, categoryId: input.categoryId, title: input.title.trim(), attributes, costBasisCents: input.costBasisCents }, input.productKey?.trim() || null) : null;
  return { id, input, attributes, auth, quote };
}

/** The part of intakeItem that saves: in the caller's transaction when there is one. */
export async function bookIntake(ctx: CoreContext, actor: Actor, { id, input, attributes, auth, quote }: PreparedIntake): Promise<IntakeResult> {
  const item = await joinTransaction(ctx.db, async (tx) => {
    const [row] = await tx
      .insert(schema.items)
      .values({
        id,
        categoryId: input.categoryId,
        title: input.title.trim(),
        attributes,
        status: auth.ok ? 'available' : 'auth_failed',
        costBasisCents: input.costBasisCents,
        authResult: { ...auth, checkedAt: auth.checkedAt.toISOString() },
        authenticatedAt: auth.ok ? auth.checkedAt : null,
        storageLocation: input.storageLocation ?? null,
        photos: input.photos ?? [],
        photoCredit: input.photoCredit ?? null,
        productKey: input.productKey?.trim() || null,
      })
      .returning();
    await postInventoryIntake(tx, { itemId: row!.id, cost: input.costBasisCents });
    await writeAudit(tx, {
      actor,
      action: 'inventory.intake',
      entityType: 'item',
      entityId: row!.id,
      after: { categoryId: row!.categoryId, title: row!.title, status: row!.status, costBasisCents: row!.costBasisCents, auth: { ok: auth.ok, method: auth.method, reasons: auth.reasons } },
    });
    if (quote) await saveQuote(tx, id, quote, ctx.now());
    return getItem(tx, id);
  });
  return { item, authenticated: auth.ok, reasons: auth.reasons };
}

/**
 * A new unit of the same product as `templateId`: same category, title, product key, attributes,
 * cost basis, prices, authentication, storage and photos, with a new id and timestamps. Packs draw
 * with replacement (the business drop ships), so a pull hands the buyer a copy and the pool's unit
 * stays put. Copies only a template that is still `available` (returns null otherwise), unless
 * `anyStatus` is set (restocking a unit someone already owns). Posts nothing to the ledger: the
 * caller books the copy's intake (postInventoryIntake) in the same transaction.
 */
export async function copyItem(
  tx: Tx,
  templateId: string,
  to: { status: 'available' } | { status: 'owned'; ownerUserId: string },
  now: Date,
  opts: { anyStatus?: boolean } = {},
): Promise<{ id: string; costBasisCents: Cents; product: ProductFields; source: ProductFields } | null> {
  const owner = to.status === 'owned' ? to.ownerUserId : null;
  const statusOk = opts.anyStatus ? sql`TRUE` : sql`status = 'available'`;
  // One statement, so one snapshot: `source` is the template exactly as it was copied, even when
  // an edit to it commits a moment later. A separate read afterwards could see the edited row.
  const rows = await tx.execute<{
    id: string; cost_basis_cents: string; category_id: string; product_key: string | null; title: string; attributes: unknown;
    source_category_id: string; source_product_key: string | null; source_title: string; source_attributes: unknown;
  }>(sql`
    WITH src AS MATERIALIZED (
      SELECT * FROM items WHERE id = ${templateId} AND ${statusOk}
    ), ins AS (
      INSERT INTO items (
        category_id, title, product_key, attributes, status, owner_user_id, cost_basis_cents,
        oracle_fmv_cents, oracle_fmv_source, oracle_fmv_at, fmv_override_cents, fmv_override_reason, fmv_override_at,
        auth_result, authenticated_at, vault_provider, storage_location, photos, photo_credit, created_at, updated_at)
      SELECT
        category_id, title, product_key, attributes, ${to.status}::item_status, ${owner}::uuid, cost_basis_cents,
        oracle_fmv_cents, oracle_fmv_source, oracle_fmv_at, fmv_override_cents, fmv_override_reason, fmv_override_at,
        auth_result, authenticated_at, vault_provider, storage_location, photos, photo_credit, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz
      FROM src
      RETURNING id, cost_basis_cents, category_id, product_key, title, attributes
    )
    SELECT ins.id, ins.cost_basis_cents::text, ins.category_id, ins.product_key, ins.title, ins.attributes,
      src.category_id AS source_category_id, src.product_key AS source_product_key, src.title AS source_title, src.attributes AS source_attributes
    FROM ins CROSS JOIN src`);
  const row = rows[0];
  if (!row) return null;
  const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);
  return {
    id: row.id,
    costBasisCents: BigInt(row.cost_basis_cents),
    // The new row as the database wrote it, so a caller can check the copy against its template.
    product: { categoryId: row.category_id, productKey: row.product_key, title: row.title, attributes: json(row.attributes) },
    source: { categoryId: row.source_category_id, productKey: row.source_product_key, title: row.source_title, attributes: json(row.source_attributes) },
  };
}
