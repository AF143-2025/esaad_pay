-- ESAAD PAY — database-level financial integrity guarantees.
-- These rules hold even if application code has a bug or someone connects with a SQL client
-- using the application role. (A database superuser can still bypass triggers; restrict that role.)

-- 1. Append-only tables: ledger transactions, ledger entries and the audit log can never be
--    updated, deleted or truncated. Corrections are made with new, reversing postings.
CREATE OR REPLACE FUNCTION esaad_prevent_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only: % is not permitted', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_append_only
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION esaad_prevent_mutation();
CREATE TRIGGER ledger_entries_no_truncate
  BEFORE TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION esaad_prevent_mutation();

CREATE TRIGGER ledger_transactions_append_only
  BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION esaad_prevent_mutation();
CREATE TRIGGER ledger_transactions_no_truncate
  BEFORE TRUNCATE ON "ledger_transactions"
  FOR EACH STATEMENT EXECUTE FUNCTION esaad_prevent_mutation();

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION esaad_prevent_mutation();
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION esaad_prevent_mutation();

-- 2. Amount sanity: ledger amounts are strictly positive integers (direction carries the sign).
ALTER TABLE "ledger_entries"
  ADD CONSTRAINT ledger_entries_amount_positive CHECK ("amountMinor" > 0);
ALTER TABLE "payment_transactions"
  ADD CONSTRAINT payment_transactions_amounts_valid CHECK ("amountMinor" > 0 AND "feeMinor" >= 0);
ALTER TABLE "transfers"
  ADD CONSTRAINT transfers_amounts_valid CHECK ("amountMinor" > 0 AND "feeMinor" >= 0 AND "senderUserId" <> "recipientUserId");
ALTER TABLE "deposits"
  ADD CONSTRAINT deposits_amount_positive CHECK ("amountMinor" > 0);
ALTER TABLE "withdrawals"
  ADD CONSTRAINT withdrawals_amounts_valid CHECK ("amountMinor" > 0 AND "feeMinor" >= 0);
ALTER TABLE "card_requests"
  ADD CONSTRAINT card_requests_fee_valid CHECK ("feeMinor" >= 0);

-- 3. Customer wallets and clearing accounts can never go negative.
ALTER TABLE "ledger_accounts"
  ADD CONSTRAINT ledger_accounts_non_negative CHECK ("allowNegative" OR "balanceMinor" >= 0);

-- 4. Every entry must use its account's currency.
CREATE OR REPLACE FUNCTION esaad_check_entry_currency() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "ledger_accounts" a
    WHERE a."id" = NEW."ledgerAccountId" AND a."currency" = NEW."currency"
  ) THEN
    RAISE EXCEPTION 'Ledger entry currency does not match ledger account currency'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_currency_match
  BEFORE INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION esaad_check_entry_currency();

-- 5. Double-entry: at commit time, every ledger transaction must balance per currency
--    (sum of debits = sum of credits) and contain at least two entries.
CREATE OR REPLACE FUNCTION esaad_check_ledger_balanced() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ledger_entries"
    WHERE "ledgerTransactionId" = NEW."ledgerTransactionId"
    GROUP BY "currency"
    HAVING SUM(CASE WHEN "direction" = 'DEBIT' THEN "amountMinor" ELSE -"amountMinor" END) <> 0
  ) THEN
    RAISE EXCEPTION 'Ledger transaction % is not balanced', NEW."ledgerTransactionId"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_entries_balanced
  AFTER INSERT ON "ledger_entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION esaad_check_ledger_balanced();

CREATE OR REPLACE FUNCTION esaad_check_ledger_min_entries() RETURNS trigger AS $$
BEGIN
  IF (SELECT COUNT(*) FROM "ledger_entries" WHERE "ledgerTransactionId" = NEW."id") < 2 THEN
    RAISE EXCEPTION 'Ledger transaction % must contain at least two entries', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_transactions_min_entries
  AFTER INSERT ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION esaad_check_ledger_min_entries();

-- 6. No arbitrary balance editing: a ledger account balance may only change inside a ledger
--    posting (the posting service sets the transaction-local flag esaad.ledger_posting = 'on').
--    Currency and normal balance side are immutable once created.
CREATE OR REPLACE FUNCTION esaad_guard_ledger_account() RETURNS trigger AS $$
BEGIN
  IF NEW."balanceMinor" IS DISTINCT FROM OLD."balanceMinor"
     AND COALESCE(current_setting('esaad.ledger_posting', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Ledger balances can only change through ledger postings'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."currency" IS DISTINCT FROM OLD."currency"
     OR NEW."normalBalance" IS DISTINCT FROM OLD."normalBalance"
     OR NEW."purpose" IS DISTINCT FROM OLD."purpose" THEN
    RAISE EXCEPTION 'Ledger account currency, purpose and normal balance are immutable'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_accounts_guard
  BEFORE UPDATE ON "ledger_accounts"
  FOR EACH ROW EXECUTE FUNCTION esaad_guard_ledger_account();

CREATE TRIGGER ledger_accounts_no_delete
  BEFORE DELETE ON "ledger_accounts"
  FOR EACH ROW EXECUTE FUNCTION esaad_prevent_mutation();
