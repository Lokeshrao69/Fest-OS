-- Double-entry ledger. All money is integer paise. Sign convention: positive = value held by the account.
CREATE TABLE vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  slug text NOT NULL, name text NOT NULL, description text NOT NULL DEFAULT '', cuisine text NOT NULL DEFAULT '',
  stall_code text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','suspended')),
  map_node text,
  queue_people int CHECK (queue_people IS NULL OR queue_people BETWEEN 0 AND 500), queue_updated_at timestamptz,
  UNIQUE (festival_id, slug), UNIQUE (id, festival_id)
);
CREATE TABLE vendor_members (
  vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY (vendor_id, user_id)
);
CREATE INDEX vendor_members_user_idx ON vendor_members (user_id);
CREATE TABLE vendor_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  name text NOT NULL, category text NOT NULL DEFAULT 'Menu',
  price_paise bigint NOT NULL CHECK (price_paise > 0 AND price_paise <= 1000000),
  is_veg boolean NOT NULL DEFAULT true, available boolean NOT NULL DEFAULT true, archived boolean NOT NULL DEFAULT false,
  UNIQUE (vendor_id, name)
);

CREATE TABLE ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('attendee_wallet','vendor_proceeds','mock_funding')),
  user_id uuid REFERENCES users, vendor_id uuid REFERENCES vendors,
  balance_paise bigint NOT NULL DEFAULT 0,  -- cache of SUM(entries); only the ledger trigger may change it
  UNIQUE (id, festival_id),
  CHECK ((kind = 'attendee_wallet') = (user_id IS NOT NULL)),
  CHECK ((kind = 'vendor_proceeds') = (vendor_id IS NOT NULL)),
  -- Negative wallets are unrepresentable, whatever the application does.
  CONSTRAINT no_negative_balance CHECK (kind = 'mock_funding' OR balance_paise >= 0)
);
CREATE UNIQUE INDEX one_wallet_per_user ON ledger_accounts (festival_id, user_id) WHERE kind = 'attendee_wallet';
CREATE UNIQUE INDEX one_proceeds_per_vendor ON ledger_accounts (vendor_id) WHERE kind = 'vendor_proceeds';
CREATE UNIQUE INDEX one_funding_per_festival ON ledger_accounts (festival_id) WHERE kind = 'mock_funding';

CREATE TABLE ledger_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('topup','payment','refund')),
  description text NOT NULL, created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (id, festival_id)
);
CREATE INDEX ledger_tx_time_idx ON ledger_transactions (festival_id, created_at DESC);
CREATE TABLE ledger_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid NOT NULL,
  transaction_id uuid NOT NULL, account_id uuid NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise <> 0),
  balance_after bigint NOT NULL,
  -- Both sides must belong to the same festival.
  FOREIGN KEY (transaction_id, festival_id) REFERENCES ledger_transactions (id, festival_id) ON DELETE CASCADE,
  FOREIGN KEY (account_id, festival_id) REFERENCES ledger_accounts (id, festival_id) ON DELETE CASCADE,
  UNIQUE (transaction_id, account_id)
);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (account_id, id DESC);

-- Posting an entry is the only way to move a balance.
CREATE FUNCTION apply_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ledger_accounts SET balance_paise = balance_paise + NEW.amount_paise
   WHERE id = NEW.account_id RETURNING balance_paise INTO NEW.balance_after;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_entry_apply BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION apply_ledger_entry();

CREATE FUNCTION forbid_direct_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN RAISE EXCEPTION 'balances change only through ledger entries' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_balance_guard BEFORE UPDATE OF balance_paise ON ledger_accounts FOR EACH ROW EXECUTE FUNCTION forbid_direct_balance();

-- Checked at COMMIT: debits must equal credits and at least two entries must exist.
CREATE FUNCTION assert_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric; n int;
BEGIN
  SELECT coalesce(sum(amount_paise),0), count(*) INTO total, n FROM ledger_entries WHERE transaction_id = NEW.id;
  IF total <> 0 OR n < 2 THEN RAISE EXCEPTION 'unbalanced ledger transaction %', NEW.id USING ERRCODE = 'P0001'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_tx_balanced AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_balanced();

-- Append-only history. Whole demo/simulation festivals may be purged, but only while the purging transaction
-- has set festos.purge_festival to that exact festival; production festivals can never be purged this way.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
  IF TG_OP = 'DELETE' AND OLD.festival_id::text = current_setting('festos.purge_festival', true) THEN
    SELECT kind INTO k FROM festivals WHERE id = OLD.festival_id;
    IF k IS DISTINCT FROM 'production' THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_tx_immutable BEFORE DELETE OR UPDATE OF festival_id, kind, description, created_at ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_immutable BEFORE DELETE OR UPDATE OF festival_id, action, entity, entity_id, meta, created_at ON audit_logs FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE mock_topups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users,
  amount_paise bigint NOT NULL CHECK (amount_paise BETWEEN 1000 AND 1000000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','cancelled')),
  idempotency_key text NOT NULL, ledger_transaction_id uuid UNIQUE REFERENCES ledger_transactions ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
  UNIQUE (user_id, idempotency_key),
  CHECK ((status = 'succeeded') = (ledger_transaction_id IS NOT NULL))
);
CREATE INDEX topups_festival_idx ON mock_topups (festival_id, status);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  vendor_id uuid NOT NULL, created_by uuid REFERENCES users ON DELETE SET NULL,
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz,
  UNIQUE (id, festival_id), FOREIGN KEY (vendor_id, festival_id) REFERENCES vendors (id, festival_id) ON DELETE CASCADE
);
CREATE INDEX orders_vendor_idx ON orders (vendor_id, created_at DESC);
CREATE TABLE order_items (
  order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
  item_id uuid REFERENCES vendor_items ON DELETE SET NULL,
  name text NOT NULL, unit_price_paise bigint NOT NULL CHECK (unit_price_paise > 0), quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 50)
);
CREATE INDEX order_items_idx ON order_items (order_id);

CREATE TABLE payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  order_id uuid NOT NULL UNIQUE REFERENCES orders ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  payer_id uuid REFERENCES users,
  code text NOT NULL,                       -- short, non-secret reference the attendee opens to review the order
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL DEFAULT 'awaiting' CHECK (status IN ('awaiting','authorised','completed','cancelled')),
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (festival_id, code)
);
CREATE TABLE payment_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE,         -- SHA-256 of a 256-bit random bearer token
  request_id uuid NOT NULL REFERENCES payment_requests ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users, vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','consumed','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, consumed_at timestamptz,
  CHECK ((status = 'consumed') = (consumed_at IS NOT NULL))
);
CREATE UNIQUE INDEX one_active_token_per_request ON payment_tokens (request_id) WHERE status = 'active';

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  -- Three independent unique keys: one order, one request and one token can each be charged at most once.
  order_id uuid NOT NULL UNIQUE REFERENCES orders ON DELETE CASCADE,
  request_id uuid NOT NULL UNIQUE REFERENCES payment_requests ON DELETE CASCADE,
  token_id uuid NOT NULL UNIQUE REFERENCES payment_tokens ON DELETE CASCADE,
  ledger_transaction_id uuid NOT NULL UNIQUE REFERENCES ledger_transactions ON DELETE CASCADE,
  payer_id uuid NOT NULL REFERENCES users, vendor_id uuid NOT NULL REFERENCES vendors ON DELETE CASCADE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  refunded_paise bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refund_not_above_payment CHECK (refunded_paise BETWEEN 0 AND amount_paise)
);
CREATE INDEX payments_vendor_idx ON payments (vendor_id, created_at DESC);
CREATE INDEX payments_festival_idx ON payments (festival_id, created_at DESC);
CREATE INDEX payments_payer_idx ON payments (payer_id, created_at DESC);

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES payments ON DELETE CASCADE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0), reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected')),
  requested_by uuid REFERENCES users ON DELETE SET NULL, decided_by uuid REFERENCES users ON DELETE SET NULL,
  ledger_transaction_id uuid UNIQUE REFERENCES ledger_transactions ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz,
  CHECK ((status = 'approved') = (ledger_transaction_id IS NOT NULL))
);
CREATE UNIQUE INDEX one_open_refund_per_payment ON refunds (payment_id) WHERE status = 'requested';
CREATE INDEX refunds_idx ON refunds (festival_id, status, created_at DESC);

-- Written in the same transaction as the effect it describes, so "key exists" <=> "effect committed".
CREATE TABLE idempotency_keys (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  scope text NOT NULL, key text NOT NULL, festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  request_hash bytea NOT NULL, response jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, key)
);

-- Every redemption attempt, including rejected ones; feeds the security monitor.
CREATE TABLE redemption_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  vendor_id uuid REFERENCES vendors ON DELETE CASCADE, user_id uuid REFERENCES users ON DELETE SET NULL,
  outcome text NOT NULL, order_id uuid, request_id text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX redemption_attempts_idx ON redemption_attempts (festival_id, id DESC);

CREATE FUNCTION forbid_opening_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.balance_paise <> 0 THEN RAISE EXCEPTION 'accounts open at zero' USING ERRCODE = 'P0001'; END IF; RETURN NEW; END $$;
CREATE TRIGGER ledger_opening_guard BEFORE INSERT ON ledger_accounts FOR EACH ROW EXECUTE FUNCTION forbid_opening_balance();

CREATE FUNCTION forbid_production_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.kind = 'production' THEN RAISE EXCEPTION 'production festivals cannot be deleted' USING ERRCODE = 'P0001'; END IF; RETURN OLD; END $$;
CREATE TRIGGER festival_delete_guard BEFORE DELETE ON festivals FOR EACH ROW EXECUTE FUNCTION forbid_production_delete();
