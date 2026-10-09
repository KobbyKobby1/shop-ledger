// The customer-facing payment pages. Designed as a market chit: the breakdown
// sits on a paper slip with a torn edge, and a paid link comes back as the same
// slip with an ink "Paid" stamp. Plain HTML + CSS, no scripts or web fonts, so
// it loads fast on a budget phone and on slow data. Every value that came from
// a vendor or customer is escaped before it goes into the page.

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const layout = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --ink: #1e2a55;        /* indigo dye: all text */
    --ink-soft: #5a6488;   /* secondary text */
    --paper: #ffffff;      /* the slip */
    --ground: #e8ebf3;     /* page behind the slip */
    --rule: #c9cee0;       /* dashed tear lines, input borders */
    --gold: #c9890a;       /* kente gold: underlines the total, nothing else */
    --stamp: #16794a;      /* paid */
    --error: #b42318;
    --button: #1e2a55;
    --button-text: #ffffff;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #e6e9f5; --ink-soft: #a3abc8; --paper: #1b2140; --ground: #10142a;
      --rule: #39416a; --gold: #e3a52a; --stamp: #4cc488; --error: #ff8a80;
      --button: #e6e9f5; --button-text: #10142a;
    }
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0; min-height: 100vh; background: var(--ground); color: var(--ink);
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-variant-numeric: tabular-nums;
  }
  main { max-width: 26rem; margin: 0 auto; padding: 2rem 1rem 3rem; }

  .shop { margin: 0 0 1.25rem; }
  .shop h1 { font-size: 1.375rem; line-height: 1.25; margin: 0; letter-spacing: -0.01em; }
  .shop p { margin: 0.125rem 0 0; color: var(--ink-soft); font-size: 0.9375rem; }

  /* The slip: paper with a torn zig-zag foot. */
  .slip {
    position: relative; background: var(--paper); padding: 1.25rem 1.25rem 1.5rem;
    border-radius: 0.5rem 0.5rem 0 0; margin-bottom: 2.25rem;
    filter: drop-shadow(0 1px 1px rgba(30, 42, 85, 0.12));
  }
  .slip::after {
    content: ""; position: absolute; left: 0; right: 0; bottom: -0.75rem; height: 0.75rem;
    background:
      linear-gradient(135deg, var(--paper) 0.375rem, transparent 0) 0 0 / 0.75rem 0.75rem repeat-x,
      linear-gradient(225deg, var(--paper) 0.375rem, transparent 0) 0 0 / 0.75rem 0.75rem repeat-x;
  }
  .line { display: flex; justify-content: space-between; gap: 1rem; align-items: baseline; }
  .line + .line { margin-top: 0.5rem; }
  .line .what { min-width: 0; overflow-wrap: anywhere; }
  .line .amt { white-space: nowrap; text-align: right; }
  .each { display: block; color: var(--ink-soft); font-size: 0.875rem; }
  .tear { border: 0; border-top: 1px dashed var(--rule); margin: 1rem 0; }
  .sub { color: var(--ink-soft); font-size: 0.9375rem; }
  .total { margin-top: 0.875rem; font-weight: 700; }
  .total .what { font-size: 1rem; }
  .total .amt {
    font-size: 1.75rem; line-height: 1.1; letter-spacing: -0.02em;
    padding-bottom: 0.125rem; border-bottom: 3px solid var(--gold);
  }

  form h2 { font-size: 1rem; margin: 0 0 0.25rem; }
  form .why { margin: 0 0 1rem; color: var(--ink-soft); font-size: 0.9375rem; }
  label { display: block; font-size: 0.9375rem; font-weight: 600; margin: 0.875rem 0 0.375rem; }
  label .opt { font-weight: 400; color: var(--ink-soft); }
  input {
    width: 100%; padding: 0.75rem 0.875rem; font: inherit; color: var(--ink);
    background: var(--paper); border: 1px solid var(--rule); border-radius: 0.5rem;
  }
  input:focus-visible, button:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }
  .error { color: var(--error); font-size: 0.9375rem; margin: 1rem 0 0; }
  button {
    width: 100%; margin-top: 1.5rem; padding: 0.9375rem 1rem; font: inherit; font-size: 1.0625rem; font-weight: 700;
    color: var(--button-text); background: var(--button); border: 0; border-radius: 0.5rem; cursor: pointer;
  }
  button:active { transform: translateY(1px); }
  .fine { margin: 1rem 0 0; color: var(--ink-soft); font-size: 0.8125rem; line-height: 1.45; }

  /* Paid: the same slip with an ink stamp in its own band at the top, clear of the amounts. */
  .slip.paid { padding-top: 4.25rem; }
  .stamp {
    position: absolute; top: 1.125rem; right: 1.25rem; padding: 0.25rem 0.75rem;
    color: var(--stamp); border: 3px solid var(--stamp); border-radius: 0.375rem;
    font-size: 1.375rem; font-weight: 800; letter-spacing: 0.06em; transform: rotate(-9deg);
    opacity: 0.88;
  }
  @media (prefers-reduced-motion: no-preference) {
    .stamp { animation: press 420ms cubic-bezier(.2, .9, .3, 1.3) both; }
    @keyframes press { from { transform: rotate(-9deg) scale(1.9); opacity: 0; } to { transform: rotate(-9deg) scale(1); opacity: 0.88; } }
  }
  .meta { margin: 1rem 0 0; color: var(--ink-soft); font-size: 0.875rem; }
  .meta div + div { margin-top: 0.125rem; }
  .notice { background: var(--paper); border-radius: 0.5rem; padding: 1.25rem; }
  .notice h1 { font-size: 1.25rem; margin: 0 0 0.375rem; }
  .notice p { margin: 0; color: var(--ink-soft); }
</style></head><body><main>${body}</main></body></html>`;

/** What the customer is paying for, as the slip shows it. */
export interface Bill {
  shop: string;
  /** Item lines, e.g. "2 × jollof (large)" with "GHS 50.00 each", or what's owed. */
  lines: { what: string; each?: string; amount: number }[];
  subtotal: number; // goes to the shop
  fee: number; // service fee
}

const slip = (b: Bill, stamp = false) => {
  const v = escapeHtml;
  const items = b.lines
    .map(
      (l) =>
        `<div class="line"><span class="what">${v(l.what)}${l.each ? `<span class="each">${v(l.each)}</span>` : ''}</span><span class="amt">${money(l.amount)}</span></div>`
    )
    .join('');
  return `<section class="slip${stamp ? ' paid' : ''}" aria-label="${stamp ? 'What you paid for' : 'What you’re paying for'}">${stamp ? '<span class="stamp">PAID</span>' : ''}
    ${items}
    <hr class="tear">
    <div class="line sub"><span class="what">Goes to ${v(b.shop)}</span><span class="amt">${money(b.subtotal)}</span></div>
    <div class="line sub"><span class="what">Service fee</span><span class="amt">${money(b.fee)}</span></div>
    <div class="line total"><span class="what">Total</span><span class="amt">${money(b.subtotal + b.fee)}</span></div>
  </section>`;
};

export function payPage(p: {
  code: string;
  bill: Bill;
  name?: string;
  phone?: string;
  email?: string;
  error?: string;
}): string {
  const v = (s?: string) => escapeHtml(s ?? '');
  const total = p.bill.subtotal + p.bill.fee;
  return layout(`Pay ${p.bill.shop}`, `
  <header class="shop"><h1>${v(p.bill.shop)}</h1><p>Payment request</p></header>
  ${slip(p.bill)}
  <form method="post" action="/p/${v(p.code)}" novalidate>
    <h2>Your details</h2>
    <p class="why">So ${v(p.bill.shop)} knows who paid and can send your receipt.</p>
    <label for="name">Name</label>
    <input id="name" name="name" autocomplete="name" required maxlength="80" value="${v(p.name)}">
    <label for="phone">Phone number</label>
    <input id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" placeholder="055 123 4567" value="${v(p.phone)}">
    <label for="email">Email <span class="opt">(optional)</span></label>
    <input id="email" name="email" type="email" autocomplete="email" inputmode="email" maxlength="120" value="${v(p.email)}">
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <button type="submit">Pay ${money(total)}</button>
  </form>
  <p class="fine">You'll pay with Mobile Money or card on Paystack's secure page. Your name and number are shared with ${v(p.bill.shop)} only.</p>`);
}

/** The slip again, stamped Paid: the customer's receipt. */
export function receiptPage(p: { bill: Bill; payer: string | null; paidAt: Date | null; reference: string }): string {
  const v = escapeHtml;
  const when = p.paidAt
    ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(p.paidAt)
    : null;
  return layout(`Paid ${p.bill.shop}`, `
  <header class="shop"><h1>${v(p.bill.shop)}</h1><p>Receipt</p></header>
  ${slip(p.bill, true)}
  <div class="meta">
    ${p.payer ? `<div>Paid by ${v(p.payer)}</div>` : ''}
    ${when ? `<div>${v(when)}</div>` : ''}
    <div>Reference ${v(p.reference)}</div>
  </div>
  <p class="fine">${v(p.bill.shop)} has been told. Keep this page as your receipt.</p>`);
}

export function messagePage(heading: string, text: string): string {
  return layout(heading, `<section class="notice"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(text)}</p></section>`);
}
