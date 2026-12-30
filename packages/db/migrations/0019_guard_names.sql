-- The guards of 0001 and 0014, unchanged but for USING: each now names its check and its table, so
-- code and logs can tell them apart without reading the message.
CREATE OR REPLACE FUNCTION ledger_assert_balanced() RETURNS trigger AS $$
DECLARE
  txn_id uuid;
  total numeric;
  n int;
BEGIN
  -- Separate branches: PL/pgSQL resolves NEW.<field> per row type, so a CASE
  -- that mentions transaction_id fails for ledger_transactions rows.
  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    txn_id := NEW.id;
  ELSE
    txn_id := NEW.transaction_id;
  END IF;
  SELECT COALESCE(SUM(amount), 0), COUNT(*) INTO total, n
    FROM ledger_entries WHERE transaction_id = txn_id;
  IF n < 2 THEN
    RAISE EXCEPTION 'ledger transaction % has % entries; at least 2 required', txn_id, n
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_two_entries', TABLE = TG_TABLE_NAME;
  END IF;
  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced (sum = %)', txn_id, total
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ledger_balanced', TABLE = TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION ledger_guard_balance() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.balance <> 0 THEN
    RAISE EXCEPTION 'ledger accounts must be created with a zero balance'
      USING CONSTRAINT = 'ledger_balance_starts_at_zero', TABLE = TG_TABLE_NAME;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.balance IS DISTINCT FROM OLD.balance AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'ledger_accounts.balance is derived from ledger_entries and cannot be set directly'
      USING CONSTRAINT = 'ledger_balance_is_derived', TABLE = TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% rejected)', TG_TABLE_NAME, TG_OP
    USING CONSTRAINT = 'append_only', TABLE = TG_TABLE_NAME;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION pulls_guard_proof_provenance() RETURNS trigger AS $$
BEGIN
  IF NEW.proof_provenance IS DISTINCT FROM OLD.proof_provenance THEN
    RAISE EXCEPTION 'pulls.proof_provenance is written once with the pull and cannot be changed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'proof_provenance_written_once', TABLE = TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
