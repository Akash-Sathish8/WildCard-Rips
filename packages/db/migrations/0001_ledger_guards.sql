-- Database-level guarantees for money and audit data. The application also
-- enforces these, but the database is the last line of defence.

-- 1. Every ledger transaction balances to zero and has at least two entries.
--    Checked at COMMIT (deferred) so entries can be inserted one at a time.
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
      USING ERRCODE = 'check_violation';
  END IF;
  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger transaction % is unbalanced (sum = %)', txn_id, total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_entries_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_assert_balanced();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_transactions_have_entries
  AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_assert_balanced();
--> statement-breakpoint

-- 2. Cached balances are maintained by the database from entries.
CREATE OR REPLACE FUNCTION ledger_apply_entry() RETURNS trigger AS $$
BEGIN
  UPDATE ledger_accounts SET balance = balance + NEW.amount WHERE id = NEW.account_id;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_apply
  AFTER INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_apply_entry();
--> statement-breakpoint

-- 3. Nobody updates a balance directly. Only the trigger above (nested, depth >= 2) may.
CREATE OR REPLACE FUNCTION ledger_guard_balance() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.balance <> 0 THEN
    RAISE EXCEPTION 'ledger accounts must be created with a zero balance';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.balance IS DISTINCT FROM OLD.balance AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'ledger_accounts.balance is derived from ledger_entries and cannot be set directly';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_accounts_guard_balance
  BEFORE INSERT OR UPDATE ON ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION ledger_guard_balance();
--> statement-breakpoint

-- 4. Append-only tables.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% rejected)', TG_TABLE_NAME, TG_OP;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_immutable BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER ledger_accounts_no_delete BEFORE DELETE ON ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint

-- 5. Singleton system accounts.
INSERT INTO ledger_accounts (code, kind, type) VALUES
  ('system:processor_clearing',  'processor_clearing',  'asset'),
  ('system:inventory',           'inventory',           'asset'),
  ('system:pending_withdrawals', 'pending_withdrawals', 'liability'),
  ('system:platform_capital',    'platform_capital',    'equity'),
  ('system:platform_revenue',    'platform_revenue',    'revenue'),
  ('system:cost_of_pulls',       'cost_of_pulls',       'expense');
--> statement-breakpoint

-- 6. Default compliance configuration (editable in admin; no deploy needed).
INSERT INTO blocked_regions (code, reason) VALUES
  ('US-WA', 'Default block pending legal review');
