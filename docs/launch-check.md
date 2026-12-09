# Launch check

Checked on 9 Dec 2026, before real payments. ✅ is in the code and tested; ☐ is a setting to make on the server.

## Checked in the code

- ✅ **WhatsApp webhook**: every POST must carry Meta's signature (HMAC of the raw body with `WHATSAPP_APP_SECRET`); without the secret set, all POSTs are refused.
- ✅ **Paystack webhook**: signature checked; a payment is recorded only after asking Paystack to verify it, and only if the currency is GHS and the amount matches the link plus its fee to the pesewa. A mismatch is logged and the owner is told; no sale is recorded.
- ✅ **Paid twice / reported twice**: the link row is locked while a payment is handled, so a repeated webhook finds it already done. A second, different payment for a paid order opens a refund case.
- ✅ **Prices**: the shop page sends only quantities; prices come from the database at checkout, so a changed form can't change what a customer pays.
- ✅ **Database queries**: all values are passed as parameters. The few queries built from strings join fixed text from the code only.
- ✅ **Who is who**: a shop is identified by the WhatsApp number in Meta's signed message, never by anything a visitor types.
- ✅ **Test chat (/dev)**: switched off on any public address or with `NODE_ENV=production`, whatever `DEV_CHAT` says.
- ✅ **Abuse**: public forms limited to 60 submits a minute per address, the payment return page to 30; new-stock alerts once a day per shop, to people who ticked the box, with one-tap stop.
- ✅ **Photos**: only from a shop's own number, images only, 2 MB at most, served with `nosniff`.
- ✅ **Headers**: no framing of our pages (stops a fake site wrapping the pay page), `nosniff`, HSTS over https, no `X-Powered-By`.
- ✅ **Undone records**: a test fails if any query reads sales, expenses or stock without skipping undone rows, or deletes them.
- ✅ **Dependencies**: `npm audit` finds 0 known vulnerabilities (4 runtime packages).
- ✅ **Error alerts (new)**: every logged error also goes to `ALERT_WEBHOOK_URL` (Discord or Slack), at most once per 15 minutes per error and 5 per 10 minutes overall.

## To set on the server

- ☐ `NODE_ENV=production` and `PUBLIC_URL=https://…` (turns the test chat off for good).
- ☐ `DEV_CHAT` not set.
- ☐ `WHATSAPP_APP_SECRET` set (from the Meta app's Basic settings).
- ☐ `TRUST_PROXY=1` on Render, so the rate limits count visitors and not Render's proxy.
- ☐ `ALERT_WEBHOOK_URL`: make a Discord server just for alerts, add a webhook, paste its URL. Turn on Discord notifications on your phone.
- ☐ Paystack live secret key only on the server, never in the repo or a chat; test keys stay on your laptop.
- ☐ Database backups on (Supabase and Neon have daily backups on paid plans; on free plans, schedule a `pg_dump`).
- ☐ Any key that has ever been pasted into a chat, an email or a screenshot: make a new one and delete the old.
