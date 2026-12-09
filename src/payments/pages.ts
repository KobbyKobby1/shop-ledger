// The customer-facing pages: checkout, receipt, shop page and help. A light,
// plain look: white cards on a pale ground, the shop's name up top, a slim
// Shop Ledger bar above it. No web fonts or scripts needed (the shop page adds
// a few lines for the live order; it works without them), so it loads fast on
// a budget phone. Every value that came from a vendor or customer is escaped.

/** The public address pages are served from (an ngrok URL in development). */
export const publicUrl = () => (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, '');

/**
 * Link-preview tags (Open Graph), so a link shared on WhatsApp, Facebook or
 * Instagram shows a title, a line of text and the Shop Ledger card image
 * instead of a bare URL. The image must be an absolute URL to a PNG/JPG.
 */
export function previewTags(p: { title: string; description: string; path: string; image?: string }): string {
  const v = escapeHtml;
  const base = publicUrl();
  // A shop link shows one of its own product photos when it has one: a picture
  // of what's for sale gets more taps on a WhatsApp status than our card.
  const image = p.image
    ? `<meta property="og:image" content="${v(base + p.image)}">
<meta property="og:image:alt" content="${v(p.title)}">`
    : `<meta property="og:image" content="${v(base)}/og.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Shop Ledger: your shop's books, right in your chats">`;
  return `<meta property="og:type" content="website">
<meta property="og:site_name" content="Shop Ledger">
<meta property="og:title" content="${v(p.title)}">
<meta property="og:description" content="${v(p.description)}">
<meta property="og:url" content="${v(base + p.path)}">
${image}
<meta name="twitter:card" content="summary_large_image">
<meta name="description" content="${v(p.description)}">`;
}

/**
 * Browser-tab, home-screen and manifest tags, the same on every page. The
 * theme colour tints the phone's status bar: match it to the top of the page,
 * one per colour scheme (default: the indigo of the marketing pages).
 */
export const iconTags = (theme: { light: string; dark?: string } = { light: '#121E42' }) => `<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
${
  theme.dark
    ? `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${theme.light}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${theme.dark}">`
    : `<meta name="theme-color" content="${theme.light}">`
}`;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const LOCK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const TICK = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/**
 * Every customer page: a slim top bar (the Shop Ledger mark, "Secure
 * payment"), then the page. `wide` pages (checkout, shop) get two columns on
 * a computer and one on a phone.
 */
const layout = (title: string, body: string, head = '', wide = false) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
${iconTags({ light: '#ffffff', dark: '#1b2140' })}
<title>${escapeHtml(title)}</title>
${head}
<style>
  :root {
    --ink: #121e42;        /* text */
    --ink-soft: #5b6478;   /* secondary text */
    --paper: #ffffff;      /* cards */
    --ground: #f5f6f8;     /* page */
    --rule: #e3e6ee;       /* borders, dividers */
    --accent: #059669;     /* the pay button, ticks */
    --accent-d: #047857;
    --accent-l: #e9f7f1;
    --stamp: #047857;      /* paid */
    --error: #b42318;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #e6e9f5; --ink-soft: #a3abc8; --paper: #1b2140; --ground: #10142a;
      --rule: #2e3660; --accent: #10b981; --accent-d: #34d399; --accent-l: #123a33; --stamp: #4cc488; --error: #ff8a80;
    }
  }
  * { box-sizing: border-box; }
  /* Phones: no grey flash on tap (each control has its own :active instead). */
  html { -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0; min-height: 100vh; min-height: 100dvh; background: var(--ground); color: var(--ink);
    font: 16px/1.5 Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; }

  .top { background: var(--paper); border-bottom: 1px solid var(--rule); }
  .top { padding-top: env(safe-area-inset-top); }
  .top div { max-width: ${wide ? '60rem' : '32rem'}; margin: 0 auto; padding: 0.75rem max(1rem, env(safe-area-inset-right)) 0.75rem max(1rem, env(safe-area-inset-left)); display: flex; align-items: center; justify-content: space-between; gap: 0.25rem 1rem; flex-wrap: wrap; }
  .brand { display: flex; align-items: center; gap: 0.5rem; text-decoration: none; font-weight: 700; font-size: 0.9375rem; letter-spacing: -0.01em; }
  .brand img { width: 1.5rem; height: 1.5rem; display: block; }
  .brand .led { color: var(--accent); }
  .secure { display: flex; align-items: center; gap: 0.375rem; color: var(--ink-soft); font-size: 0.8125rem; font-weight: 600; }

  main { max-width: ${wide ? '60rem' : '32rem'}; margin: 0 auto; padding: 1.75rem max(1rem, env(safe-area-inset-right)) calc(3rem + env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left)); }
  .shop { margin: 0 0 1.5rem; display: flex; align-items: center; gap: 0.875rem; }
  .avatar { width: 3rem; height: 3rem; flex: none; border-radius: 0.875rem; background: var(--ink); color: #fff; display: grid; place-items: center; font-weight: 800; font-size: 1.25rem; }
  .shop h1 { font-size: 1.5rem; line-height: 1.2; margin: 0; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  .shop p { margin: 0.125rem 0 0; color: var(--ink-soft); font-size: 0.9375rem; }

  .card { background: var(--paper); border: 1px solid var(--rule); border-radius: 1rem; padding: min(1.5rem, 6vw); }
  .card + .card { margin-top: 1rem; }
  .split > .card + .card { margin-top: 0; }
  .card h2 { font-size: 1.0625rem; margin: 0 0 0.25rem; letter-spacing: -0.01em; }

  /* Checkout and shop: details or menu on the left, the order on the right. */
  .split { display: grid; gap: 1rem; align-items: start; }
  .split > * { min-width: 0; } /* a card never grows wider than the screen */
  .split .summary { order: -1; }
  .split.menu-first .summary { order: 0; } /* the shop: pick first, then the order */
  @media (min-width: 48rem) {
    .split { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 1.5rem; }
    .split .summary { order: 0; position: sticky; top: 1.5rem; }
  }

  /* The order summary. */
  /* An amount that can't fit beside its item moves under it, right-aligned; amounts are never cut. */
  .line { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1rem; align-items: baseline; }
  .line + .line { margin-top: 0.625rem; }
  .line .what { min-width: 0; overflow-wrap: anywhere; }
  .line .amt { white-space: nowrap; text-align: right; margin-left: auto; }
  .each { display: block; color: var(--ink-soft); font-size: 0.875rem; }
  .rule { border: 0; border-top: 1px solid var(--rule); margin: 1rem 0; }
  .sub { color: var(--ink-soft); font-size: 0.9375rem; }
  .total { font-weight: 700; flex-wrap: wrap; row-gap: 0.25rem; }
  .total .what { flex: none; }
  .total .amt { margin-left: auto; font-size: min(1.625rem, 8vw); line-height: 1.1; letter-spacing: -0.02em; }
  .ways { margin: 1rem 0 0; padding-top: 1rem; border-top: 1px solid var(--rule); color: var(--ink-soft); font-size: 0.8125rem; display: flex; flex-wrap: wrap; gap: 0.375rem; }
  .ways span { padding: 0.1875rem 0.5rem; border: 1px solid var(--rule); border-radius: 0.375rem; font-weight: 600; }
  .deliver { margin-top: 0.75rem; color: var(--ink-soft); font-size: 0.9375rem; overflow-wrap: anywhere; }

  /* Forms. */
  .why { margin: 0 0 0.75rem; color: var(--ink-soft); font-size: 0.9375rem; }
  label { display: block; font-size: 0.875rem; font-weight: 600; margin: 1rem 0 0.375rem; }
  label .opt { font-weight: 400; color: var(--ink-soft); }
  label.check { display: flex; gap: 0.625rem; align-items: flex-start; font-weight: 400; font-size: 0.875rem; line-height: 1.45; color: var(--ink-soft); margin-top: 1.125rem; }
  label.check input { width: 1.125rem; height: 1.125rem; margin: 0.15rem 0 0; flex: none; accent-color: var(--accent); }
  input, textarea {
    width: 100%; padding: 0.75rem 0.875rem; font: inherit; color: var(--ink);
    background: var(--paper); border: 1px solid var(--rule); border-radius: 0.625rem;
  }
  textarea { resize: vertical; min-height: 4.5rem; }
  input:focus, textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-l); }
  button:focus-visible, a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .error { color: var(--error); font-size: 0.9375rem; margin: 1rem 0 0; }
  button, .button {
    display: flex; align-items: center; justify-content: center; gap: 0.5rem;
    width: 100%; margin-top: 1.5rem; padding: 0.9375rem 1rem; font: inherit; font-size: 1.0625rem; font-weight: 700;
    color: #fff; background: var(--accent); border: 0; border-radius: 0.75rem; cursor: pointer; text-decoration: none;
  }
  /* Controls: fire on tap without the double-tap-zoom wait; a long press doesn't select their label. */
  button, .button, a { touch-action: manipulation; }
  button, .button { -webkit-user-select: none; user-select: none; transition: transform 100ms ease-out, background-color 100ms ease-out; }
  button:active, .button:active { transform: scale(0.98); background: var(--accent-d); }
  button[disabled] { opacity: 0.45; cursor: not-allowed; }
  button.quiet, .button.quiet { background: transparent; color: var(--ink); border: 1px solid var(--rule); }
  button.quiet:active, .button.quiet:active { background: var(--ground); }
  /* Hover only where there is a mouse: on a phone a tapped button would stay "hovered". */
  @media (hover: hover) and (pointer: fine) {
    button:hover, .button:hover { background: var(--accent-d); }
    button.quiet:hover, .button.quiet:hover { background: transparent; border-color: var(--ink-soft); }
    .step button:active { background: var(--ground); transform: none; }
  }
  .fine { margin: 1rem 0 0; color: var(--ink-soft); font-size: 0.8125rem; line-height: 1.5; }

  /* Receipt. */
  .paidhead { text-align: center; padding-bottom: 0.25rem; }
  .paidhead .tick { width: 3.25rem; height: 3.25rem; margin: 0 auto 0.75rem; border-radius: 50%; background: var(--accent-l); color: var(--stamp); display: grid; place-items: center; }
  .paidhead h1 { font-size: 1.375rem; margin: 0; letter-spacing: -0.02em; }
  .paidhead .big { font-size: 2rem; font-weight: 800; letter-spacing: -0.03em; margin: 0.25rem 0 0; color: var(--ink); }
  .paidhead p { margin: 0.25rem 0 0; color: var(--ink-soft); }
  .meta { display: grid; grid-template-columns: auto 1fr; gap: 0.375rem 1rem; margin: 0; font-size: 0.9375rem; }
  .meta dt { color: var(--ink-soft); } .meta dd { margin: 0; text-align: right; overflow-wrap: anywhere; }

  .notice h1 { font-size: 1.25rem; margin: 0 0 0.375rem; }
  .notice p { margin: 0; color: var(--ink-soft); }

  /* The shop page: one row per price, a quantity stepper on each. */
  .menu { list-style: none; margin: 0; padding: 0; }
  .item { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 0.625rem 0.75rem; padding: 0.875rem 0; }
  .item + .item, .item + .ghead { border-top: 1px solid var(--rule); }
  /* A product with several sizes: its name once, then a row per size. */
  .ghead { padding: 0.875rem 0 0; font-weight: 700; font-size: 1.0625rem; overflow-wrap: anywhere; }
  .ghead:first-child { padding-top: 0; }
  .item.sub { padding-left: 0.75rem; }
  .item.sub + .item.sub { border-top-style: dashed; }
  .item:first-child { padding-top: 0; } .item:last-child { padding-bottom: 0; }
  /* At least 8rem for the name; when the row can't spare that next to the stepper, the stepper wraps below. */
  .item .name { flex: 1 1 8rem; min-width: 0; overflow-wrap: anywhere; }
  .item .step, .item .soldout { margin-left: auto; }
  .item .name b { display: block; font-weight: 600; }
  .item .name .lbl { display: block; color: var(--ink-soft); font-size: 0.9375rem; }
  .item .name .price { display: block; font-weight: 600; font-size: 0.9375rem; white-space: nowrap; margin-top: 0.125rem; }
  .item.out { opacity: 0.5; }
  .step { display: flex; align-items: center; border: 1px solid var(--rule); border-radius: 0.75rem; overflow: hidden; flex: none; }
  .step button {
    /* Grows with the text size, but never wider than the screen allows (very large text on a small phone). */
    width: min(2.75rem, 13vw); height: min(2.75rem, 13vw); margin: 0; padding: 0; border-radius: 0; font-size: min(1.25rem, 6vw); font-weight: 600;
    background: transparent; color: var(--ink);
  }
  .step button:hover { background: var(--ground); }
  .step input {
    width: min(2.25rem, 11vw); height: min(2.75rem, 13vw); padding: 0; border: 0; border-radius: 0; text-align: center; font-weight: 700; box-shadow: none; font-size: min(1rem, 5vw);
    -moz-appearance: textfield; appearance: textfield;
  }
  .step input::-webkit-inner-spin-button, .step input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .soldout { flex: none; font-size: 0.8125rem; font-weight: 600; color: var(--ink-soft); padding: 0.25rem 0.625rem; border-radius: 99px; background: var(--ground); }
  .picked:empty::before { content: "Nothing picked yet. Tap + on what you'd like."; color: var(--ink-soft); font-size: 0.9375rem; }
  /* Phones: the total and Continue stay in reach at the bottom. */
  .bar { position: sticky; bottom: 0; margin: 1rem -1rem 0; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom, 0px)); background: var(--paper); border-top: 1px solid var(--rule); }
  .bar button, .bar .button { margin-top: 0; font-size: min(1.0625rem, 4.6vw); padding-block: min(0.9375rem, 3.2vw); }
  @media (min-width: 48rem) { .bar { display: none; } }
  @media (max-width: 47.99rem) { .summary .go { display: none; } }

  /* The shop page, v2: one row per product with its photo (or a lettered
     tile), its sizes under its name, a stepper on each. */
  .shophead { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 0.875rem; margin: 0 0 1.25rem; }
  .shophead .avatar { width: 3.25rem; height: 3.25rem; font-size: 1.375rem; }
  .shophead .who { flex: 1 1 11rem; min-width: 0; }
  .shophead h1 { font-size: 1.5rem; line-height: 1.15; margin: 0; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  .shophead p { margin: 0.125rem 0 0; color: var(--ink-soft); font-size: 0.9375rem; }
  .share { flex: none; display: inline-flex; align-items: center; gap: 0.375rem; width: auto; margin: 0; padding: 0.5rem 0.875rem; font-size: 0.875rem; font-weight: 700;
    color: var(--ink); background: var(--paper); border: 1px solid var(--rule); border-radius: 99px; text-decoration: none; }
  .share:active { background: var(--ground); transform: scale(0.98); }
  @media (hover: hover) and (pointer: fine) { .share:hover { background: var(--ground); border-color: var(--ink-soft); } }
  .listhead { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; }
  .listhead .count { color: var(--ink-soft); font-size: 0.875rem; }
  .goods { list-style: none; margin: 0.75rem 0 0; padding: 0; }
  .good { display: grid; grid-template-columns: 4rem minmax(0, 1fr); gap: 0.875rem; padding: 1rem 0; }
  .good + .good { border-top: 1px solid var(--rule); }
  .good:first-child { padding-top: 0.25rem; } .good:last-child { padding-bottom: 0; }
  .thumb { width: 4rem; height: 4rem; border-radius: 0.875rem; overflow: hidden; display: grid; place-items: center; font-weight: 800; font-size: 1.75rem; color: var(--ink); background: var(--tile, var(--accent-l)); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  a.thumb { text-decoration: none; }
  .good h3 { margin: 0; font-size: 1.0625rem; line-height: 1.3; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .choices { list-style: none; margin: 0.375rem 0 0; padding: 0; }
  .choice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 0.75rem; padding: 0.375rem 0; }
  .choice .what { min-width: 0; flex: 1 1 5rem; overflow-wrap: anywhere; }
  .choice .what span { display: block; color: var(--ink-soft); font-size: 0.875rem; }
  .choice .what b { display: block; font-weight: 700; white-space: nowrap; }
  .choice.out { opacity: 0.5; }
  .choice .step, .choice .soldout { margin-left: auto; }
  .choice .step button { width: min(2.375rem, 11vw); height: min(2.5rem, 12vw); }
  .choice .step input { width: min(2rem, 10vw); }
  .choice .step input { height: min(2.5rem, 12vw); }
  .choice.on .step { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
  @media (prefers-color-scheme: dark) { span.thumb { background: var(--rule); } }

  .again { margin-top: 1rem; }
  .again + .again { margin-top: 0.75rem; }
  .case .code { font-size: 0.8125rem; font-weight: 700; letter-spacing: 0.06em; color: var(--ink-soft); }
  .case h2 { margin-top: 0.5rem; }
  .case p { margin: 0.5rem 0 0; color: var(--ink-soft); }
  .ok { color: var(--stamp); font-weight: 700; }
  .actions { margin-top: 1rem; }
  .actions form + form { margin-top: 0.75rem; }
  .actions button { margin-top: 0; }
  .actions label { margin-top: 0; }
  .actions input { margin-bottom: 0.75rem; }
  .by { display: block; text-align: center; margin: 2.5rem 0 0;
    color: var(--ink-soft); font-size: 0.8125rem; text-decoration: none; }
  .by b { font-weight: 700; color: var(--ink); }
</style></head><body>
<div class="top"><div>
  <a class="brand" href="/"><picture><source srcset="/brand/symbol-dark.svg" media="(prefers-color-scheme: dark)"><img src="/brand/symbol-colour.svg" alt="" width="24" height="24"></picture><span>Shop <span class="led">Ledger</span></span></a>
  <span class="secure">${LOCK}Secure payment</span>
</div></div>
<main>${body}<p class="by">Payments by <b>Paystack</b> · Records by <b>Shop Ledger</b></p></main></body></html>`;

/** What the customer is paying for, as the summary shows it. */
export interface Bill {
  shop: string;
  /** Item lines, e.g. "2 × jollof (large)" with "GHS 50.00 each", or what's owed. */
  lines: { what: string; each?: string; amount: number }[];
  subtotal: number; // goes to the shop
  fee: number; // service fee
  note?: string; // storefront orders: where to deliver
  heading?: string; // under the shop name; default "Payment request"
}

/** The shop's name with a letter badge: the seller's page, not ours. */
const shopHead = (shop: string, sub: string) =>
  `<header class="shop"><span class="avatar" aria-hidden="true">${escapeHtml((shop.trim()[0] ?? 'S').toUpperCase())}</span><div><h1>${escapeHtml(shop)}</h1><p>${escapeHtml(sub)}</p></div></header>`;

/** The order summary: items, what goes to the shop, the fee, the total. */
const summary = (b: Bill, title = 'Order summary') => {
  const v = escapeHtml;
  const items = b.lines
    .map(
      (l) =>
        `<div class="line"><span class="what">${v(l.what)}${l.each ? `<span class="each">${v(l.each)}</span>` : ''}</span><span class="amt">${money(l.amount)}</span></div>`
    )
    .join('');
  return `<h2>${title}</h2>
    <div style="margin-top:0.875rem">${items}</div>
    ${b.note ? `<div class="deliver">Deliver to: ${v(b.note)}</div>` : ''}
    <hr class="rule">
    ${b.fee > 0 ? `<div class="line sub"><span class="what">Goes to ${v(b.shop)}</span><span class="amt">${money(b.subtotal)}</span></div>
    <div class="line sub"><span class="what">Service fee</span><span class="amt">${money(b.fee)}</span></div>
    <hr class="rule">` : ''}
    <div class="line total"><span class="what">Total</span><span class="amt">${money(b.subtotal + b.fee)}</span></div>`;
};

const WAYS = '<div class="ways"><span>MTN MoMo</span><span>Telecel Cash</span><span>AT Money</span><span>Visa</span><span>Mastercard</span></div>';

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
  /** A sale or shop order: offer the shop's new-stock alerts (unticked by default: it's their choice). */
  alerts?: { checked: boolean };
}): string {
  const v = (s?: string) => escapeHtml(s ?? '');
  const total = p.bill.subtotal + p.bill.fee;
  return layout(
    `Pay ${p.bill.shop}`,
    `
  ${shopHead(p.bill.shop, p.bill.heading ?? 'Payment request')}
  <div class="split">
    <form class="card" method="post" action="${v(p.action)}" novalidate>
      ${Object.entries(p.hidden ?? {}).map(([k, val]) => `<input type="hidden" name="${v(k)}" value="${v(val)}">`).join('')}
      <h2>Your details</h2>
      <p class="why">So ${v(p.bill.shop)} knows who paid and can send your receipt.</p>
      <label for="name">Name</label>
      <input id="name" name="name" autocomplete="name" autocapitalize="words" enterkeyhint="next" required maxlength="80" value="${v(p.name)}">
      <label for="phone">Phone number</label>
      <input id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" enterkeyhint="next" required maxlength="20" placeholder="055 123 4567" value="${v(p.phone)}">
      <label for="email">Email <span class="opt">(optional, for a receipt by email)</span></label>
      <input id="email" name="email" type="email" autocomplete="email" inputmode="email" enterkeyhint="go" maxlength="120" value="${v(p.email)}">
      ${p.saveCard ? `<label class="check"><input type="checkbox" name="save_card"${p.saveCard.checked ? ' checked' : ''}> If I pay by card, save it so Pro can renew automatically. It's only charged if auto-renew is switched on, and it can be switched off any time.</label>` : ''}
      ${p.alerts ? `<label class="check"><input type="checkbox" name="alerts"${p.alerts.checked ? ' checked' : ''}> Send me ${v(p.bill.shop)}’s new stock on WhatsApp. At most one message a day; reply STOP any time.</label>` : ''}
      ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
      <button type="submit">${LOCK}Pay ${money(total)}</button>
      <p class="fine">Next you'll choose Mobile Money or card on Paystack's secure page. Your name and number go to ${v(p.bill.shop)} only. By paying you agree to the <a href="/terms">Terms</a>; see the <a href="/privacy">Privacy Policy</a>.</p>
    </form>
    <aside class="card summary" aria-label="What you're paying for">${summary(p.bill)}${WAYS}</aside>
  </div>`,
    previewTags({ title: `Pay ${p.bill.shop}`, description: `${money(total)} for ${p.bill.lines.map((l) => l.what).join(', ')}. Pay by Mobile Money or card.`, path: p.action }),
    true
  );
}

/** The customer's receipt: a clear "paid", what for, and the details to keep. */
export function receiptPage(p: { bill: Bill; payer: string | null; paidAt: Date | null; reference: string; orderAgain?: string }): string {
  const v = escapeHtml;
  const when = p.paidAt
    ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(p.paidAt)
    : null;
  return layout(
    `Paid ${p.bill.shop}`,
    `
  <section class="card">
    <div class="paidhead"><div class="tick">${TICK}</div><h1>Payment received</h1><p class="big">${money(p.bill.subtotal + p.bill.fee)}</p><p>to ${v(p.bill.shop)}</p></div>
    <hr class="rule">
    ${summary(p.bill, 'What you paid for')}
    <hr class="rule">
    <dl class="meta">
      ${p.payer ? `<dt>Paid by</dt><dd>${v(p.payer)}</dd>` : ''}
      ${when ? `<dt>Date</dt><dd>${v(when)}</dd>` : ''}
      <dt>Reference</dt><dd>${v(p.reference)}</dd>
    </dl>
  </section>
  ${p.orderAgain ? `<a class="button quiet again" href="${v(p.orderAgain)}">Order again from ${v(p.bill.shop)}</a>
  <a class="button quiet again" id="share" href="https://wa.me/?text=${encodeURIComponent(`I ordered from ${p.bill.shop}: ${p.orderAgain}`)}" data-text="${v(`I ordered from ${p.bill.shop}: ${p.orderAgain}`)}" target="_blank" rel="noopener">${SHARE}Share ${v(p.bill.shop)} with a friend</a>${SHARE_SCRIPT}` : ''}
  <p class="fine">${v(p.bill.shop)} has been told. Keep this page as your receipt. Charged twice or another problem? <a href="/help?q=${v(p.reference)}">Get help with this payment</a>.</p>`
  );
}

export function messagePage(heading: string, text: string): string {
  return layout(heading, `<section class="card notice"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(text)}</p></section>`);
}

/** One thing on the shop page: a product at one of its prices. */
export interface ShopItem {
  key: string; // form field name, "q<price id>"
  name: string;
  label: string | null;
  price: number;
  soldOut: boolean;
  /** The product's photo address, when the owner has sent one. */
  photo?: string;
}

/**
 * The seller's shop page: everything they sell at each price with a quantity
 * stepper, and "Your order" alongside (below on a phone) that fills in as they
 * pick, then Continue to checkout. Prices are shown for the customer's benefit
 * only; the server prices the order itself. Works without the script (the
 * order list just doesn't fill in live).
 */
export function shopPage(p: {
  shop: string;
  slug: string;
  items: ShopItem[];
  quantities?: Record<string, number>;
  note?: string;
  error?: string;
  /** A ready-made shop waiting for its seller: prices only, no ordering, and a way to claim it. */
  preview?: { claimUrl: string | null };
}): string {
  const v = escapeHtml;
  // One row per product (items arrive sorted by product): its photo or a
  // lettered tile, its name, then each of its prices with a stepper.
  const products: { name: string; photo?: string; items: ShopItem[] }[] = [];
  for (const i of p.items) {
    const last = products[products.length - 1];
    if (last && last.name === i.name) {
      last.items.push(i);
      last.photo ??= i.photo;
    } else products.push({ name: i.name, photo: i.photo, items: [i] });
  }
  const forSale = products.filter((g) => g.items.some((i) => !i.soldOut)).length;
  const rows = products
    .map((g) => {
      const thumb = g.photo
        ? `<a class="thumb" href="${v(g.photo)}" target="_blank" rel="noopener" aria-label="Photo of ${v(g.name)}"><img src="${v(g.photo)}" alt="" loading="lazy" width="64" height="64"></a>`
        : `<span class="thumb" style="--tile:${tileColour(g.name)}" aria-hidden="true">${v(initial(g.name))}</span>`;
      const opts = g.items
        .map((i) => {
          const q = p.quantities?.[i.key] ?? 0;
          const label = `${i.name}${i.label ? `, ${i.label}` : ''}`;
          // With one price and no size there's nothing to name: just the price.
          const what = i.label ? `<span>${v(i.label)}</span><b>${money(i.price)}</b>` : `<b>${money(i.price)}</b>`;
          return `<li class="choice${i.soldOut ? ' out' : ''}${q ? ' on' : ''}"><div class="what">${what}</div>${
            p.preview
              ? ''
              : i.soldOut
              ? '<span class="soldout">Sold out</span>'
              : `<div class="step"><button type="button" data-d="-1" aria-label="One less ${v(label)}">−</button><input name="${v(i.key)}" type="number" inputmode="numeric" min="0" max="99" value="${q}" data-price="${i.price}" data-name="${v(label)}" aria-label="How many ${v(label)}"><button type="button" data-d="1" aria-label="One more ${v(label)}">+</button></div>`
          }</li>`;
        })
        .join('');
      return `<li class="good">${thumb}<div><h3>${v(g.name)}</h3><ul class="choices">${opts}</ul></div></li>`;
    })
    .join('');
  const shareText = `${p.shop}: order online and pay by MoMo or card ${publicUrl()}/s/${p.slug}`;
  const share = `<a class="share" id="share" href="https://wa.me/?text=${encodeURIComponent(shareText)}" data-text="${v(shareText)}" target="_blank" rel="noopener">${SHARE}Share</a>`;
  const body = p.preview
    ? `<div class="split menu-first">
      <section class="card" aria-label="What's available">
        <div class="listhead"><h2>Available now</h2><span class="count">${forSale} ${forSale === 1 ? 'item' : 'items'}</span></div>
        <ul class="goods">${rows}</ul>
      </section>
      <aside class="card summary" aria-label="Claim this shop">
        <h2>Is this your shop?</h2>
        <p style="margin-top:0.75rem">We made this page from your posts so you can see it working. It's free to claim: change anything from WhatsApp, and customers pay you by Mobile Money or card.</p>
        ${p.preview.claimUrl ? `<a class="button go" href="${v(p.preview.claimUrl)}">Claim it on WhatsApp</a>` : ''}
        <p class="fine">Not yours, or want it taken down? Reply to our message and we'll remove it.</p>
      </aside>
    </div>
    ${p.preview.claimUrl ? `<div class="bar"><a class="button" href="${v(p.preview.claimUrl)}">Claim this shop</a></div>` : ''}`
    : p.items.length
    ? `<form method="post" action="/s/${v(p.slug)}" novalidate>
    <div class="split menu-first">
      <section class="card" aria-label="What's available">
        <div class="listhead"><h2>Available now</h2><span class="count">${forSale} ${forSale === 1 ? 'item' : 'items'}</span></div>
        <ul class="goods">${rows}</ul>
      </section>
      <aside class="card summary" aria-label="Your order">
        <h2>Your order</h2>
        <div class="picked" id="picked" style="margin-top:0.875rem"></div>
        <hr class="rule">
        <div class="line total"><span class="what">Total</span><span class="amt" id="sum">${money(0)}</span></div>
        <label for="note">Delivery address or note <span class="opt">(optional)</span></label>
        <textarea id="note" name="note" maxlength="200" placeholder="e.g. East Legon, near the Shell station">${v(p.note ?? '')}</textarea>
        ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
        <button type="submit" class="go">Continue to checkout</button>
        <p class="fine">You'll see the full price, including any service fee, before paying. <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p>
      </aside>
    </div>
    <div class="bar"><button type="submit" id="go">Continue</button></div>
  </form>
  <script>
  (function () {
    var form = document.querySelector('form'), go = document.getElementById('go'), goSide = form.querySelector('.go');
    var picked = document.getElementById('picked'), sumEl = document.getElementById('sum');
    var money = function (n) { return 'GHS ' + n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
    function total() {
      var sum = 0, count = 0, lines = '';
      form.querySelectorAll('input[data-price]').forEach(function (el) {
        var q = Math.max(0, Math.min(99, parseInt(el.value, 10) || 0)), cost = q * parseFloat(el.dataset.price);
        sum += cost; count += q;
        el.closest('.choice').classList.toggle('on', q > 0);
        if (q) lines += '<div class="line"><span class="what">' + q + ' × ' + esc(el.dataset.name) + '</span><span class="amt">' + money(cost) + '</span></div>';
      });
      sum = Math.round(sum * 100) / 100;
      picked.innerHTML = lines; sumEl.textContent = money(sum);
      go.textContent = count ? 'Continue with ' + (count === 1 ? '1 item' : count + ' items') + ' (' + money(sum) + ')' : 'Tap + to add to your order';
      go.disabled = goSide.disabled = !count;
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
    : `<section class="card notice"><p>Nothing on sale here right now. Check back soon.</p></section>`;
  const firstPhoto = products.find((g) => g.photo)?.photo;
  return layout(
    `${p.shop}`,
    `
  <header class="shophead"><span class="avatar" aria-hidden="true">${v(initial(p.shop))}</span><div class="who"><h1>${v(p.shop)}</h1><p>${p.preview ? 'Preview: not taking orders yet' : 'Order here and pay by Mobile Money or card'}</p></div>${p.preview ? '' : share}</header>
  ${body}
  ${SHARE_SCRIPT}`,
    previewTags({ title: p.shop, description: shopBlurb(p.items), path: `/s/${p.slug}`, image: firstPhoto }) + (p.preview ? '\n<meta name="robots" content="noindex">' : ''),
    true
  );
}

const SHARE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
/** Share opens the phone's own share sheet where there is one; otherwise the link goes to WhatsApp. */
const SHARE_SCRIPT = `<script>
(function () {
  var a = document.getElementById('share'); if (!a || !navigator.share) return;
  a.addEventListener('click', function (e) {
    e.preventDefault();
    navigator.share({ text: a.dataset.text }).catch(function () {});
  });
})();
</script>`;

const initial = (name: string) => (Array.from(name.trim())[0] ?? 'S').toUpperCase();
/** A soft tile colour picked from the name, so each product without a photo keeps the same one. */
const TILES = ['#e9f7f1', '#e8ebf6', '#fbefe1', '#f2e9f6', '#e6f2f8'];
function tileColour(name: string): string {
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TILES[h % TILES.length];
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
  <header class="shop"><div><h1>Help with a payment</h1><p>Shop Ledger</p></div></header>
  <section class="card notice"><p>Charged twice, or a refund you're waiting for? Enter the case or receipt number from your receipt or payment message, and the phone number you paid with.</p></section>
  <form class="card" method="post" action="/help" novalidate>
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
  <header class="shop"><div><h1>${heading}</h1><p>${v(p.shop)}</p></div></header>
  <section class="card case" aria-live="polite">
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
  <header class="shop"><div><h1>Your payment</h1><p>${v(p.shop)}</p></div></header>
  <section class="card case">
    <div class="code">RECEIPT ${v(p.code)}</div>
    <h2>${p.paid ? `We have one payment of ${money2(p.total)} for this order.` : 'This order hasn’t been paid yet.'}</h2>
    ${p.paid ? `<p>Paid on ${dayText(p.paidAt)}${p.reference ? `, reference ${v(p.reference)}` : ''}.</p>` : ''}
  </section>
  ${p.paid ? `<form class="card" method="post" action="/help/claim" novalidate>
    <input type="hidden" name="code" value="${v(p.code)}"><input type="hidden" name="phone" value="${v(p.phone)}">
    <h2>Charged twice?</h2>
    <p class="why">Enter the reference from your second payment message or receipt (it starts with SL-). We check it with Paystack straight away.</p>
    <label for="ref">Payment reference</label>
    <input id="ref" name="ref" required maxlength="40" placeholder="SL-...">
    ${p.error ? `<p class="error" role="alert">${v(p.error)}</p>` : ''}
    <button type="submit">Check this payment</button>
  </form>` : ''}`);
}
