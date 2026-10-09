// The customer-facing payment pages: plain HTML, no scripts, small enough for
// a slow phone connection. Every value that came from a vendor or customer is
// escaped before it goes into the page.

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const layout = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { --ink:#1a1a1a; --quiet:#5f5f5f; --line:#dedede; --bg:#fafaf7; --card:#fff; --accent:#0b7a4b; --err:#b42318; }
  @media (prefers-color-scheme: dark) { :root { --ink:#f2f2f2; --quiet:#a8a8a8; --line:#3a3a3a; --bg:#141414; --card:#1d1d1d; --accent:#3ccf8e; --err:#ff8a80; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width:440px; margin:0 auto; padding:24px 16px 48px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:20px; }
  .shop { font-size:14px; color:var(--quiet); margin:0 0 4px; }
  h1 { font-size:22px; margin:0 0 16px; }
  .amount { font-size:32px; font-weight:700; margin:4px 0 20px; }
  label { display:block; font-size:14px; font-weight:600; margin:14px 0 6px; }
  .opt { font-weight:400; color:var(--quiet); }
  input { width:100%; padding:12px; font-size:16px; border:1px solid var(--line); border-radius:10px; background:var(--bg); color:var(--ink); }
  button { width:100%; margin-top:20px; padding:14px; font-size:17px; font-weight:700; border:0; border-radius:10px; background:var(--accent); color:#fff; cursor:pointer; }
  .note { font-size:13px; color:var(--quiet); margin-top:16px; }
  .err { color:var(--err); font-size:14px; margin:12px 0 0; }
  .big { font-size:44px; margin:0; }
</style></head><body><main>${body}</main></body></html>`;

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function payPage(p: {
  code: string;
  shop: string;
  title: string; // "2 × jollof (small)" or "Payment of what you owe"
  amount: number;
  name?: string;
  phone?: string;
  email?: string;
  error?: string;
}): string {
  const v = (s?: string) => escapeHtml(s ?? '');
  return layout(`Pay ${p.shop}`, `<div class="card">
  <p class="shop">${v(p.shop)}</p>
  <h1>${v(p.title)}</h1>
  <p class="amount">${money(p.amount)}</p>
  <form method="post" action="/p/${v(p.code)}">
    <label for="name">Your name</label>
    <input id="name" name="name" autocomplete="name" required maxlength="80" value="${v(p.name)}">
    <label for="phone">Phone number</label>
    <input id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" placeholder="055 123 4567" value="${v(p.phone)}">
    <label for="email">Email <span class="opt">(optional, for a receipt)</span></label>
    <input id="email" name="email" type="email" autocomplete="email" maxlength="120" value="${v(p.email)}">
    ${p.error ? `<p class="err">${v(p.error)}</p>` : ''}
    <button type="submit">Pay ${money(p.amount)}</button>
  </form>
  <p class="note">You'll pay securely with Mobile Money or card through Paystack. Your name and number are shared with ${v(p.shop)} for your receipt and their records.</p>
</div>`);
}

export function messagePage(shop: string, icon: string, heading: string, text: string): string {
  return layout(heading, `<div class="card"><p class="big">${icon}</p><p class="shop">${escapeHtml(shop)}</p><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(text)}</p></div>`);
}
