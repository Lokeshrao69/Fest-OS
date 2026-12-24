-- An attendee can pay a stall directly from their phone. No one-time code is involved, so a payment may have no token.
-- One payment per order and per request still holds through the UNIQUE keys on payments.
ALTER TABLE payments ALTER COLUMN token_id DROP NOT NULL;
-- Orders placed by the attendee wait on the stall's screen until the stall hands them over.
ALTER TABLE orders ADD COLUMN self_service boolean NOT NULL DEFAULT false, ADD COLUMN served_at timestamptz;
CREATE INDEX orders_waiting_idx ON orders (vendor_id, paid_at) WHERE self_service AND status = 'paid' AND served_at IS NULL;
