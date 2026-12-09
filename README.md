# Shop Ledger

Your shop's books, right in your chats: a ledger for vendors who sell on
Instagram, TikTok, Facebook and WhatsApp. Record sales, expenses, stock,
deliveries, customers and credit by chat, take payments through links and a
shop page you can post anywhere, and get reports, PDF statements and Excel
back. The ledger chat runs on WhatsApp today. No website or app required. Built on Meta's
official WhatsApp Business Cloud API.

## How it works

One WhatsApp Business number serves every shop owner who uses it. Each owner
is identified by their own phone number. They find it through the home page
(`/`), tap **Start free on WhatsApp**, and the bot asks for their shop's name;
that's their account, with a 14-day free trial. From then on every message they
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
| Sign up (first message) | any message, then the shop's name; or `REGISTER <name>` | `hi` → `Ama's Kitchen` |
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
| Promise to pay | `PROMISE <customer> <day>` (nudges you 3 days before, the day before and on the day) | `PROMISE Kwame friday`, `PROMISE Kwame 25/10` |
| What needs attention | `EXCEPTIONS` (or `X`, `PROBLEMS`) | `X` |
| Payment link | `LINK <what's being sold>` | `LINK 2 jollof`, `LINK jollof for 60` |
| Where link payments go | `PAYOUT <network or bank> <number>` | `PAYOUT MTN 0551234567` |
| Your shop page | `SHOP` | `SHOP` |
| Tell customers what's new | `NEW <what's new>` (then tap Send) | `NEW black sneakers, sizes 40 to 45` |
| Add a product photo | Send a photo with the product name as the caption; `PHOTO REMOVE <product>` | (photo captioned `Sneakers`) |
| A ready post for your status | `POST`, or `POST <product>` (then forward it) | `POST sneakers` |
| Your plan / pay for it | `PLAN`, `SUBSCRIBE WEEK`/`MONTH`/`QUARTER` (or `RENEW`), `AUTORENEW ON`/`OFF` | `PLAN` |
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
| Excel workbook | `EXPORT [period or dates]`, `EXPORT ALL` | `EXPORT LAST MONTH` |
| Receipt for a customer (PDF) | `RECEIPT [sale id]` | `RECEIPT 231` |
| Automatic summaries | `SUMMARY <period> ON [time]` | `SUMMARY DAILY ON 21:30`, `SUMMARY OFF` |
| Fix a mistake | `UNDO` (pick from a list), `UNDO SALES`, `EDIT SALE #12 …` | `UNDO` |
| Fix a record | `EDIT <new details>` (or `EDIT SALE #12 ...`) | `EDIT 150 \| Fried Rice` |
| Help / menu | `HELP` (or `hi`, `menu`) | `HELP` |
| Talk to a person | `SUPPORT` (or `HUMAN`, `CONTACT`) | `SUPPORT` |
| Delete your account | `DELETE ACCOUNT`, then tap the confirm button | `DELETE ACCOUNT` |
| Refund cases (customer paid twice) | `CASES`, `CASE <number>` | `CASES` |
| Staff only (`STAFF_WHATSAPP`) | `STAFF CASES`, `STAFF CASE`, `STAFF REFUND`, `STAFF RESOLVE`, `STAFF PAUSE`/`UNPAUSE` | `STAFF CASES` |

Only the first field or two of each command is required. To skip a middle
field, leave it blank: `SALE 150 | Fried Rice | | MoMo`.

### Typing on a phone

- **Separators:** commas or new lines work instead of `|`
  (`s 150, fried rice, ama, momo`); a comma inside a number like `1,450` stays
  part of the number.
- **Shortcuts:** `S`/`SOLD` = SALE, `E`/`SPENT` = EXPENSE, `R` = REPORT,
  `U` = UNDO, `FIX` = EDIT; `HI`/`HELLO`/`MENU` get a greeting and the menu.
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

### Shop page (storefront)

`SHOP` gives the owner their own page, `<PUBLIC_URL>/s/mama-akos-kitchen`, to
put in their WhatsApp status, Instagram bio or ads. It lists every product with
a saved price, one row per size, with a quantity stepper; products whose stock
is tracked and at zero show as *Sold out*. The customer picks quantities, adds
a delivery address or note if they like, and taps **Continue**: that opens the
same payment slip as a link, with every item, the service fee and the total.
When Paystack confirms, each item is recorded as a sale for that customer,
stock goes down, and the owner gets *🛒 New order!* with the items, the
customer's number and the delivery address. Prices always come from the
shop's own list on the server; quantities are whole numbers 1-99. The page
needs `PAYOUT` set first, and closes while the owner's plan has lapsed.

### Product photos

Send a photo on WhatsApp with the product's name as the caption (for example `Sneakers`) and it shows on the shop page beside that product. A new photo replaces the old one; `PHOTO REMOVE Sneakers` takes it off. Photos are stored in Postgres (`product_photos`, 2 MB max, JPEG/PNG/WebP) and served from `/img/<product id>`. The first product photo also becomes the shop link's preview image on WhatsApp.

### Ready-made shops (outreach)

To show a seller what Shop Ledger does before they sign up, build their shop page from their public posts and send them the link. Write a JSON file (see the top of `src/db/create-draft.ts`) with their name and products, prices and photos, then run `npm run draft -- drafts/their-shop.json` against the live database. It prints the page link, a claim code and a message to send them. The page shows their products but takes no orders and is kept out of search. Who can claim it is checked. With the seller's WhatsApp number in the file (`"contact"`), only that number can claim it: no code, and if they message the bot first it offers them their shop. Without one, claiming needs the code from your private message (an Instagram DM); the code is never on the page. One number gets 5 tries and then waits a day; after 20 wrong codes from anyone the shop locks. Once claimed, their number owns the shop with the products, prices and photos in, and the page keeps its address. A number that already has a shop can't claim another. Claims, refusals and locks also go to `ALERT_WEBHOOK_URL`. Needs `WHATSAPP_BOT_NUMBER` for the claim link.

### Posts for your status

`POST` sends a caption listing what's in stock (up to 8 products, lowest price each) ending with the shop link. `POST sneakers` does one product with each size and price, on its photo if it has one. The caption comes as its own plain message, with no buttons, so the owner can forward it to their WhatsApp status or copy it to Instagram. Every caption carries the shop link, so orders from it are paid and recorded through the shop page. Pro, like `SHOP`.

### New-stock alerts

`NEW black sneakers, sizes 40 to 45` tells the shop's customers about something
new, but only those who asked. The payment page (links and shop-page orders)
has a tick, **unticked by default**: *"Send me Ama Styles' new stock on
WhatsApp"*. It counts once that payment goes through. Paying a debt never
signs anyone up.

The owner first sees exactly what will go out and to how many customers, with
**[Send to N]** and **[Cancel]**. Each customer gets the approved `new_stock`
template — *"New from Ama Styles: black sneakers, sizes 40 to 45. Tap below to
see it and order."* — with a **See it and order** button to the shop page (so
orders pay there and record themselves) and **Stop these messages**.

- One alert per shop every 24 hours, so customers keep wanting them.
- Stopping: the button stops that shop; a customer replying `STOP` stops every
  shop. Nobody is messaged again unless they tick the box on a new purchase.
- A customer who replies to an alert ("in size 42?") is told this number
  can't answer and given each shop's own WhatsApp link, instead of the sign-up
  chat.
- Needs `PAYOUT` set (the button opens the shop page) and Pro.
- Setup: `npm run templates` submits `new_stock` as a **Marketing** template
  (its URL button needs an https `PUBLIC_URL`); once approved, set
  `WHATSAPP_NEW_STOCK_TEMPLATE=new_stock`. Meta charges per marketing message,
  more than utility ones; `stock_alerts` records each alert and how many it
  reached.

### Promise reminders

When a customer promises to pay (`PROMISE Kwame friday`), the owner gets a
message at 09:00 three days before, the day before and on the day, with
**[Remind Kwame]** (a ready-to-send reminder with a pay link on Pro) and
**[Who owes me]**. Each nudge goes once (claimed per day); a new promise date
starts them again; a customer who has paid up is skipped and their promise
cleared. Outside WhatsApp's 24h window they go as the `promise_due` template
(`WHATSAPP_PROMISE_TEMPLATE`). Free for every seller.

### What needs attention (exceptions)

Every report that runs up to today (`REPORT`, `REPORT MONTH`, the automatic
summaries) starts with a **NEEDS ATTENTION** block, at most 5 lines
(`EXCEPTIONS` shows them all):

- a customer who **promised to pay** (`PROMISE Kwame friday`) by a day that has
  passed and still owes;
- **credit older than 14 days** (repayments clear the oldest debts first, so
  the age is that of the oldest purchase not yet covered);
- a **cash count** (`CLOSE`) that was short or over in the last 7 days;
- **deliveries** still pending after a day;
- **supplier bills** unpaid for over 30 days.

When there's nothing: *✅ Nothing needs attention*. `OWED` lists debts oldest
first with their age (`Kwame - GHS 120.00 · 18 days`), and `REMIND` mentions
the promised day. The thresholds are constants in `src/reports/exceptions.ts`.

### Plans and billing

- **Free, for good:** recording sales, expenses and debts, reports, `OWED`,
  reminders (without a pay link), receipts, `UNDO`, and `EXPORT`. Export is
  free on purpose: a seller can always take their records with them.
- **Pro:** `LINK`, `SHOP`, `STATEMENT`, automatic `SUMMARY` reports, and a pay
  link inside `REMIND`. A Free seller who tries one gets a short "that's
  part of Pro" reply with a **See Pro plans** button.
- New shops get **14 days of Pro free**. Three days before it ends they get
  their own numbers (sales recorded, money owed to them, money collected by
  link) with **Keep Pro** / **Stay on Free**. If they do nothing they move
  to Free; nothing is deleted.
- **Prices** come from `PLAN_PRICE_GHS` (the monthly price, GHS 50 to start):
  a week is 30% of it (GHS 15), 3 months 2.8× (GHS 140). `PLAN` shows them;
  `SUBSCRIBE WEEK | MONTH | QUARTER` sends a pay link (MoMo or card). The
  money goes to the platform's own Paystack account. Paying early loses
  nothing: time is added from the later of today or the end of what they have.
- **A seller's first payment locks their monthly price**, so founding sellers
  keep GHS 50 when `PLAN_PRICE_GHS` goes up. To end a founding price after its
  year, update `plan_price` for that business by hand.
- **Card auto-renew is never on by default.** On the Pro checkout page the
  *person paying* can tick "save my card so Pro can renew automatically";
  that choice travels with their own Paystack payment, so nobody else's tick
  counts. The seller then turns it on with `AUTORENEW ON`, which shows the
  card and email to be charged and asks them to confirm it's theirs.
  `AUTORENEW OFF` stops it. Each Pro period is charged at most once; if the
  charge fails, nothing is taken and the seller gets a pay link.
- Reminders go out at 10:00: three days before Pro ends (one day for a weekly
  plan) and on the day. Sellers with auto-renew on aren't reminded.
- **Public pages:** `/plans` compares Free and Pro; `/check` is a 1-minute,
  7-question check that estimates what's owed to the shop and what may never
  come back (5–15%, as Ghanaian shopkeepers report), then shows the fixes that
  match. It runs in the browser and stores nothing.
- Leave `PLAN_PRICE_GHS` empty to switch billing off: everyone gets every
  feature and there's no trial countdown.
- A one-off setup fee (loading a seller's products, prices and existing debts)
  is handled by hand for now; there's no command for it.

### When things are saved, and the public forms

- **A sale is recorded only when Paystack confirms the payment succeeded**:
  its signed webhook, or a direct verify call when the customer returns,
  must say `success` with the exact amount in GHS. Tapping Pay, leaving
  Paystack's page, or a failed or abandoned payment records nothing.
- The shop page's **Continue saves nothing**: it shows the slip priced from
  the shop's list. The order is saved when the customer taps **Pay** (priced
  again then), with their details.
- Tapping Pay again within 10 minutes with the same details reuses the
  checkout already open, so repeated taps don't start new Paystack
  transactions. The same shop-page order from the same phone within 10
  minutes reuses its order, and if it was already paid, shows the receipt
  instead of charging twice.
- A last-resort limit of 60 form submits per minute per internet address
  (set high: many customers on Ghana's mobile networks share one address).
  Behind Render or another proxy, set `TRUST_PROXY=1`.
- Unfinished checkouts older than 30 days are deleted daily; debt links stay.

### Double payments and refund cases

Handled the way payment platforms do: Shop Ledger settles it, not the seller.
Both payments are confirmed by Paystack, so nothing needs reporting or proving.

- **Every confirmed payment is logged** (`payments`) with Paystack's full
  answer; the log also makes each payment count once however often it's
  reported.
- **A second payment for an order already paid opens a case** (`R-7K2D9P`)
  with a time-stamped history (`case_events`). **The seller isn't told**
  while it's open, and the second payment never becomes a sale.
- **The customer decides.** The page they return to says *You've already
  paid for this order* with the case number: **Refund my second payment
  now**, or **I meant to buy it twice** (recorded as a second order; the
  seller gets a normal new-order alert). No answer within 48 hours means a
  refund. They can follow it at `/help` (case or receipt number + the phone
  they paid with); a missed double payment can be claimed with its
  reference, which is checked with Paystack.
- **Shop Ledger refunds the whole second payment** through Paystack, from its
  own balance. Then the seller is told: *Duplicate payment refunded… your
  share will be deducted from your next online payments. No action is
  needed.* A failed refund (e.g. too little Paystack balance) goes to staff.
- **Recovery:** on the seller's next link and shop payments, Shop Ledger's
  share of the split is larger by what's still owed (never more than the
  sale), until it's recovered; the customer pays the same. Each deduction
  is recorded in the seller's books as an expense and shown on the payment
  alert. `CASES` shows what's left. A seller can't delete their account
  while anything is owed; staff can `STAFF PAUSE` one.
- **Only the customer can keep it as a second order:** that needs the
  case's private link (shown only on the page they return to) or the second
  payment's reference (on their Paystack receipt; sellers never see
  references). Every wrong guess counts; ten lock references out for that
  case; each attempt is logged with its address and browser. Payment
  references carry 128 random bits, and the return page is limited to 30
  visits a minute per address. Refunding needs no proof: the money can only
  go back where it came from.
- **Staff** (`STAFF_WHATSAPP`): `STAFF CASES`, `STAFF CASE`, `STAFF REFUND`
  (refund now), `STAFF RESOLVE` (e.g. after refunding in the dashboard),
  `STAFF PAUSE`/`UNPAUSE`. Keep a float in the Paystack balance for refunds.
- A plan paid twice adds a second month.

### Safety and stability

- **Payment safety net:** every 5 minutes, any checkout opened 5 minutes to
  24 hours ago and still unpaid is checked with Paystack directly. If the
  customer did pay but both the webhook and their return to our page were
  missed, the sale is recorded then, with the same checks and only once.
- **Any checkout of a link counts:** if a customer opens a checkout, goes
  back and changes their details (a new checkout), then approves the first
  MoMo prompt, that payment is still found through the link code inside its
  reference and recorded. If both checkouts end up paid, only one sale is
  recorded and a refund case opens (see "Double payments and refund cases").
  Sellers never need a Paystack account: `PAYOUT` creates a subaccount under
  yours.
- **Payments that don't match:** if Paystack confirms a payment that matches
  no link, or not the link's amount, nothing is recorded and staff
  (`STAFF_WHATSAPP`) get a WhatsApp alert with the amount and reference, once.
- **WhatsApp retries:** a message that fails for a reason that may pass (Meta
  down, a timeout, a 429 or 5xx) is saved and retried after 1, 5, 15, 60, 180
  and 360 minutes, then given up and logged. Rejections that won't change
  (other 4xx, e.g. outside the 24h window) aren't retried.
- **Per-phone limit:** at most 30 messages a minute and 300 an hour per
  number. The first one over gets a polite notice that it wasn't recorded;
  the rest of that window is skipped without replies.
- **Online order cap:** one shop order or `LINK` can be up to
  `MAX_ONLINE_ORDER_GHS` (default GHS 20,000); product names up to 80
  characters and size names up to 40.
- **Time limits:** calls to Paystack and WhatsApp give up after 15 seconds
  (30 for file uploads) instead of keeping anyone waiting.
- **The chat simulator only runs locally:** `DEV_CHAT=on` is ignored when
  `NODE_ENV=production` or `PUBLIC_URL` is a public address, so a forgotten
  setting can neither expose `/dev` nor silence WhatsApp on a live server.
- **Protective headers** on every response: no framing by other sites,
  no type sniffing, a strict referrer policy, and HSTS over https.
- **Crashes and restarts:** unexpected errors are logged; an uncaught
  exception exits so the host restarts a clean process. On SIGTERM (deploys)
  the server stops taking new work, lets work in progress finish for a few
  seconds, then closes the database.
- Indexes back the per-customer and per-supplier sums (debts, payables).
- `npm audit` shows no known vulnerabilities in the dependencies.

### Deleting an account, support, link previews

- `DELETE ACCOUNT` explains what will be deleted, offers `EXPORT ALL` first,
  and sends a **[Yes, delete everything]** button that works once, for 10
  minutes (a forwarded or old message can't delete anything). Confirming
  deletes the shop and every record in it at once: every table hangs off
  `businesses` with `ON DELETE CASCADE`.
- `SUPPORT` gives the number of a person to talk to. Set `SUPPORT_WHATSAPP`
  (a number someone answers, not the bot's) and `SUPPORT_EMAIL`; they also
  appear in the home page footer and on the legal pages.
- Links shared on WhatsApp, Facebook or Instagram show a preview: the home
  page, each shop page ("Order jollof, kelewele and waakye…") and each payment
  link ("GHS 103.00 for 2 × jollof…"), all with the card image
  `public/og.png` (1200×630). Previews need `PUBLIC_URL` to be the real https
  address.

### Privacy Policy and Terms

`/privacy` and `/terms` are linked from the home page footer, every payment
slip and shop page, and the bot's first sign-up message. They describe what
the code does with data, so update them (`src/web/legal.ts`, with its
`LAST_UPDATED` date) whenever that changes. Set `LEGAL_NAME`,
`BUSINESS_ADDRESS` and `SUPPORT_EMAIL` to show your registered business
details; empty ones are left out. They are drafts: have a lawyer in Ghana
review them before launch.

### Messages outside the 24-hour window

WhatsApp lets the bot send normal messages only within 24 hours of the owner's
last message. The bot remembers when each owner last wrote: inside the window,
alerts (payment received, new order, summaries, plan reminders) go as normal
messages with the full details; outside it, they go as one of three approved
**templates** with a button that brings the details. See setup step 4.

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
  **[Undo] [Today's report]** buttons (sales add **[Receipt]** when there's
  room; deliveries: **[Mark delivered] [Undo]**). The Undo button removes that
  exact record, even from an old message.
- **Nothing is ever deleted.** UNDO and EDIT mark the record void (when, and
  whether it was undone or replaced); reports, debts, stock checks and
  receipts ignore void records, and `EXPORT ALL` lists them with the day they
  were undone, so there's always a trail for disputes. A test fails if a new
  query forgets to skip void records.
- `UNDO` asks what to fix (sales, expenses, payments, stock, supplier bills,
  payments to suppliers, deliveries, or "my last record"), lists the latest 10
  of that type, and the one you tap shows **[Remove it] [Change it] [Keep it]**.
  Shortcuts: `UNDO SALES`, `UNDO SHOW SALE 12`, `UNDO LAST`. Removing puts
  stock back. **Change it** shows the record as you typed it, ready to correct.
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
- `EXPORT` sends an **Excel workbook** (.xlsx; opens in Excel, Google Sheets
  and WPS) with three sheets: **Summary** (the period's figures), **Transactions**
  (date, time, type, ref, details, customer/supplier, payment, amount; frozen
  header, filters, a live SUM total) and **Who owes you** (name, phone, amount,
  days waiting). Amounts are real numbers formatted as money. Text is never
  stored as a formula, so customer-typed names can't run as one. Defaults to
  this month; `EXPORT ALL` is everything ever recorded, undone records included
  with an "Undone on" column. Free on every plan: a seller can always take
  their records with them. Built without a spreadsheet library (`xlsx.ts`).
- `RECEIPT 231` sends a **one-page PDF receipt** to forward to the customer:
  shop name, items, total, how it was paid. Items paid together through a link
  or the shop page come out as one receipt with the payment reference.
  Payment alerts carry a **[Send receipt]** button.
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

### 4. WhatsApp templates (one-time)

To reach an owner who hasn't messaged the bot in the last 24 hours, Meta
requires an **approved message template**. Shop Ledger uses three, all
*Utility*, each with one quick-reply button:

| Name | Body | Button | Env var |
|---|---|---|---|
| `summary_ready` | Your {{1}} is ready. Tap below to see it. | View summary | `WHATSAPP_SUMMARY_TEMPLATE` |
| `payment_received` | Payment received: {{1}} paid {{2}} for {{3}}. It is already recorded in your Shop Ledger. | Today's report | `WHATSAPP_PAYMENT_TEMPLATE` |
| `plan_update` | Shop Ledger plan update: your plan is {{1}}. Tap below to see your plan or renew it. | My plan | `WHATSAPP_PLAN_TEMPLATE` |

Submit all three at once (needs `WHATSAPP_TOKEN` and
`WHATSAPP_BUSINESS_ACCOUNT_ID` in `.env`):

```bash
npm run templates
```

Approval usually takes minutes to a day (WhatsApp Manager → Message
templates). Once approved, set each env var to the template's name. Until
then those messages go as plain text, which only reaches owners who messaged
the bot in the last 24 hours. The wording lives in `src/whatsapp/notify.ts`.

Also set `WHATSAPP_BOT_NUMBER` (the bot's number, digits only) for the home
page's **Start free on WhatsApp** button.

### 5. Deploy

Any Node host works (Render, Railway, Fly.io):

- Build command: `npm install && npm run build` · Start command: `npm start`
- Set the same environment variables as your `.env`.
- Run `npm run migrate` once against the production database.
- Point Meta's callback URL at the deployed `/webhook` URL instead of ngrok.

## Trying everything yourself

### Automatic checks

`npm test` (no database needed) and `npx tsc --noEmit`. Run both before every commit;
GitHub runs them too on every push (`.github/workflows/test.yml`).

### The chat simulator: every command, no WhatsApp needed

1. In `.env`: a `DATABASE_URL` you can mess up (a separate Neon/Supabase
   database, or a local Postgres), `DEV_CHAT=on`, `PLAN_PRICE_GHS=50`, and
   your Paystack **test** key.
2. `npm run migrate`, then `npm run dev`.
3. Open <http://localhost:3000/dev>. Type as the phone number at the top; change
   it to be a different shop. Buttons are clickable, files download.

Nothing is sent to WhatsApp while `DEV_CHAT=on`; payment alerts and reminders
appear in the simulator chat instead. The buttons above the chat save waiting:
**Age records 15 days** (overdue debts, broken promises, stale deliveries),
**End trial**, **Silent 2 days** (the next alert goes as a template),
**Delete this shop** (to try sign-up again). Never set `DEV_CHAT` on a server
other people can reach.

### Checklist

Work down it once per release; each line is what to send and what should happen.

| Area | Send / do | Expect |
|---|---|---|
| Sign-up | `hi`, then `sold 2 jollof`, then `Mama Akos Kitchen` | asks the name, refuses the command as a name, then welcome (14 days of Pro, evening report at 8pm) + 3 buttons |
| Greeting and typos | `hi`, `esport` | a greeting with the menu; "Did you mean EXPORT?" with a Yes button |
| Prices | `PRICE jollof small 30, medium 40, large 50`, `PRICE kelewele 10` | prices listed with an example |
| Stock | `STOCK ADD 20 jollof` | 20 in stock (counting starts fresh: earlier uncounted sales don't eat into it) |
| Sale | `sold 2 large jollof to Ama for 100 momo` | Sale #, stock 18, [Undo] [Receipt] [Today's report] |
| Sale, no separators, new names | `sold 3 kelewele to Kwame credit` | Kwame now owes |
| Size question | `sold 2 jollof` | a button per size |
| Typos | `sold 1 jolof` | "Did you mean jollof?" |
| Receipt | tap **Receipt** | one-page PDF |
| Expense / bill | `e 80 gas`, `OWE Mama Ngozi 500 \| flour`, `PAID TO Mama Ngozi 200`, `OWING` | totals add up |
| Debts | `PAID Kwame 10`, `OWED`, `PROMISE Kwame friday`, `REMIND Kwame 0551234567` | oldest first with age; reminder mentions the promise and a pay link |
| Mistakes | `UNDO`, pick **Sales**, tap one, **Change it** / **Remove it** | the list of your latest records; Change shows the record as typed; removed records leave reports and stock goes back; `EXPORT ALL` still lists them as undone |
| Deliveries | `DELIVERY \| Esi \| Osu \| 0241234567 \| 40`, tap **Mark delivered** | pending count changes |
| Cash check | `CLOSE`, then `CLOSE 500` | should-have vs counted, short/over |
| Exceptions | **Age records 15 days**, then `X` and `REPORT` | "Needs your attention" at the top |
| Promise reminders | `PROMISE Kwame tomorrow` (or set a date 3 days ahead) | a nudge at 09:00 with [Remind Kwame]; none once Kwame has paid |
| Reports | `REPORT`, `REPORT LAST MONTH`, `STATEMENT`, `EXPORT`, `EXPORT ALL` | aligned money table and who owes you (names, phones); PDF statement with figure boxes; Excel workbook with Summary, Transactions and Who owes you sheets |
| Twi names | a customer or product with ɛ or ɔ, then `RECEIPT` / `STATEMENT` | the letters print correctly in the PDFs |
| Auto summaries | `SUMMARY`, `SUMMARY DAILY ON 9pm`, `SUMMARY OFF` | the 8pm daily report is on for a new shop; OFF works on every plan |
| Payout | `PAYOUT MTN 0551234567` (Paystack test mode accepts test numbers) | name check, [Yes, pay me here] |
| Payment link | `LINK 2 large jollof`, open the link, pay with Paystack's test MoMo or card (4084 0840 8408 4081, CVV 408, any future date, PIN 0000, OTP 123456) | slip with fee; after paying: PAID receipt page, "✅ … paid" in the simulator with [Send receipt], sale + stock recorded |
| Debt link | the link inside `REMIND Kwame` | paying it clears Kwame in `OWED` |
| Shop page | `SHOP`, open it, pick items, add a delivery note, pay | menu grouped by product, "Your order" fills in live; "New order!" with the note; one sale per item |
| Shop page, worst case | `/dev/shop` and the switch at the bottom (Demo / Worst case / Empty / One / 40 items), on a phone and with large text | nothing scrolls sideways, prices never split, the quantity buttons drop under long names |
| Plan | `PLAN`, **End trial**, `sold 1 kelewele`, `LINK 2 jollof`, `EXPORT`, `SUBSCRIBE WEEK`, pay the link by card with "save it" ticked, `AUTORENEW ON` | recording and EXPORT still work on Free; LINK asks for Pro; after paying, Pro until next week and an offer to auto-renew; AUTORENEW ON shows the card and asks to confirm |
| Trial end | a shop whose trial ends in 3 days (set `trial_ends_at`), after 10:00 | their own numbers with [Keep Pro] [Stay on Free] |
| Templates | **Silent 2 days**, then pay another link | the alert shows as `(template payment_received)` if `WHATSAPP_PAYMENT_TEMPLATE` is set, plain text if not |
| Web pages | `/`, `/plans`, `/check`, `/s/<shop>`, `/p/<code>` on a phone (same Wi-Fi: `http://<your PC's IP>:3000`) and in dark mode | readable, buttons reachable, nothing cut off; no tap flash or stuck hover; the quiz result names your trade |
| Limits | send 31 messages within a minute from one number; a shop order over GHS 20,000 | one "faster than I can keep up" notice, the rest skipped; the order is refused with a clear message |

Paystack's webhook can't reach `localhost`, but you don't need it to test: the
payment is confirmed when the browser comes back from Paystack. To test the
webhook too, run `ngrok http 3000`, put the ngrok URL in `PUBLIC_URL` and in
Paystack's dashboard webhook setting.

### On real WhatsApp

With `DEV_CHAT` off and Meta set up (setup step 2), message the bot from your
phone and repeat the checklist. Meta's test number can message up to 5
numbers you add in the developer console, enough for you and a few sellers.

## Tests

```bash
npm test
```

Runs the parsing, date/period, webhook signature, WhatsApp payload, PDF,
payment page, debt aging and exceptions, billing, shop page, Excel export and
receipt checks, plus a scan that every query skips undone records. None of
them need a database.

## Project structure

```text
src/
  server.ts                 — Express app entry point; starts the scheduler
  web/
    landing.ts              — the home page: what it does, pricing, Start on WhatsApp
    devchat.ts              — the chat simulator at /dev (DEV_CHAT=on, your computer only)
    legal.ts                — the Privacy Policy (/privacy) and Terms of Service (/terms)
    headers.ts              — protective HTTP headers on every response
public/                     — files served as-is: og.png (link preview), favicon.svg/.ico,
                              apple-touch-icon.png, site.webmanifest, brand/ (the
                              symbol as SVG and PNG, app and home-screen icons)
  billing/
    plan.ts                 — trial / paid / expired, price locking, what stays open when expired
  db/
    schema.sql              — table definitions
    migrate.ts              — applies schema.sql to DATABASE_URL
    pool.ts                 — Postgres pool + one transaction per command
    businesses.ts           — business lookup/registration
    customers.ts, products.ts — lookups and create-if-new helpers
    credit.ts               — what customers owe you and what you owe suppliers, and for how long
    promises.ts             — PROMISE dates
  payments/
    paystack.ts             — Paystack API calls and webhook signature check
    links.ts                — payment links (item, debt, shop order, plan); records a confirmed payment exactly once
    pages.ts, routes.ts     — the payment slip, shop page and receipt; the /paystack/webhook route
    shop.ts                 — the shop page routes (/s/<slug>, /s/<slug>/pay)
    limit.ts                — the per-address limit on the public forms
    cases.ts                — refund cases for double payments: customer choice, refund, recovery
  whatsapp/
    client.ts               — sends replies, buttons, documents and templates
    notify.ts               — alerts to owners: normal message in the 24h window, template outside it
    create-templates.ts     — npm run templates: submits the templates to Meta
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
                              report (REPORT/STATEMENT), summary, promise,
                              exceptions, plan (PLAN/SUBSCRIBE), shop, receipt
  reports/
    summary.ts              — report totals and transaction lists for any date range
    exceptions.ts           — the NEEDS ATTENTION rules
    statement-pdf.ts        — the PDF statement
    export.ts               — EXPORT as an Excel workbook
    xlsx.ts                 — a small .xlsx writer (zip of XML parts, no library)
    receipt-pdf.ts          — the customer receipt PDF
    scheduler.ts            — automatic summaries, plan reminders, pruning old message ids
test/                       — npm test
```

## Not built yet

- **Real profit:** cost prices per product, so reports show profit, not just
  sales minus expenses.
- **Staff access:** employees recording sales from their own numbers, with
  reports for the owner only.
- **Order lifecycle:** linking deliveries to sales, confirming manual MoMo
  payments (paste the SMS), delivery proof photos.
- **Natural language / voice notes** ("I sold 3 sobolo for 45 cedis") — worth
  adding once real usage shows what owners actually type.
