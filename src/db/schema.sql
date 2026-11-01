-- Shop Ledger database schema
-- One WhatsApp bot number serves many businesses. Each business is identified
-- by the phone number of the owner who messages the bot (owner_whatsapp_number).

CREATE TABLE IF NOT EXISTS businesses (
  id                     BIGSERIAL PRIMARY KEY,
  owner_whatsapp_number  TEXT NOT NULL UNIQUE,
  name                   TEXT NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  phone        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS products (
  id              BIGSERIAL PRIMARY KEY,
  business_id     BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  unit            TEXT,
  price           NUMERIC(12,2),
  stock_quantity  NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS sales (
  id               BIGSERIAL PRIMARY KEY,
  business_id      BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id      BIGINT REFERENCES customers(id) ON DELETE SET NULL,
  product_id       BIGINT REFERENCES products(id) ON DELETE SET NULL,
  product_name_raw TEXT NOT NULL,
  amount           NUMERIC(12,2) NOT NULL,
  quantity         NUMERIC(12,2),
  payment_method   TEXT,
  raw_message      TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sales_business_created ON sales (business_id, created_at);

CREATE TABLE IF NOT EXISTS expenses (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  description  TEXT NOT NULL,
  amount       NUMERIC(12,2) NOT NULL,
  raw_message  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expenses_business_created ON expenses (business_id, created_at);

CREATE TABLE IF NOT EXISTS stock_movements (
  id                BIGSERIAL PRIMARY KEY,
  business_id       BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id        BIGINT REFERENCES products(id) ON DELETE SET NULL,
  product_name_raw  TEXT NOT NULL,
  change_quantity   NUMERIC(12,2) NOT NULL, -- positive = restock, negative = removal
  movement_type     TEXT NOT NULL CHECK (movement_type IN ('restock', 'sale', 'adjustment')),
  raw_message       TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_business_created ON stock_movements (business_id, created_at);

CREATE TABLE IF NOT EXISTS deliveries (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_name  TEXT NOT NULL,
  location       TEXT,
  phone          TEXT,
  amount         NUMERIC(12,2),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  raw_message    TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_deliveries_business_created ON deliveries (business_id, created_at);

-- Repayments against credit sales (sales with payment_method "credit").
-- What a customer owes = their credit sales minus these; see db/credit.ts.
CREATE TABLE IF NOT EXISTS credit_payments (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id  BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL,
  raw_message  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_payments_business_created ON credit_payments (business_id, created_at);

-- A product can sell at several prices, e.g. jollof 30 / 40 / 50 for small,
-- medium and large. `label` is the optional size name.
CREATE TABLE IF NOT EXISTS product_prices (
  id          BIGSERIAL PRIMARY KEY,
  product_id  BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price       NUMERIC(12,2) NOT NULL,
  label       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, price)
);
-- Move the old single products.price into the list (then clear it, so rerunning
-- this never brings back a price the owner has since removed).
INSERT INTO product_prices (product_id, price)
  SELECT id, price FROM products WHERE price IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE products SET price = NULL WHERE price IS NOT NULL;
-- The size a sale was made at ("large"), when the product has named sizes.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS price_label TEXT;

-- Payables: suppliers the business buys from on credit. A purchase on credit
-- is an expense with on_credit = true and a supplier; what the business owes
-- a supplier = those expenses minus supplier_payments (see db/credit.ts).
CREATE TABLE IF NOT EXISTS suppliers (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS supplier_id BIGINT REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS on_credit BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS supplier_payments (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id  BIGINT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL,
  raw_message  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_business_created ON supplier_payments (business_id, created_at);

-- End-of-day cash counts (CLOSE 820): what the owner counted vs what the
-- records said should be there. One per business per day; re-closing updates it.
CREATE TABLE IF NOT EXISTS daily_closes (
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  day          DATE NOT NULL,
  counted      NUMERIC(12,2) NOT NULL,
  expected     NUMERIC(12,2) NOT NULL,
  raw_message  TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, day)
);
-- Cash the day started with (CLOSE 820 | start 300); expected includes it.
ALTER TABLE daily_closes ADD COLUMN IF NOT EXISTS opening NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Payment links (LINK 2 jollof): the customer opens /p/<code>, fills in their
-- name and phone, pays through Paystack, and the sale (or, for a debt link, the
-- repayment) records itself with their details. `amount` is the only amount
-- ever charged; nothing on the page can change it.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email TEXT;
CREATE TABLE IF NOT EXISTS payment_links (
  id                  BIGSERIAL PRIMARY KEY,
  code                TEXT NOT NULL UNIQUE,              -- random, unguessable; in the URL
  business_id         BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL CHECK (kind IN ('sale', 'debt')),
  product_id          BIGINT REFERENCES products(id) ON DELETE SET NULL,
  product_name        TEXT,
  quantity            NUMERIC(12,2),
  price_label         TEXT,
  customer_id         BIGINT REFERENCES customers(id) ON DELETE SET NULL, -- debt links: who owes
  amount              NUMERIC(12,2) NOT NULL,
  status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid')),
  payer_name          TEXT,
  payer_phone         TEXT,
  payer_email         TEXT,
  paystack_reference  TEXT UNIQUE,
  sale_id             BIGINT REFERENCES sales(id) ON DELETE SET NULL,
  credit_payment_id   BIGINT REFERENCES credit_payments(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at             TIMESTAMPTZ
);

-- Split payments: each vendor's Paystack subaccount (where their share of a
-- link payment is paid, straight to their MoMo or bank) and a label to show
-- them ("MTN MoMo 055•••4567, AMA MENSAH"). Each link stores its service fee,
-- paid by the customer on top of `amount` and kept by the platform.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS paystack_subaccount TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS payout_label TEXT;
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS fee NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Automatic summaries each owner switched on (SUMMARY DAILY ON 20:00 ...).
-- Sent at send_time on the last day of each period; last_sent_for records the
-- day it went out so it's sent once even with several servers running.
CREATE TABLE IF NOT EXISTS summary_schedules (
  business_id    BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  period         TEXT NOT NULL CHECK (period IN ('DAY', 'WEEK', 'MONTH', 'QUARTER', 'HALF', 'YEAR')),
  send_time      TIME NOT NULL DEFAULT '20:00',
  last_sent_for  DATE,
  PRIMARY KEY (business_id, period)
);

-- WhatsApp message IDs already handled, so Meta's retries don't double-record.
-- Rows older than 7 days are pruned daily (reports/scheduler.ts).
CREATE TABLE IF NOT EXISTS processed_messages (
  wamid        TEXT PRIMARY KEY,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit trail: UNDO and EDIT mark a record void instead of deleting it, so
-- there's always a trace (disputes, "who changed what"). Every read filters
-- voided_at IS NULL; test/voided.test.ts fails if a query forgets.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS voided_reason TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS voided_reason TEXT;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS voided_reason TEXT;
ALTER TABLE credit_payments ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE credit_payments ADD COLUMN IF NOT EXISTS voided_reason TEXT;
ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS voided_reason TEXT;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS voided_reason TEXT;

-- Promises to pay (PROMISE Kwame friday): one current promise per customer,
-- cleared once they're paid up. A past date with money still owed shows as a
-- broken promise in EXCEPTIONS.
CREATE TABLE IF NOT EXISTS payment_promises (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id   BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  promised_for  DATE NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id)
);

-- Multi-step chats (the shop's name during sign-up), keyed by phone.
CREATE TABLE IF NOT EXISTS conversation_state (
  phone       TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  ref_id      TEXT,
  expires_at  TIMESTAMPTZ NOT NULL
);

-- Billing: a 14-day trial from sign-up (existing shops get 14 days from this
-- migration), then paid month by month via SUBSCRIBE. plan_price is locked at
-- the first payment, so founding sellers keep their price when it goes up.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '14 days';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS paid_until TIMESTAMPTZ;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_price NUMERIC(12,2);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_reminded_for DATE;
-- When the owner last messaged the bot: within 24h Meta allows free-form
-- messages; after that, alerts must go as approved templates.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ;
-- The storefront address: <PUBLIC_URL>/s/<slug>.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE;

-- Link kinds: a vendor's single item (sale), a debt, a storefront order
-- (cart, items in payment_link_items) and a plan payment (subscription).
DO $$ BEGIN
  ALTER TABLE payment_links DROP CONSTRAINT IF EXISTS payment_links_kind_check;
  ALTER TABLE payment_links ADD CONSTRAINT payment_links_kind_check CHECK (kind IN ('sale', 'debt', 'cart', 'subscription'));
END $$;
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS note TEXT; -- storefront: delivery address / note
CREATE TABLE IF NOT EXISTS payment_link_items (
  id            BIGSERIAL PRIMARY KEY,
  link_id       BIGINT NOT NULL REFERENCES payment_links(id) ON DELETE CASCADE,
  product_id    BIGINT REFERENCES products(id) ON DELETE SET NULL,
  product_name  TEXT NOT NULL,
  price_label   TEXT,
  quantity      NUMERIC(12,2) NOT NULL,
  unit_price    NUMERIC(12,2) NOT NULL
);

-- Checkouts are reused instead of opened again on every tap of Pay: the
-- Paystack checkout address and when it was started (reused for 10 minutes
-- with the same payer details). Shop-page orders are saved only at Pay; the
-- same order from the same phone within 10 minutes (cart_key) reuses its link.
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS checkout_url TEXT;
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS checkout_at TIMESTAMPTZ;
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS cart_key TEXT;
CREATE INDEX IF NOT EXISTS idx_payment_links_cart ON payment_links (business_id, cart_key);

-- Indexes for the per-customer and per-supplier sums behind OWED, OWING,
-- REMIND and the debt aging (each looks up one customer's or supplier's
-- rows), and for matching a paying customer by phone.
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales (customer_id);
CREATE INDEX IF NOT EXISTS idx_credit_payments_customer ON credit_payments (customer_id);
CREATE INDEX IF NOT EXISTS idx_expenses_supplier ON expenses (supplier_id) WHERE on_credit;
CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments (supplier_id);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (business_id, phone);
-- The payment safety net looks for open checkouts.
CREATE INDEX IF NOT EXISTS idx_payment_links_open ON payment_links (status, checkout_at) WHERE status = 'open';
