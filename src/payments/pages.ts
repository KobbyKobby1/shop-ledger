// The customer-facing payment pages. Designed as a market chit: the breakdown
// sits on a paper slip with a torn edge, and a paid link comes back as the same
// slip with an ink "Paid" stamp. Plain HTML + CSS, no scripts or web fonts, so
// it loads fast on a budget phone and on slow data (the shop page adds a few
// lines of script for the running total; it works without them). Every value that came from
// a vendor or customer is escaped before it goes into the page.

/** The public address pages are served from (an ngrok URL in development). */
export const publicUrl = () => (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, '');

/**
 * Link-preview tags (Open Graph), so a link shared on WhatsApp, Facebook or
 * Instagram shows a title, a line of text and the Shop Ledger card image
 * instead of a bare URL. The image must be an absolute URL to a PNG/JPG.
 */
export function previewTags(p: { title: string; description: string; path: string }): string {
  const v = escapeHtml;
  const base = publicUrl();
  return `<meta property="og:type" content="website">
<meta property="og:site_name" content="Shop Ledger">
<meta property="og:title" content="${v(p.title)}">
<meta property="og:description" content="${v(p.description)}">
<meta property="og:url" content="${v(base + p.path)}">
<meta property="og:image" content="${v(base)}/og.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Shop Ledger: your shop's books, kept in WhatsApp">
<meta name="twitter:card" content="summary_large_image">
<meta name="description" content="${v(p.description)}">`;
}

/** Browser-tab, home-screen and manifest tags, the same on every page. */
export const iconTags = () => `<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#121E42">`;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const layout = (title: string, body: string, head = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${iconTags()}
<title>${escapeHtml(title)}</title>
${head}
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
  label.check { display: flex; gap: 0.625rem; align-items: flex-start; font-weight: 400; font-size: 0.875rem; line-height: 1.45; color: var(--ink-soft); margin-top: 1rem; }
  label.check input { width: 1.125rem; height: 1.125rem; margin: 0.15rem 0 0; flex: none; accent-color: var(--accent, #059669); }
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
  .fine a { color: inherit; }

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
  .deliver { margin-top: 0.75rem; color: var(--ink-soft); font-size: 0.9375rem; overflow-wrap: anywhere; }

  /* The shop page: one row per price, a quantity stepper on each. */
  .menu { list-style: none; margin: 0; padding: 0; }
  .item { display: flex; align-items: center; gap: 0.75rem; padding: 0.875rem 0; }
  .item + .item { border-top: 1px dashed var(--rule); }
  .item .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .item .name b { display: block; font-weight: 600; }
  .item .name span { color: var(--ink-soft); font-size: 0.9375rem; }
  .item.out { opacity: 0.55; }
  .step { display: flex; align-items: center; border: 1px solid var(--rule); border-radius: 0.5rem; overflow: hidden; flex: none; }
  .step button {
    width: 2.75rem; height: 2.75rem; margin: 0; padding: 0; border-radius: 0; font-size: 1.25rem; font-weight: 600;
    background: transparent; color: var(--ink);
  }
  .step input {
    width: 2.5rem; height: 2.75rem; padding: 0; border: 0; border-radius: 0; text-align: center; font-weight: 700;
    -moz-appearance: textfield; appearance: textfield;
  }
  .step input::-webkit-inner-spin-button, .step input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .soldout { flex: none; font-size: 0.875rem; color: var(--ink-soft); }
  textarea {
    width: 100%; padding: 0.75rem 0.875rem; font: inherit; color: var(--ink); resize: vertical; min-height: 4.5rem;
    background: var(--paper); border: 1px solid var(--rule); border-radius: 0.5rem;
  }
  textarea:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }
  .bar {
    position: sticky; bottom: 0; margin: 1.5rem -1rem 0; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom));
    background: var(--ground);
  }
  .bar button { margin-top: 0; }
  .bar button[disabled] { opacity: 0.5; cursor: not-allowed; }
  .hint { margin: 0.5rem 0 0; text-align: center; color: var(--ink-soft); font-size: 0.8125rem; }
  .hint a { color: inherit; }
  .again { display: block; margin-top: 1.25rem; padding: 0.875rem 1rem; text-align: center; font-weight: 700;
    color: var(--ink); border: 1px solid var(--rule); border-radius: 0.5rem; text-decoration: none; }
  .case { background: var(--paper); border-radius: 0.5rem; padding: 1.25rem; margin-bottom: 1.25rem; }
  .case h2 { font-size: 1.125rem; margin: 0 0 0.5rem; }
  .case p { margin: 0.5rem 0 0; color: var(--ink-soft); }
  .case .code { font-size: 0.875rem; letter-spacing: 0.04em; color: var(--ink-soft); }
  .case dl { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 1rem; margin: 1rem 0 0; font-size: 0.9375rem; }
  .case dt { color: var(--ink-soft); } .case dd { margin: 0; text-align: right; }
  .ok { color: var(--stamp); font-weight: 700; }
  .actions form + form { margin-top: 0.75rem; }
  .actions button { margin-top: 0; }
  .actions label { margin-top: 0; }
  .actions input { margin-bottom: 0.75rem; }
  button.quiet { background: transparent; color: var(--ink); border: 1px solid var(--rule); }
  .by { display: flex; align-items: center; justify-content: center; gap: 0.375rem; margin: 2.5rem 0 0;
    color: var(--ink-soft); font-size: 0.8125rem; font-weight: 600; text-decoration: none; }
  .by img { width: 1.125rem; height: 1.125rem; display: block; }
</style></head><body><main>${body}<a class="by" href="/"><picture><source srcset="/brand/symbol-dark.svg" media="(prefers-color-scheme: dark)"><img src="/brand/symbol-colour.svg" alt="" width="18" height="18"></picture>Shop Ledger</a></main></body></html>`;

/** What the customer is paying for, as the slip shows it. */
export interface Bill {
  shop: string;
  /** Item lines, e.g. "2 × jollof (large)" with "GHS 50.00 each", or what's owed. */
  lines: { what: string; each?: string; amount: number }[];
  subtotal: number; // goes to the shop
  fee: number; // service fee
  note?: string; // storefront orders: where to deliver
  heading?: string; // under the shop name; default "Payment request"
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
    ${b.note ? `<div class="deliver">Deliver to: ${v(b.note)}</div>` : ''}
    <hr class="tear">
    ${b.fee > 0 ? `<div class="line sub"><span class="what">Goes to ${v(b.shop)}</span><span class="amt">${money(b.subtotal)}</span></div>
    <div class="line sub"><span class="what">Service fee</span><span class="amt">${money(b.fee)}</span></div>` : ''}
    <div class="line total"><span class="what">Total</span><span class="amt">${money(b.subtotal + b.fee)}</span></div>
  </section>`;
};

export function payPage(p: {
  /** Where the form posts: /p/<code> for a link, /s/<shop>/pay for a shop-page order. */
  action: string;
  /** Carried through the form unchanged (a shop-page order's quantities and note). */
  hidden?: Record<string, string>;
  bill: Bill;
  name?: string;
  phone?: string;
  email?: string;
  error?: string;
  /** Paying for Pro: offer to save the card for auto-renew (unticked by default). */
  saveCard?: { checked: boolean };
}): string {
  const v = (s?: string) => escapeHtml(s ?? '');
  const total = p.bill.subtotal + p.bill.fee;
  return layout(`Pay ${p.bill.shop}`, `
  <header class="shop"><h1>${v(p.bill.shop)}</h1><p>${v(p.bill.heading ?? 'Payment request')}</p></header>
  ${slip(p.bill)}
  <form method="post" action="${v(p.action)}" novalidate>
    ${Object.entries(p.hidden ?? {}).map(([k, val]) => `<input type="hidden" name="${v(k)}" value="${v(val)}">`).join('')}
    <h2>Your details</h2>
    <p class="why">So ${v(p.bill.shop)} knows who paid and can send your receipt.</p>
    <label for="name">Name</label>
    <input id="name" name="name" autocomplete="name" required maxlength="80" value="${v(p.name)}">
    <label for="phone">Phone number</label>
    <input id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" placeholder="055 123 4567" value="${v(p.phone)}">
    <label for="email">Email <span class="opt">(optional)</span></label>
    <input id="email" name="email" type="email" autocomplete="email" inputmode="email" maxlength="120" value="${v(p.email)}">
    ${p.saveCard ? `<label class="check"><input type="checkbox" name="save_card"${p.saveCard.checked ? ' checked' : ''}> If I pay by card, save it so Pro can renew automatically. It's only charged if auto-renew is switched on, and it can be switched off any time.</label>` : ''}
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <button type="submit">Pay ${money(total)}</button>
  </form>
  <p class="fine">You'll pay with Mobile Money or card on Paystack's secure page. Your name and number are shared with ${v(p.bill.shop)} only. By paying you agree to the <a href="/terms">Terms</a>; see how we handle your details in the <a href="/privacy">Privacy Policy</a>.</p>`, previewTags({ title: `Pay ${p.bill.shop}`, description: `${money(total)} for ${p.bill.lines.map((l) => l.what).join(', ')}. Pay by Mobile Money or card.`, path: p.action }));
}

/** The slip again, stamped Paid: the customer's receipt. */
export function receiptPage(p: { bill: Bill; payer: string | null; paidAt: Date | null; reference: string; orderAgain?: string }): string {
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
  ${p.orderAgain ? `<a class="again" href="${v(p.orderAgain)}">Order again from ${v(p.bill.shop)}</a>` : ''}
  <p class="fine">${v(p.bill.shop)} has been told. Keep this page as your receipt. Charged twice or another problem? <a href="/help?q=${v(p.reference)}">Get help with this payment</a>.</p>`);
}

export function messagePage(heading: string, text: string): string {
  return layout(heading, `<section class="notice"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(text)}</p></section>`);
}

/** One thing on the shop page: a product at one of its prices. */
export interface ShopItem {
  key: string; // form field name, "q<price id>"
  name: string;
  label: string | null;
  price: number;
  soldOut: boolean;
}

/**
 * The seller's shop page: everything they sell at each price, a quantity on
 * each row, a running total, then Continue to the payment slip. Prices are
 * shown for the customer's benefit only; the server prices the order itself.
 */
export function shopPage(p: { shop: string; slug: string; items: ShopItem[]; quantities?: Record<string, number>; note?: string; error?: string }): string {
  const v = escapeHtml;
  const rows = p.items
    .map((i) => {
      const q = p.quantities?.[i.key] ?? 0;
      const label = `${i.name}${i.label ? `, ${i.label}` : ''}`;
      return `<li class="item${i.soldOut ? ' out' : ''}">
      <div class="name"><b>${v(i.name)}</b><span>${i.label ? `${v(i.label)} · ` : ''}${money(i.price)}</span></div>
      ${
        i.soldOut
          ? '<span class="soldout">Sold out</span>'
          : `<div class="step"><button type="button" data-d="-1" aria-label="One less ${v(label)}">−</button><input name="${v(i.key)}" type="number" inputmode="numeric" min="0" max="99" value="${q}" data-price="${i.price}" aria-label="How many ${v(label)}"><button type="button" data-d="1" aria-label="One more ${v(label)}">+</button></div>`
      }
    </li>`;
    })
    .join('');
  const body = p.items.length
    ? `<form method="post" action="/s/${v(p.slug)}" novalidate>
    <section class="slip" aria-label="Menu"><ul class="menu">${rows}</ul></section>
    <label for="note">Delivery address or note <span class="opt">(optional)</span></label>
    <textarea id="note" name="note" maxlength="200" placeholder="e.g. East Legon, near the Shell station">${v(p.note ?? '')}</textarea>
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <div class="bar"><button type="submit" id="go">Continue</button><p class="hint">You'll see the full price before paying. <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p></div>
  </form>
  <script>
  (function () {
    var form = document.querySelector('form'), go = document.getElementById('go');
    var money = function (n) { return 'GHS ' + n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    function total() {
      var sum = 0, count = 0;
      form.querySelectorAll('input[data-price]').forEach(function (el) {
        var q = Math.max(0, Math.min(99, parseInt(el.value, 10) || 0));
        sum += q * parseFloat(el.dataset.price); count += q;
      });
      go.textContent = count ? 'Continue · ' + money(Math.round(sum * 100) / 100) : 'Pick something to order';
      go.disabled = !count;
    }
    form.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-d]'); if (!b) return;
      var el = b.parentNode.querySelector('input');
      el.value = Math.max(0, Math.min(99, (parseInt(el.value, 10) || 0) + parseInt(b.dataset.d, 10)));
      total();
    });
    form.addEventListener('input', total);
    total();
  })();
  </script>`
    : `<section class="notice"><p>Nothing on sale here right now. Check back soon.</p></section>`;
  return layout(`${p.shop}`, `
  <header class="shop"><h1>${v(p.shop)}</h1><p>Order and pay with Mobile Money or card</p></header>
  ${body}`, previewTags({ title: p.shop, description: shopBlurb(p.items), path: `/s/${p.slug}` }));
}

/** "Order jollof, kelewele and waakye. Pay by MoMo or card." for the shop's link preview. */
function shopBlurb(items: ShopItem[]): string {
  const names = [...new Set(items.filter((i) => !i.soldOut).map((i) => i.name))];
  if (!names.length) return 'Order online and pay by Mobile Money or card.';
  const list = names.length <= 3 ? names.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${names.slice(0, 3).join(', ')} and more`;
  return `Order ${list}. Pay by Mobile Money or card.`;
}

const money2 = (n: number) => `GHS ${n.toFixed(2)}`;
const dayText = (d: Date | null) =>
  d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '';

/** /help: find a case or a payment with a case/receipt number and the phone used to pay. */
export function helpPage(p: { q?: string; phone?: string; error?: string }): string {
  const v = (x?: string) => escapeHtml(x ?? '');
  return layout('Help with a payment', `
  <header class="shop"><h1>Help with a payment</h1><p>Shop Ledger</p></header>
  <section class="notice"><p>Charged twice, or a refund you're waiting for? Enter the case or receipt number from your receipt or payment message, and the phone number you paid with.</p></section>
  <form method="post" action="/help" novalidate>
    <label for="q">Case or receipt number</label>
    <input id="q" name="q" required maxlength="40" placeholder="R-7K2D9P or the code from your receipt" value="${v(p.q)}">
    <label for="phone">Phone number you paid with</label>
    <input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="20" placeholder="055 123 4567" value="${v(p.phone)}">
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <button type="submit">Find my payment</button>
  </form>`);
}

/** A customer's view of a refund case: where it stands and what they can do. */
export function caseCustomerPage(p: {
  code: string; shop: string; status: string; total: number; channel: string | null;
  refundDueAt: Date | null; refundedAt: Date | null; resolvedAt: Date | null;
  phone: string; message?: string; justPaid?: boolean;
  /** The case's private token, when the visitor has proven they are the customer. */
  token?: string;
  /** The private link to show the customer (right after paying). */
  privateUrl?: string;
}): string {
  const v = escapeHtml;
  const hidden = `<input type="hidden" name="case" value="${v(p.code)}"><input type="hidden" name="phone" value="${v(p.phone)}">${p.token ? `<input type="hidden" name="t" value="${v(p.token)}">` : ''}`;
  // Keeping it means no refund, so it needs proof only the customer has; without
  // the private token, the second payment's reference (on their Paystack receipt).
  const proof = p.token
    ? ''
    : `<label>Reference of your second payment <span class="opt">(on your Paystack receipt, starts with SL-)</span><input name="ref" required maxlength="80" placeholder="SL-..."></label>`;
  const act = (action: string, label: string, quiet = false, needsProof = false) =>
    `<form method="post" action="/help/case">${hidden}<input type="hidden" name="action" value="${action}">${needsProof ? proof : ''}<button type="submit"${quiet ? ' class="quiet"' : ''}>${label}</button></form>`;
  const where = p.channel === 'Card' ? 'your card' : p.channel === 'MoMo' ? 'your Mobile Money account' : 'the account you paid with';
  let heading = 'Your refund case';
  let what = '';
  let actions = '';
  if (p.status === 'awaiting_customer' || p.status === 'awaiting_vendor') {
    heading = p.justPaid ? 'You’ve already paid for this order' : 'You paid twice for this order';
    what = `Your second payment of <b>${money2(p.total)}</b> will be refunded to ${where}${p.refundDueAt ? ` automatically on ${dayText(p.refundDueAt)}` : ''}. Want it sooner, or did you mean to buy twice?`;
    actions = act('refund', 'Refund my second payment now') + act('keep', 'I meant to buy it twice: keep it as a second order', true, true);
  } else if (p.status === 'refunding') {
    heading = 'Refund in progress';
    what = `Your second payment of <b>${money2(p.total)}</b> is being refunded to ${where}.`;
  } else if (p.status === 'refunded' || p.status === 'resolved') {
    heading = 'Refunded';
    what = `<span class="ok">Your second payment of ${money2(p.total)} was refunded</span> on ${dayText(p.refundedAt ?? p.resolvedAt)} to ${where}. Mobile Money refunds usually arrive within a day; card refunds can take up to 10 working days, depending on your bank.`;
  } else if (p.status === 'kept') {
    heading = 'Kept as a second order';
    what = `<span class="ok">Kept as a second order</span> on ${dayText(p.resolvedAt)}. No refund is due, and ${v(p.shop)} has been told.`;
  } else {
    what = `Shop Ledger staff are handling your refund personally. You don't need to do anything; we'll contact you on this number if we need you.`;
  }
  return layout(`Case ${p.code}`, `
  <header class="shop"><h1>${heading}</h1><p>${v(p.shop)}</p></header>
  <section class="case" aria-live="polite">
    <div class="code">CASE ${v(p.code)}${p.justPaid ? ' · keep this number' : ''}</div>
    <p>${what}</p>
    ${p.message ? `<p class="ok" role="status">${v(p.message)}</p>` : ''}
  </section>
  <div class="actions">${actions}</div>
  ${p.privateUrl ? `<p class="fine"><b>Save your private case link:</b> <a href="${v(p.privateUrl)}">${v(p.privateUrl)}</a>. Don't share it: it lets you manage this case.</p>` : ''}
  <p class="fine">Follow this case any time at <a href="/help?q=${v(p.code)}">/help</a> with case ${v(p.code)} and your phone number.</p>`);
}

/** /help for an order with no case: the payment we have, and a way to report a second one. */
export function orderHelpPage(p: { code: string; shop: string; total: number; paidAt: Date | null; reference: string | null; phone: string; paid: boolean; error?: string }): string {
  const v = escapeHtml;
  return layout('Help with a payment', `
  <header class="shop"><h1>Your payment</h1><p>${v(p.shop)}</p></header>
  <section class="case">
    <div class="code">RECEIPT ${v(p.code)}</div>
    <h2>${p.paid ? `We have one payment of ${money2(p.total)} for this order.` : 'This order hasn’t been paid yet.'}</h2>
    ${p.paid ? `<p>Paid on ${dayText(p.paidAt)}${p.reference ? `, reference ${v(p.reference)}` : ''}.</p>` : ''}
  </section>
  ${p.paid ? `<form method="post" action="/help/claim" novalidate>
    <input type="hidden" name="code" value="${v(p.code)}"><input type="hidden" name="phone" value="${v(p.phone)}">
    <h2>Charged twice?</h2>
    <p class="why">Enter the reference from your second payment message or receipt (it starts with SL-). We check it with Paystack straight away.</p>
    <label for="ref">Payment reference</label>
    <input id="ref" name="ref" required maxlength="40" placeholder="SL-...">
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <button type="submit">Check this payment</button>
  </form>` : ''}`);
}
