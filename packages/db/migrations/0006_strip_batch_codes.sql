-- Bottles carried made-up batch codes (generated when the catalog loaded) and a production year
-- read from them, shown as facts. FragranceNet sends whatever batch it has, so we can't say either.
-- Remove both, the "2010 batch" ending on titles, and the batch-code lookup recorded at intake.
UPDATE "items"
SET "attributes" = "attributes" - 'batchCode' - 'productionYear'
WHERE "category_id" = 'fragrances' AND ("attributes" ? 'batchCode' OR "attributes" ? 'productionYear');--> statement-breakpoint
UPDATE "items"
SET "title" = regexp_replace("title", ', \d{4} batch$', '')
WHERE "category_id" = 'fragrances' AND "title" ~ ', \d{4} batch$';--> statement-breakpoint
UPDATE "items"
SET "auth_result" = jsonb_build_object(
  'ok', "auth_result"->'ok',
  'method', 'supplier',
  'reasons', "auth_result"->'reasons',
  'details', '{}'::jsonb,
  'checkedAt', "auth_result"->'checkedAt'
)
WHERE "category_id" = 'fragrances' AND "auth_result"->>'method' = 'batch_code_lookup';
