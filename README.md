# Shop Ledger

WhatsApp-operated business records for small shops — record sales, expenses,
stock, deliveries, customers and credit by texting a WhatsApp number, and get
reports and PDF statements back. No website or app required. Built on Meta's
official WhatsApp Business Cloud API.

## How it works

One WhatsApp Business number serves every shop owner who uses it. Each owner
is identified by their own phone number — the first time they message the
bot, they register their business name, and from then on every command they
send is recorded under their own account.

```text
Owner texts:  s 3 fried rice, ama, momo
Bot replies:  Sale #231 recorded
              Amount: GHS 150.00
              Product: Fried Rice x3
              Customer: Ama
              Payment: momo
              Today's sales: GHS 820.00
              [Undo] [Today's report]
```

## Commands

| Command | Format | Example |
|---|---|---|
| Register (first message only) | `REGISTER <business name>` | `REGISTER Ama's Kitchen` |
| Sale | `SALE <amount> \| <product> \| <customer> \| <payment>` | `SALE 150 \| Fried Rice \| Ama \| MoMo` |
| Sale by quantity | `SALE <qty> <product> \| <customer> \| <payment>` | `SALE 3 Fried Rice \| Ama \| MoMo` |
| Sale with unit price | `SALE <qty>x<price> \| <product> \| ...` | `SALE 3x50 \| Fried Rice` |
| Sale on credit | `SALE <amount> \| <product> \| <customer> \| CREDIT` | `SALE 150 \| Fried Rice \| Kwame \| CREDIT` |
| Set price(s) | `PRICE <product> <price> [<price>...]` | `PRICE jollof 30 40 50`, `PRICE jollof small 30, medium 40, large 50` |
| Add one price | `PRICE ADD <product> <price>` | `PRICE ADD jollof 35` |
| Change one size / one price | `PRICE <product> <size> <price>` / `PRICE <product> <old> to <new>` | `PRICE jollof large 55`, `PRICE jollof 50 to 55` |
| Remove one price | `PRICE REMOVE <product> <price or size>` | `PRICE REMOVE jollof 27.50`, `PRICE REMOVE jollof large` |
| List prices | `PRICE` or `PRICE <product>` | `PRICE jollof` |
| Credit repayment | `PAID <customer> <amount>` | `PAID Kwame 50` |
| Who owes you | `OWED` or `OWED <customer>` | `OWED Kwame` |
| Chase a debt | `REMIND <customer> [phone]` (or `REMIND` for a list) | `REMIND Kwame 0551234567` |
| Payment link | `LINK <what's being sold>` | `LINK 2 jollof`, `LINK jollof for 60` |
| Where link payments go | `PAYOUT <network or bank> <number>` | `PAYOUT MTN 0551234567` |
| Bought on credit (you owe a supplier) | `OWE <supplier> <amount> \| <what for>` | `OWE Mama Ngozi 500 \| shea butter` |
| Paid a supplier | `PAID TO <supplier> <amount>` | `PAID TO Mama Ngozi 200` |
| Who you owe | `OWING` or `OWING <supplier>` | `OWING` |
| End-of-day cash check | `CLOSE <counted> [\| start <amount>]` | `CLOSE 820`, `CLOSE 820 \| start 300` |
| Expense | `EXPENSE <amount> \| <description>` | `EXPENSE 80 \| Gas refill` |
| Stock in / out | `STOCK ADD <qty> \| <product>` / `STOCK REMOVE ...` | `STOCK ADD 20 \| Fried Rice` |
| Delivery | `DELIVERY \| <customer> \| <location> \| <phone> \| <amount>` | `DELIVERY \| Kwame \| East Legon \| 055XXXXXXX \| GHS 40` |
| Mark delivered | `DELIVERY DONE <id>` | `DELIVERY DONE 12` |
| Add customer | `CUSTOMER ADD \| <name> \| <phone>` | `CUSTOMER ADD Ama 055XXXXXXX` |
| Report | `REPORT [period or dates]` | `REPORT`, `REPORT LAST MONTH`, `REPORT 1/9 - 30/9` |
| Statement (totals + PDF) | `STATEMENT [period or dates]` | `STATEMENT 1/9/2026 - 30/9/2026` |
| Automatic summaries | `SUMMARY <period> ON [time]` | `SUMMARY DAILY ON 21:30`, `SUMMARY OFF` |
| Undo | `UNDO` (or `UNDO SALE #12`) | `UNDO` |
| Fix a record | `EDIT <new details>` (or `EDIT SALE #12 ...`) | `EDIT 150 \| Fried Rice` |
| Help / menu | `HELP` (or `hi`, `menu`) | `HELP` |

Only the first field or two of each command is required. To skip a middle
field, leave it blank: `SALE 150 | Fried Rice | | MoMo`.

### Typing on a phone

- **Separators:** commas or new lines work instead of `|`
  (`s 150, fried rice, ama, momo`); a comma inside a number like `1,450` stays
  part of the number.
- **Shortcuts:** `S`/`SOLD` = SALE, `E`/`SPENT` = EXPENSE, `R` = REPORT,
  `U` = UNDO, `FIX` = EDIT, `HI`/`MENU` = HELP.
- **Either order:** `PRICE Fried Rice 50` = `PRICE 50 Fried Rice`;
  `PAID Kwame 50`, `e 80 gas refill`, `stock add 20 rice`, `sold jollof 30`.
- **No separators at all** works for sales, the way people talk:
  `s 2 fried rice ama momo`, `sold 3 jollof to Kwame for 150 momo`. Joining
  words (`to`, `for`, `by`...) are skipped and an amount can sit anywhere. The
  bot splits the rest using names it already knows — a known payment word at
  the end (`momo`, `cash`, `credit`...), the longest known product name at the
  start, or a known customer at the end. If the product *and* customer are both
  new, it asks *"Which did you mean?"* with a button per reading; after that,
  the same message reads straight away.
- **Amounts must look like money** (`150`, `GHS 1,450`, `12.50 cedis`);
  `-50`, `0` or `3 for 40` are rejected instead of guessed at.
- **Typos:** `fried rce` asks *"Did you mean Fried Rice?"* with [Yes] /
  [No, it's new] buttons instead of creating a duplicate — same for customer
  names, so one person's debt can't split across two spellings. A name in
  "quotes" is taken exactly as written.

### Prices, stock, credit and suppliers

- **Prices are learned as you sell.** The first sale of a product with an
  amount (`sold 4 jollof to Kwame for 120`) saves its price per item (GHS 30),
  and from then on `sold 2 jollof to Ama` works it out. Each sale also stocks
  up the shop's product and customer lists.
- **Several prices per product** (sizes): `PRICE jollof small 30, medium 40,
  large 50` — or just `PRICE jollof 30 40 50`. With an amount, the price per
  item is matched to the list (4 for 120 = the GHS 30 small). Without one,
  `sold 2 large jollof` uses the size typed, a single price is used directly,
  and with several the bot asks with a button per price.
- **Discounts don't change your prices:** a sale at a price that isn't on the
  list is recorded as charged, with a **[Save as new price]** button if it
  really is a new price.
- **Editing prices:** `PRICE jollof large 55` changes just that size (a new
  size name adds it), `PRICE jollof 50 to 55` changes one price,
  `PRICE REMOVE jollof 27.50` removes one, and `PRICE jollof 30 40 50`
  replaces the list. A single price with no size on a product that has several
  asks first — **[Replace all]** or **[Add to the list]** — so a quick message
  can't wipe out the sizes. Past sales keep the amount they were recorded at.
- A plain total (`SALE 150 | Fried Rice`) counts as quantity 1.
- **"to" marks the customer**, so `sold 3 jollof to Kwame for 90 momo` is read
  correctly even when the product and customer are both new.
- With a saved price, `SALE 150 rice` means 150 plates; the reply offers an
  **[It was GHS 150]** button that fixes it in one tap.
- For products tracked with `STOCK ADD`, a sale leaving 5 or fewer shows
  *"⚠️ Only 3 Fried Rice left"*.
- A sale paid with `CREDIT` (or `owe`, `owing`, `later`, `pay later`, `debt`)
  is money owed to you. `PAID` records repayments; `OWED` shows who owes what
  (credit sales minus repayments).
- **Chasing debts:** `REMIND Kwame` replies with a tap-to-send link that opens
  WhatsApp to Kwame with a polite reminder already written — what he owes,
  his latest credit purchase, and the shop's name. The owner sends it from
  their own WhatsApp, so it's free and needs no Meta template. Add the number
  the first time (`REMIND Kwame 055 123 4567`) and it's remembered;
  `REMIND` alone lists everyone who owes, tap one to remind them.
- **Payables**, the other direction: `OWE Mama Ngozi 500 | shea butter`
  records goods bought on credit (counted as an expense, marked as a bill),
  `PAID TO Mama Ngozi 200` records paying her, and `OWING` lists every
  supplier you owe. Supplier names get the same "did you mean" typo check.

### Payment links

`LINK 2 jollof` gives the owner a link to send their customer. The customer
opens a page laid out like a market receipt: the item (`2 × jollof (large)`,
price each), what goes to the shop, the **service fee**, and the **total**.
They type their **name, phone and optionally email**, and pay by MoMo or card
through Paystack. When Paystack confirms it, the sale records itself — stock
goes down, the customer is saved with their number — and the owner gets
*"✅ Ama paid GHS 100 for 2 jollof (large) (MoMo)"*. The customer lands on the
same receipt with a **PAID** stamp, and can reopen the link any time to see it.
`LINK` reads the item like `SALE` does (sizes, saved prices, `LINK jollof for 60`).

**Split payments — the platform never holds a vendor's money.** Before their
first link, the owner says where to be paid: `PAYOUT MTN 0551234567` (or
Telecel, AirtelTigo, or a bank name and account number). The bot asks the
network or bank whose account it is and shows the name — *"MTN MoMo says
0551234567 belongs to AMA MENSAH. Should link payments be paid here? [Yes, pay
me here]"* — so a mistyped number can't send money to a stranger. Each payment
is then split by Paystack: the vendor's full price goes straight to their
account; the service fee goes to the platform, which also covers Paystack's own
charge. `PAYOUT` alone shows the current payout account.

The service fee is `PLATFORM_FEE_PERCENT` (default 3%) with a minimum of
`PLATFORM_FEE_MIN` (default GHS 0.50). Paystack takes about 2% of the total in
Ghana, so 3% leaves the platform roughly 1% of each sale (in a test payment of
GHS 103: GHS 100 to the vendor, GHS 2.01 to Paystack, GHS 0.99 to the platform).
Sales are recorded at the vendor's price; the fee never enters their books.

With payments set up, every `REMIND` message carries a link for exactly what
the customer owes; paying through it records the repayment automatically.

How it stays safe: the amount always comes from the link, never the page; a
payment is recorded only after Paystack confirms it (its signed webhook, and a
direct "verify" call when the customer returns), and only once however many
times it's reported; the amount paid must equal the vendor's price plus the fee.
Setup: `PAYSTACK_SECRET_KEY`, `PUBLIC_URL` and the fee settings in `.env`, and
in Paystack's dashboard set the webhook URL to `<PUBLIC_URL>/paystack/webhook`.

### End-of-day cash check

`CLOSE 820` compares what you counted (cash + MoMo) with what the records say
you should have: what you started with + money in today (sales paid now and
credit repaid) − money out today (expenses paid now and payments to
suppliers). It replies *✅ Balanced* or *⚠️ Short by GHS 50*, and the day's
report shows the result. If you began the day with money in the till, add it:
`CLOSE 820 | start 300`. `CLOSE` on its own shows what you should have before
you count. Sending it again the same day replaces the earlier count.

### Fixing mistakes

- **Every reply shows the record's ID** (`Sale #231 recorded`) and comes with
  **[Undo] [Today's report]** buttons (deliveries: **[Mark delivered] [Undo]**).
  The Undo button removes that exact record, even from an old message.
- `UNDO` removes your most recent sale, expense, bill, stock change, delivery
  or payment (either direction) and puts stock back; send it again for the one
  before.
- `EDIT 40 | gas` replaces your last record, `EDIT SALE 30 | jollof` your last
  sale, `EDIT SALE #231 ...` that exact one (the `#` matters: without it a
  number is part of the new details). If the new details don't make sense,
  nothing is changed.
- Every command runs in one database transaction, so a record and its stock
  change (or an edit's remove-and-replace) are saved completely or not at all.

### Reports, statements and automatic summaries

- **Periods:** `TODAY`, `YESTERDAY`, `WEEK` (Monday–today), `MONTH`, `QUARTER`,
  `HALF` (Jan–Jun / Jul–Dec), `YEAR`; add `LAST` for the whole previous one
  (`REPORT LAST MONTH`). `REPORT MENU` shows them as a tappable list.
- **Any dates** (day/month): `1/9 - 30/9`, `1/9/2026 - 30/9/2026`, `sep 2026`,
  `jan - mar 2026`, `nov - feb 2026` (across the new year), `2025`,
  `1 sep - today`.
- A report shows sales (and how much was on credit), expenses (and how much
  was bought on credit), sales minus expenses, money actually received and
  paid out, the day's cash check, top products, and — right now — what
  customers owe you and what you owe suppliers.
- `STATEMENT` sends the same totals plus a **PDF listing every sale, expense
  and credit repayment** in the range — printable, for loans, tax or a
  bookkeeper. Every report has a **[Get PDF statement]** button.
- **Automatic summaries are off until an owner switches one on:**
  `SUMMARY DAILY ON` (8pm by default), `SUMMARY MONTHLY ON 21:30`,
  `SUMMARY TIME 9pm`, `SUMMARY WEEKLY OFF`, `SUMMARY OFF`; `SUMMARY` shows
  what's on. Each goes out on the last day of its period (weekly on Sunday,
  monthly on the last day of the month, and likewise quarterly, half-yearly
  and yearly). Needs a one-time WhatsApp template — see setup step 4.

## Setup

Requires Node.js 18 or newer.

### 1. Database

Create a free Postgres instance — [Supabase](https://supabase.com) or
[Neon](https://neon.tech) both work. Copy the connection string.

```bash
cp .env.example .env
# fill in DATABASE_URL with your connection string
npm install
npm run migrate
```

The app always verifies the database's SSL certificate, so the connection
string needs the right ending (examples in `.env.example`):

- **Neon** — end it with `?sslmode=verify-full`.
- **Supabase** — download the CA certificate (Project Settings → Database →
  SSL Configuration), save it next to the app, and end the URL with
  `?sslmode=verify-full&sslrootcert=./supabase-ca.crt`.
- **Local Postgres** — `?sslmode=disable`.

If you see `self-signed certificate in certificate chain`, the CA file is
missing or wrong. Don't switch to `sslmode=no-verify` in production: that
accepts any certificate, so someone in the middle could read and change your
data.

**Updating an existing database:** run `npm run migrate` again after pulling
new code. It only creates tables that don't exist yet, so it's safe to rerun
and leaves your data alone.

### 2. WhatsApp Cloud API (Meta)

1. Go to [developers.facebook.com](https://developers.facebook.com), create
   an app, and add the **WhatsApp** product.
2. Under WhatsApp → API Setup you'll get a temporary access token, a phone
   number ID, and a test WhatsApp number you can message from your own phone
   immediately (no cost, no approval needed for testing).
3. Copy the token and phone number ID into `.env`.
4. Copy the **App secret** (App settings → Basic) into `WHATSAPP_APP_SECRET`.
   The webhook rejects any POST whose `X-Hub-Signature-256` doesn't match it,
   so fake messages can't be injected.
5. Make up any random string for `WHATSAPP_VERIFY_TOKEN` — you'll enter the
   same string in Meta's dashboard in the next step.

### 3. Run it locally and expose it

```bash
npm run dev
```

Meta needs to reach your webhook over the public internet even in
development. Easiest option while testing: run `ngrok http 3000` (or
similar) and use the `https://...ngrok-free.app/webhook` URL it gives you.

In Meta's dashboard → WhatsApp → Configuration:

- **Callback URL**: `https://<your-tunnel-or-domain>/webhook`
- **Verify token**: the same string you put in `WHATSAPP_VERIFY_TOKEN`
- Subscribe to the `messages` webhook field.

Message the test number from your phone with `REGISTER My Shop` and you
should get a welcome reply within a couple of seconds.

### 4. Automatic summaries: one-time WhatsApp template

WhatsApp only lets a business message someone first using an **approved
message template**, and a template can't hold a full report. So a summary
arrives as a short note with a button; tapping it opens the chat and the full
report is sent as a normal reply. One template covers every period.

In Meta's WhatsApp Manager → Message templates → Create:

- **Category:** Utility · **Name:** `summary_ready` · **Language:** English
- **Body:** `Your {{1}} is ready. Tap below to see it.`
  (sample for {{1}}: `daily summary for 2 Oct 2026`)
- **Button:** Quick reply, text `View summary`

Once approved (usually within a day), set
`WHATSAPP_SUMMARY_TEMPLATE=summary_ready`. Until then summaries are sent as
plain text, which only reaches owners who messaged the bot in the last 24 hours.

### 5. Deploy

Any Node host works (Render, Railway, Fly.io):

- Build command: `npm install && npm run build` · Start command: `npm start`
- Set the same environment variables as your `.env`.
- Run `npm run migrate` once against the production database.
- Point Meta's callback URL at the deployed `/webhook` URL instead of ngrok.

## Tests

```bash
npm test
```

Runs the parsing, date/period, webhook signature, WhatsApp payload and PDF
checks. None of them need a database.

## Project structure

```text
src/
  server.ts                 — Express app entry point; starts the summary scheduler
  db/
    schema.sql              — table definitions
    migrate.ts              — applies schema.sql to DATABASE_URL
    pool.ts                 — Postgres pool + one transaction per command
    businesses.ts           — business lookup/registration
    customers.ts, products.ts — lookups and create-if-new helpers
    credit.ts               — what customers owe you and what you owe suppliers
  payments/
    paystack.ts             — Paystack API calls and webhook signature check
    links.ts                — payment links; records a confirmed payment exactly once
    pages.ts, routes.ts     — the customer's payment page and the /paystack/webhook route
  whatsapp/
    client.ts               — sends replies, buttons, documents and templates
    webhook.ts              — receives messages, verifies signatures, dedupes retries
    signature.ts            — checks the X-Hub-Signature-256 header
  commands/
    router.ts               — dispatches commands; aliases, HELP menu, EDIT
    parser.ts               — turns WhatsApp text into fields and amounts
    dates.ts                — report periods and date ranges (Africa/Accra time)
    names.ts                — finds products/customers, "did you mean" on typos
    types.ts                — reply and handler types
    handlers/               — one file per command: sale, expense, stock, delivery,
                              customer, price, credit (PAID/OWED), remind, payables
                              (OWE/PAID TO/OWING), close (CLOSE), undo,
                              report (REPORT/STATEMENT), summary
  reports/
    summary.ts              — report totals and transaction lists for any date range
    statement-pdf.ts        — the PDF statement
    scheduler.ts            — sends automatic summaries when they're due
test/                       — npm test
```

## Not built yet

- **Real profit:** cost prices per product, so reports show profit, not just
  sales minus expenses.
- **Staff access:** employees recording sales from their own numbers, with
  reports for the owner only.
- **CSV export** alongside the PDF statement.
- **Natural language / voice notes** ("I sold 3 sobolo for 45 cedis") — worth
  adding once real usage shows what owners actually type.
