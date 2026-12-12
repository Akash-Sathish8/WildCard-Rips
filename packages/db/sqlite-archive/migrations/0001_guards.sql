-- Database-level guarantees for money and audit data, applied to D1 and to every local copy.
-- The application enforces these too; the database is the last line of defence.
-- (Ported from the Postgres pg-archive/migrations/0001_ledger_guards.sql.)
--
-- What lives here runs identically wherever rows land. The triggers that *derive* data (the
-- balance applied from each entry) are local-only, in src/ddl.ts: D1 receives the derived rows.

-- 1. Ledger transactions that changed in the current write: checked at commit (see src/ddl.ts
--    LEDGER_UNBALANCED) to balance to zero with at least two entries, then cleared.
CREATE TABLE `_pending_ledger_tx` (`tx_id` text PRIMARY KEY NOT NULL);
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_pending AFTER INSERT ON ledger_transactions
BEGIN
  INSERT INTO _pending_ledger_tx (tx_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_pending AFTER INSERT ON ledger_entries
BEGIN
  INSERT INTO _pending_ledger_tx (tx_id) VALUES (NEW.transaction_id) ON CONFLICT DO NOTHING;
END;
--> statement-breakpoint

-- 2. A failed guard: inserting ok = 0 violates the CHECK, which aborts the whole write (locally:
--    the transaction; in D1: the batch). `why` says which guard.
CREATE TABLE IF NOT EXISTS `_guard` (`ok` integer NOT NULL CHECK (`ok` = 1), `why` text);
--> statement-breakpoint

-- 3. Append-only tables.
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger_entries is append-only (UPDATE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_no_delete BEFORE DELETE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger_entries is append-only (DELETE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_no_update BEFORE UPDATE ON ledger_transactions
BEGIN SELECT RAISE(ABORT, 'ledger_transactions is append-only (UPDATE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER ledger_transactions_no_delete BEFORE DELETE ON ledger_transactions
BEGIN SELECT RAISE(ABORT, 'ledger_transactions is append-only (DELETE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER ledger_accounts_no_delete BEFORE DELETE ON ledger_accounts
BEGIN SELECT RAISE(ABORT, 'ledger_accounts is append-only (DELETE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only (UPDATE rejected)'); END;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only (DELETE rejected)'); END;
--> statement-breakpoint

-- 4. Accounts start at zero.
CREATE TRIGGER ledger_accounts_zero_on_insert BEFORE INSERT ON ledger_accounts WHEN NEW.balance <> 0
BEGIN SELECT RAISE(ABORT, 'ledger accounts must be created with a zero balance'); END;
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
INSERT INTO blocked_regions (code, reason) VALUES ('US-WA', 'Default block pending legal review');
