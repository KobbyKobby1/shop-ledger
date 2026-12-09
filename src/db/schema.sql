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
-- The last day the owner was nudged about this promise (3 days before, the
-- day before, on the day); cleared when the promise date changes.
ALTER TABLE payment_promises ADD COLUMN IF NOT EXISTS nudged_for DATE;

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
-- Pro is paid by the week, month or 3 months (plan_period on the payment link;
-- older links are a month). After the trial, unpaid sellers are on Free.
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS plan_period TEXT CHECK (plan_period IN ('week', 'month', 'quarter'));
-- The person paying for Pro ticked "save this card for auto-renew" on the checkout
-- page: only then is their card kept (the payer may not be the seller).
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS save_card BOOLEAN NOT NULL DEFAULT false;
-- Card auto-renew, only ever switched on by the seller (AUTORENEW ON). The
-- reusable card authorization comes from their last card payment for Pro;
-- renew_tried_for stops a period end being charged twice.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS autorenew BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS renew_auth TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS renew_email TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS renew_card TEXT; -- "Visa ending 4081", for messages
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS renew_period TEXT CHECK (renew_period IN ('week', 'month', 'quarter'));
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS renew_tried_for DATE;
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

-- Every payment Paystack confirms, kept with Paystack's full answer (raw), so
-- any question about a payment can be settled from our own records: what was
-- paid, when, by whom, how, and what we did with it. Also stops one report
-- being handled twice.
CREATE TABLE IF NOT EXISTS payments (
  id            BIGSERIAL PRIMARY KEY,
  reference     TEXT NOT NULL UNIQUE,
  paystack_id   BIGINT,
  link_id       BIGINT REFERENCES payment_links(id) ON DELETE SET NULL,
  business_id   BIGINT REFERENCES businesses(id) ON DELETE CASCADE,
  amount        NUMERIC(12,2) NOT NULL,                -- total the customer paid
  currency      TEXT NOT NULL,
  channel       TEXT,
  paid_at       TIMESTAMPTZ,
  payer_name    TEXT,
  payer_phone   TEXT,
  payer_email   TEXT,
  outcome       TEXT NOT NULL CHECK (outcome IN ('recorded', 'duplicate', 'rejected')),
  raw           JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_link ON payments (link_id);

-- Refund cases: opened automatically when one order is paid twice. The
-- customer chooses a refund (the seller returns their share by MoMo, we refund
-- our service fee) or to keep it as a second order. Each step is in
-- case_events with who did it and when.
CREATE TABLE IF NOT EXISTS refund_cases (
  id                  BIGSERIAL PRIMARY KEY,
  code                TEXT NOT NULL UNIQUE,                   -- R-7K2D9P, given to everyone
  business_id         BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  link_id             BIGINT REFERENCES payment_links(id) ON DELETE SET NULL,
  payment_reference   TEXT NOT NULL UNIQUE,                   -- the extra payment
  original_reference  TEXT,                                   -- the one that was recorded
  customer_name       TEXT,
  customer_phone      TEXT,
  total               NUMERIC(12,2) NOT NULL,                 -- the extra payment, as charged
  vendor_share        NUMERIC(12,2) NOT NULL,                 -- reached the seller's account
  fee                 NUMERIC(12,2) NOT NULL,                 -- our service fee on it
  channel             TEXT,
  status              TEXT NOT NULL DEFAULT 'awaiting_vendor'
                      CHECK (status IN ('awaiting_vendor', 'vendor_sent', 'escalated', 'resolved', 'kept')),
  fee_refunded_at     TIMESTAMPTZ,
  reminders           INT NOT NULL DEFAULT 0,
  vendor_sent_at      TIMESTAMPTZ,
  resolved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS case_events (
  id        BIGSERIAL PRIMARY KEY,
  case_id   BIGINT NOT NULL REFERENCES refund_cases(id) ON DELETE CASCADE,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor     TEXT NOT NULL CHECK (actor IN ('system', 'vendor', 'customer', 'staff')),
  event     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events (case_id, at);

-- Staff can pause a seller's payment links and shop page (e.g. a refund they
-- refuse to return); their records and everything else keep working.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS payments_paused BOOLEAN NOT NULL DEFAULT false;
-- A secret only the customer gets (on the page they return to after paying,
-- never in the seller's alert). Needed to keep the payment as a second order
-- or to confirm a refund arrived, so a seller who knows the case number and
-- the customer's phone can't close their own case.
ALTER TABLE refund_cases ADD COLUMN IF NOT EXISTS customer_token TEXT;

-- Refund cases, platform-led (how payment platforms handle duplicates): the
-- customer chooses refund or keep; no answer within 48 hours means refund.
-- Shop Ledger refunds the whole second payment through Paystack, then
-- recovers the seller's share from their next online payments (recovered).
ALTER TABLE refund_cases ADD COLUMN IF NOT EXISTS refund_due_at TIMESTAMPTZ;
ALTER TABLE refund_cases ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
ALTER TABLE refund_cases ADD COLUMN IF NOT EXISTS recovered NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE refund_cases ALTER COLUMN status SET DEFAULT 'awaiting_customer';
DO $$ BEGIN
  ALTER TABLE refund_cases DROP CONSTRAINT IF EXISTS refund_cases_status_check;
  ALTER TABLE refund_cases ADD CONSTRAINT refund_cases_status_check
    CHECK (status IN ('awaiting_customer', 'refunded', 'kept', 'escalated', 'resolved', 'awaiting_vendor', 'vendor_sent'));
END $$;
-- How much of this link's payment goes to Shop Ledger to recover a refund
-- (added to our share of the split; the customer pays the same).
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS recovery NUMERIC(12,2) NOT NULL DEFAULT 0;
-- 'refunding': a refund has claimed the case and Paystack is being asked, so
-- a simultaneous "keep" or a second refund can't also go through.
DO $$ BEGIN
  ALTER TABLE refund_cases DROP CONSTRAINT IF EXISTS refund_cases_status_check;
  ALTER TABLE refund_cases ADD CONSTRAINT refund_cases_status_check
    CHECK (status IN ('awaiting_customer', 'refunding', 'refunded', 'kept', 'escalated', 'resolved', 'awaiting_vendor', 'vendor_sent'));
END $$;

-- WhatsApp messages that failed for a reason that may pass (Meta down, a
-- timeout, rate limiting): retried after 1, 5, 15, 60, 180, 360 minutes, then
-- given up. Messages Meta rejects outright (4xx) are never stored.
CREATE TABLE IF NOT EXISTS whatsapp_retries (
  id          BIGSERIAL PRIMARY KEY,
  to_phone    TEXT NOT NULL,
  payload     JSONB NOT NULL,
  attempts    INT NOT NULL DEFAULT 0,
  next_at     TIMESTAMPTZ NOT NULL DEFAULT now() + interval '1 minute',
  last_error  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_retries_next ON whatsapp_retries (next_at);

-- New-stock alerts (NEW black sneakers, size 40-45): a seller tells customers
-- who asked for their news. Asking is a tick on the payment page ("send me
-- this shop's new stock"), unticked by default, and only counts once the
-- payment goes through. Kept per shop and phone; opting out (STOP, or the
-- button on an alert) sets opted_out_at, and nobody is messaged again until
-- they tick it on a new purchase.
ALTER TABLE payment_links ADD COLUMN IF NOT EXISTS alerts_opt_in BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS stock_alert_subscribers (
  business_id   BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone         TEXT NOT NULL,                       -- international, e.g. 233551234567
  name          TEXT,
  opted_in_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  opted_out_at  TIMESTAMPTZ,
  PRIMARY KEY (business_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_stock_alert_subscribers_phone ON stock_alert_subscribers (phone);
-- Each alert a seller sent: what it said and how many it reached (also
-- enforces one alert a day per shop, so customers aren't flooded).
CREATE TABLE IF NOT EXISTS stock_alerts (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  message      TEXT NOT NULL,
  recipients   INT NOT NULL DEFAULT 0,
  sent         INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_alerts_business_created ON stock_alerts (business_id, created_at);

-- Product photos for the shop page: the owner sends a photo on WhatsApp with
-- the product's name as the caption. One photo per product, kept here (small
-- JPEGs from WhatsApp, capped at 2 MB) and served at /img/<product id>.
CREATE TABLE IF NOT EXISTS product_photos (
  product_id  BIGINT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  data        BYTEA NOT NULL,
  mime_type   TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sale numbers count per shop (1, 2, 3...), so a new shop's first receipt is
-- #1, not the platform-wide id. Assigned on insert under a per-shop lock.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS number INT;
UPDATE sales s SET number = r.n
FROM (
  SELECT x.id,
         (SELECT COALESCE(MAX(y.number), 0) FROM sales y WHERE y.business_id = x.business_id)
           + row_number() OVER (PARTITION BY x.business_id ORDER BY x.id) AS n
  FROM sales x WHERE x.number IS NULL
) r
WHERE s.id = r.id;
CREATE OR REPLACE FUNCTION set_sale_number() RETURNS trigger AS $$
BEGIN
  IF NEW.number IS NULL THEN
    PERFORM pg_advisory_xact_lock(724501, NEW.business_id::int);
    SELECT COALESCE(MAX(number), 0) + 1 INTO NEW.number FROM sales WHERE business_id = NEW.business_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS sales_number ON sales;
CREATE TRIGGER sales_number BEFORE INSERT ON sales FOR EACH ROW EXECUTE FUNCTION set_sale_number();
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_business_number ON sales (business_id, number);

-- Ready-made shops for outreach: Shop Ledger builds a seller's shop page from
-- their public posts before they sign up, and sends them the link. Anyone can
-- view it, nobody can order from it; the seller claims it by sending
-- "CLAIM <code>" from their WhatsApp, which turns it into a real shop.
CREATE TABLE IF NOT EXISTS shop_drafts (
  id           BIGSERIAL PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,  -- what the seller sends to claim it
  slug         TEXT NOT NULL UNIQUE,  -- /s/<slug>, kept when claimed
  name         TEXT NOT NULL,
  source       TEXT,                  -- where we found them, e.g. instagram.com/amastyles
  contact      TEXT,                  -- their number, if we have it
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_by   BIGINT REFERENCES businesses(id) ON DELETE SET NULL,
  claimed_at   TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS shop_draft_items (
  id          BIGSERIAL PRIMARY KEY,
  draft_id    BIGINT NOT NULL REFERENCES shop_drafts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  label       TEXT,
  price       NUMERIC(12,2) NOT NULL CHECK (price > 0),
  photo       BYTEA,
  photo_type  TEXT
);
CREATE INDEX IF NOT EXISTS idx_shop_draft_items_draft ON shop_draft_items (draft_id);
-- Claiming is checked: a draft with the seller's number only goes to that
-- number; one without needs the code from our private message, and locks
-- after 5 wrong codes.
ALTER TABLE shop_drafts ADD COLUMN IF NOT EXISTS wrong_codes INT NOT NULL DEFAULT 0;
ALTER TABLE shop_drafts ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
