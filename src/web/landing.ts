import { listPrice } from '../billing/plan';
import { escapeHtml } from '../payments/pages';

// The public home page: what Shop Ledger does, what it costs, and one button
// that opens WhatsApp. WhatsApp itself proves the seller's number, so there's
// no password or form: the bot asks for the shop's name and they're in.
// Same paper-and-indigo look as the payment pages; no scripts or web fonts.

/** wa.me link to the bot with a first message typed in, or null if the number isn't set. */
export function startLink(): string | null {
  const number = (process.env.WHATSAPP_BOT_NUMBER ?? '').replace(/\D/g, '');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent('Hi Shop Ledger, I want to start')}` : null;
}

const money = (n: number) => `GHS ${Number.isInteger(n) ? n : n.toFixed(2)}`;

export function landingPage(): string {
  const start = startLink();
  const price = listPrice();
  const fee = parseFloat(process.env.PLATFORM_FEE_PERCENT ?? '3');
  const cta = (label: string, cls = 'btn') =>
    start
      ? `<a class="${cls}" href="${escapeHtml(start)}" rel="noopener">${label}</a>`
      : `<span class="${cls} off" aria-disabled="true">Opening soon</span>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shop Ledger: your shop's books in WhatsApp</title>
<meta name="description" content="Record sales by chat, track who owes you, and get paid by MoMo with every payment recorded automatically. 14 days free.">
<style>
  :root {
    --ink: #1e2a55; --ink-soft: #55608a; --paper: #ffffff; --ground: #eef0f6; --rule: #d3d7e6;
    --gold: #c9890a; --stamp: #16794a; --btn: #1e2a55; --btn-text: #ffffff;
    --bubble-me: #dcf3e3; --bubble-bot: #ffffff; --chat: #e9e3d8;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #e6e9f5; --ink-soft: #a3abc8; --paper: #1b2140; --ground: #10142a; --rule: #333b63;
      --gold: #e3a52a; --stamp: #4cc488; --btn: #e6e9f5; --btn-text: #10142a;
      --bubble-me: #1f4a35; --bubble-bot: #232a4f; --chat: #161b36;
    }
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
  body {
    margin: 0; background: var(--ground); color: var(--ink);
    font: 17px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  }
  a { color: inherit; }
  .wrap { max-width: 68rem; margin: 0 auto; padding: 0 1rem; }
  header.top { display: flex; align-items: center; justify-content: space-between; padding: 1rem 0; }
  .mark { font-weight: 800; font-size: 1.125rem; letter-spacing: -0.01em; text-decoration: none; }
  .mark span { border-bottom: 3px solid var(--gold); }
  .btn {
    display: inline-block; padding: 0.875rem 1.375rem; border-radius: 0.5rem; font-weight: 700; text-decoration: none;
    background: var(--btn); color: var(--btn-text); text-align: center;
  }
  .btn.small { padding: 0.5rem 0.875rem; font-size: 0.9375rem; }
  .btn.off { opacity: 0.55; }
  .btn:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }

  .hero { display: grid; gap: 2.5rem; padding: 2rem 0 3.5rem; align-items: center; }
  @media (min-width: 52rem) { .hero { grid-template-columns: 1.1fr 0.9fr; padding: 4rem 0 5rem; } }
  h1 { font-size: clamp(2.125rem, 6vw, 3.5rem); line-height: 1.05; letter-spacing: -0.03em; margin: 0 0 1rem; }
  h1 em { font-style: normal; box-shadow: inset 0 -0.18em 0 var(--gold); }
  .lede { font-size: 1.1875rem; color: var(--ink-soft); margin: 0 0 1.75rem; max-width: 34rem; }
  .under { margin: 0.75rem 0 0; color: var(--ink-soft); font-size: 0.9375rem; }

  /* A WhatsApp chat, drawn in CSS: what using it actually looks like. */
  .chat {
    background: var(--chat); border-radius: 1.25rem; padding: 1rem; display: flex; flex-direction: column; gap: 0.625rem;
    box-shadow: 0 1px 2px rgba(30, 42, 85, 0.12), 0 12px 32px rgba(30, 42, 85, 0.12); max-width: 26rem; justify-self: center; width: 100%;
    font-size: 0.9375rem; line-height: 1.4;
  }
  .msg { max-width: 85%; padding: 0.5rem 0.75rem; border-radius: 0.75rem; white-space: pre-line; }
  .me { align-self: flex-end; background: var(--bubble-me); border-top-right-radius: 0.25rem; }
  .bot { align-self: flex-start; background: var(--bubble-bot); border-top-left-radius: 0.25rem; }
  .bot b { font-weight: 700; }
  .chips { display: flex; gap: 0.375rem; flex-wrap: wrap; margin-top: 0.5rem; }
  .chips span { border: 1px solid var(--rule); border-radius: 1rem; padding: 0.125rem 0.625rem; font-size: 0.8125rem; color: var(--ink-soft); }
  .paid { color: var(--stamp); font-weight: 700; }

  section.band { padding: 3.5rem 0; }
  section.band.paper { background: var(--paper); }
  h2 { font-size: clamp(1.625rem, 4vw, 2.25rem); line-height: 1.15; letter-spacing: -0.02em; margin: 0 0 0.5rem; }
  .sub { color: var(--ink-soft); margin: 0 0 2rem; max-width: 40rem; }

  .steps { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.25rem; counter-reset: s; }
  @media (min-width: 52rem) { .steps { grid-template-columns: repeat(3, 1fr); } }
  .steps li { counter-increment: s; padding-top: 0.25rem; }
  .steps li::before {
    content: counter(s); display: inline-grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%;
    background: var(--btn); color: var(--btn-text); font-weight: 800; margin-bottom: 0.625rem;
  }
  .steps h3, .grid h3 { margin: 0 0 0.25rem; font-size: 1.0625rem; }
  .steps p, .grid p { margin: 0; color: var(--ink-soft); }
  code { font: 0.9em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--ground); padding: 0.0625rem 0.3125rem; border-radius: 0.25rem; }
  .paper code { background: var(--ground); }

  .grid { display: grid; gap: 1.75rem 2rem; }
  @media (min-width: 40rem) { .grid { grid-template-columns: repeat(2, 1fr); } }
  @media (min-width: 60rem) { .grid { grid-template-columns: repeat(3, 1fr); } }
  .grid > div { border-top: 2px solid var(--ink); padding-top: 0.875rem; }

  .price { display: grid; gap: 1.5rem; }
  @media (min-width: 52rem) { .price { grid-template-columns: 1fr 1fr; align-items: start; } }
  .card { background: var(--paper); border-radius: 0.75rem; padding: 1.5rem; border: 1px solid var(--rule); }
  .amount { font-size: 2.75rem; font-weight: 800; letter-spacing: -0.03em; line-height: 1; }
  .amount small { font-size: 1rem; font-weight: 600; color: var(--ink-soft); letter-spacing: 0; }
  .tag { display: inline-block; font-size: 0.8125rem; font-weight: 700; color: var(--gold); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 0.5rem; }
  .card ul { padding-left: 1.125rem; margin: 1rem 0 1.5rem; }
  .card li + li { margin-top: 0.25rem; }
  .card .btn { width: 100%; }

  details { border-top: 1px solid var(--rule); padding: 1rem 0; }
  details:last-of-type { border-bottom: 1px solid var(--rule); }
  summary { cursor: pointer; font-weight: 700; }
  details p { margin: 0.5rem 0 0; color: var(--ink-soft); }
  footer { padding: 2.5rem 0 3rem; color: var(--ink-soft); font-size: 0.9375rem; }
  .end { text-align: center; }
  .end .btn { margin-top: 0.5rem; }
</style></head><body>
<div class="wrap">
  <header class="top">
    <a class="mark" href="/"><span>Shop</span> Ledger</a>
    ${cta('Start free', 'btn small')}
  </header>

  <main>
    <section class="hero">
      <div>
        <h1>Your shop's books, kept in <em>WhatsApp</em>.</h1>
        <p class="lede">Type what you sold the way you'd tell a friend. Shop Ledger records it, keeps track of who owes you, and lets customers pay by MoMo, with every payment written down for you.</p>
        ${cta('Start free on WhatsApp')}
        <p class="under">${price !== null ? '14 days free. ' : ''}No app to download. No forms.</p>
      </div>
      <div class="chat" aria-label="Example chat with Shop Ledger">
        <div class="msg me">sold 3 jollof to Kwame credit</div>
        <div class="msg bot"><b>Sale #231 recorded</b>
Amount: GHS 90.00
Customer: Kwame
Kwame now owes: GHS 90.00<div class="chips"><span>Undo</span><span>Today's report</span></div></div>
        <div class="msg me">REMIND Kwame</div>
        <div class="msg bot">Tap to send Kwame a polite reminder with a MoMo pay link 👇</div>
        <div class="msg bot"><span class="paid">✅ Kwame paid GHS 90.00</span> (MoMo). Payment recorded. All paid up.</div>
      </div>
    </section>
  </main>
</div>

<section class="band paper">
  <div class="wrap">
    <h2>Three steps, all in the chat</h2>
    <p class="sub">If you can send a WhatsApp message, you can keep proper records.</p>
    <ol class="steps">
      <li><h3>Say hi and name your shop</h3><p>Tap Start, send the message, tell the bot your shop's name. That's your account.</p></li>
      <li><h3>Type sales as they happen</h3><p><code>sold 2 jollof to Ama credit</code>. It learns your prices, products and customers as you go.</p></li>
      <li><h3>Get paid and see where you stand</h3><p>Send customers a pay link or your shop page. Ask <code>REPORT</code> any time for today, this month or any dates.</p></li>
    </ol>
  </div>
</section>

<section class="band">
  <div class="wrap">
    <h2>What it does for you</h2>
    <p class="sub">The things that usually get lost between the chat, the MoMo SMS and the exercise book.</p>
    <div class="grid">
      <div><h3>Who owes you, and for how long</h3><p>Credit sales add up per customer, oldest first. One tap sends a polite reminder with a pay link.</p></div>
      <div><h3>MoMo payments that record themselves</h3><p>Customers pay by MoMo or card through your link. The sale, the stock and their number are saved before you've even looked.</p></div>
      <div><h3>Your own shop page</h3><p>Everything you sell, with prices, on one link for your status or Instagram bio. Customers order and pay; you get their address.</p></div>
      <div><h3>End-of-day cash check</h3><p>Count the cash and MoMo, send <code>CLOSE 820</code>, and see straight away if anything is short.</p></div>
      <div><h3>Reports and statements</h3><p>Today, this week, last month or any dates. A PDF statement of every transaction when you need one.</p></div>
      <div><h3>What needs attention</h3><p>Overdue debts, broken promises to pay, a short till, deliveries still waiting, all at the top of your report.</p></div>
    </div>
  </div>
</section>

<section class="band paper" id="pricing">
  <div class="wrap">
    <h2>Simple pricing</h2>
    <p class="sub">Try everything free for 14 days. Pay monthly by MoMo after that; stop whenever you like.</p>
    <div class="price">
      <div class="card">
        <span class="tag">Founding sellers</span>
        <div class="amount">${price !== null ? money(price) : 'Free'} ${price !== null ? '<small>/ month</small>' : '<small>while we launch</small>'}</div>
        <ul>
          <li>Everything included: records, debts, reminders, reports, statements</li>
          <li>Payment links and your shop page</li>
          <li>Your price is kept for a year</li>
          <li>Stop paying and you can still read and export your records</li>
        </ul>
        ${cta('Start your free trial')}
      </div>
      <div>
        <h3>When customers pay online</h3>
        <p class="sub" style="margin-bottom:1rem">You get your full price. The customer pays a ${fee}% service fee on top, shown clearly before they pay. Cash and your own MoMo sales cost nothing extra.</p>
        <h3>Want help setting up?</h3>
        <p class="sub">We can load your products, prices and the debts you're already owed, so you start with a complete book. Just ask in the chat.</p>
      </div>
    </div>
  </div>
</section>

<section class="band">
  <div class="wrap">
    <h2>Questions</h2>
    <details><summary>Do I need to install anything?</summary><p>No. It all happens in the WhatsApp you already use, on any phone.</p></details>
    <details><summary>Who can see my records?</summary><p>Only you, from your own WhatsApp number. Customers only see the payment page for what they're buying.</p></details>
    <details><summary>Where does customers' money go?</summary><p>Straight to your own MoMo or bank account, through Paystack. Shop Ledger never holds your money.</p></details>
    <details><summary>What if I stop paying?</summary><p>Your records stay. You can still see reports, statements and who owes you; only recording new things waits until you renew.</p></details>
    <details><summary>I made a mistake. Can I fix it?</summary><p>Yes. Tap Undo under any record, or send EDIT with the right details.</p></details>
  </div>
</section>

<section class="band paper end">
  <div class="wrap">
    <h2>Start keeping proper books today</h2>
    <p class="sub" style="margin-left:auto;margin-right:auto">It takes one message.</p>
    ${cta('Start free on WhatsApp')}
  </div>
</section>

<div class="wrap"><footer>Shop Ledger · Made for shops and sellers in Ghana · Payments by Paystack</footer></div>
</body></html>`;
}
