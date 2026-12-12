-- Every pull, sell-back and deposit posts to the house accounts (inventory, revenue, cost of pulls,
-- capital, clearing). Keeping their stored balance meant every money transaction in the platform
-- updated the same few rows and waited in line for them until commit: one at a time, platform-wide.
-- From here only players' accounts (user_id set) keep a stored balance (they're read and locked per
-- player); a house account's balance is the sum of its entries (ledger_balances below).
CREATE OR REPLACE FUNCTION ledger_apply_entry() RETURNS trigger AS $$
BEGIN
  UPDATE ledger_accounts SET balance = balance + NEW.amount WHERE id = NEW.account_id AND user_id IS NOT NULL;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
ALTER TABLE ledger_accounts DISABLE TRIGGER ledger_accounts_guard_balance;
--> statement-breakpoint
UPDATE ledger_accounts SET balance = 0 WHERE user_id IS NULL AND balance <> 0;
--> statement-breakpoint
ALTER TABLE ledger_accounts ENABLE TRIGGER ledger_accounts_guard_balance;
--> statement-breakpoint
CREATE VIEW ledger_balances AS
  SELECT a.id, a.code, a.kind, a.type, a.user_id,
    CASE WHEN a.user_id IS NOT NULL THEN a.balance ELSE COALESCE((SELECT SUM(e.amount) FROM ledger_entries e WHERE e.account_id = a.id), 0)::bigint END AS balance
  FROM ledger_accounts a;
