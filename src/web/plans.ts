import { listPrice, periodPrice } from '../billing/plan';
import { escapeHtml, iconTags, previewTags } from '../payments/pages';
import { startLink, tiers } from './landing';

// Two public pages in the landing page's look:
//   /plans  Free vs Pro, side by side, with the week / month / 3-month prices.
//   /check  A 1-minute check: seven taps about how the shop runs, then the
//           seller's own picture (what's owed, what's likely never coming back)
//           and the fixes that match their answers. It runs in the browser
//           and stores nothing. Estimates are labelled as estimates.

const FREE = [
  'Record sales, expenses and debts by chat',
  'Daily and monthly reports, who owes you and for how long',
  'Reminders you forward to customers',
  'Receipts for customers',
  'Excel export of everything, any time',
];
const PRO = [
  'Payment links: MoMo or card, confirmed for you, so no fake screenshots',
  'Debt reminders with a pay link that records itself',
  'Your own shop page for WhatsApp and Instagram orders',
  'PDF statements ready for a bank or loan officer',
  'Automatic daily, weekly and monthly reports',
];

const check = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/></svg>';

function shell(title: string, description: string, path: string, body: string, script = ''): string {
  const start = startLink();
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${previewTags({ title, description, path })}
${iconTags()}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap">
<style>
  :root { --ink:#121E42; --text:#45464E; --muted:#5B6478; --paper:#F8F7F2; --green:#059669; --green-d:#047857; --mint:#4EDEA3; --gold:#F59E0B; --line:rgba(18,30,66,.1); }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif; -webkit-font-smoothing:antialiased; font-variant-numeric:tabular-nums; }
  .display { font-family:"Plus Jakarta Sans",Inter,system-ui,sans-serif; }
  header { padding:18px 16px; border-bottom:1px solid var(--line); background:rgba(248,247,242,.9); }
  header .in { max-width:1040px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .brand { display:flex; align-items:center; gap:10px; text-decoration:none; color:var(--ink); font:800 19px "Plus Jakarta Sans",Inter,sans-serif; letter-spacing:-.02em; }
  .brand img { width:36px; height:36px; } .brand .led { color:var(--green); }
  main { max-width:1040px; margin:0 auto; padding:48px 16px 72px; }
  h1 { font-size:clamp(30px,5vw,46px); line-height:1.08; letter-spacing:-.03em; margin:0 0 12px; text-wrap:balance; }
  .lede { color:var(--text); font-size:18px; line-height:1.55; max-width:640px; margin:0 0 36px; text-wrap:pretty; }
  .btn { display:inline-flex; align-items:center; justify-content:center; gap:10px; min-height:52px; padding:0 22px; border-radius:12px; font-weight:700; font-size:16px; text-decoration:none; border:0; cursor:pointer; }
  .btn-green { background:var(--green); color:#fff; } .btn-green:hover { background:var(--green-d); color:#fff; }
  .btn-line { background:#fff; color:var(--ink); border:1px solid var(--line); } .btn-line:hover { border-color:var(--ink); }
  .btn.off { background:#9AA3B5; color:#fff; cursor:default; }
  .fine { color:var(--muted); font-size:14px; line-height:1.55; }
  a { color:var(--ink); } a:hover { color:var(--green-d); }
  ${PAGE_CSS}
</style></head><body>
<header><div class="in"><a class="brand" href="/"><img src="/brand/symbol-colour.svg" alt="" width="36" height="36"><span>Shop <span class="led">Ledger</span></span></a>
  ${start ? `<a class="btn btn-green" style="min-height:44px;padding:0 16px;font-size:15px" href="${escapeHtml(start)}" rel="noopener">Start free</a>` : ''}</div></header>
<main>${body}</main>
${script}
</body></html>`;
}

let PAGE_CSS = '';

const PLANS_CSS = `
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr)); gap:20px; align-items:stretch; }
  .plan { background:#fff; border:1px solid var(--line); border-radius:22px; padding:28px; display:flex; flex-direction:column; gap:18px; }
  .plan.pro { background:var(--ink); color:#E8ECFA; border-color:var(--ink); }
  .plan h2 { margin:0; font-size:22px; letter-spacing:-.02em; } .plan.pro h2 { color:#fff; }
  .amount { display:flex; align-items:baseline; gap:8px; } .amount b { font-size:44px; letter-spacing:-.03em; } .amount span { color:var(--muted); } .pro .amount span { color:#AEB7D6; }
  .alt { margin:-8px 0 0; color:var(--muted); font-size:15px; } .pro .alt { color:#C9D1EC; }
  .plan ul { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:12px; }
  .plan li { display:flex; gap:10px; line-height:1.45; } .plan li svg { flex:none; color:var(--green); margin-top:1px; } .pro li svg { color:var(--mint); }
  .plan .btn { margin-top:auto; }
  .badge { align-self:flex-start; padding:5px 11px; border-radius:999px; background:rgba(78,222,163,.16); color:var(--mint); font-size:12px; font-weight:700; letter-spacing:.06em; }
  .notes { margin-top:28px; display:grid; gap:10px; }
  .tiers-head { margin:40px 0 16px; font-size:24px; letter-spacing:-.02em; }
  .tiers { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr)); gap:16px; }
  .tier { display:flex; flex-direction:column; gap:10px; padding:24px; border-radius:20px; background:#fff; border:1px solid var(--line); }
  .tier.featured { background:var(--ink); color:#fff; border-color:var(--ink); }
  .tier-top { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; }
  .tier-name { font-size:17px; font-weight:700; }
  .tier-badge { padding:4px 10px; border-radius:999px; background:#D1FAE5; color:var(--green-d); font-size:12px; font-weight:700; }
  .tier.featured .tier-badge { background:#6FFBBE; color:#002113; }
  .tier-amount { display:flex; align-items:baseline; gap:8px; } .tier-amount b { font-size:36px; letter-spacing:-.03em; line-height:1; }
  .tier-amount span { color:var(--muted); } .tier.featured .tier-amount span { color:#AEB8E0; }
  .tier p { margin:0; font-size:15px; line-height:1.5; color:var(--text); } .tier.featured p { color:#C9D1EC; }
  .quizbox { margin-top:36px; padding:22px; border-radius:18px; background:#fff; border:1px dashed var(--line); display:flex; flex-wrap:wrap; gap:14px; align-items:center; justify-content:space-between; }
  .quizbox p { margin:0; font-weight:600; }`;

export function plansPage(): string {
  const price = listPrice();
  const start = startLink();
  const cta = (label: string, cls: string) =>
    start ? `<a class="btn ${cls}" href="${escapeHtml(start)}" rel="noopener">${label}</a>` : `<span class="btn off" aria-disabled="true">Opening soon</span>`;
  const list = (items: string[]) => `<ul>${items.map((i) => `<li>${check}<span>${i}</span></li>`).join('')}</ul>`;
  PAGE_CSS = PLANS_CSS;
  return shell(
    'Shop Ledger plans',
    'Free for good: record sales and debts by WhatsApp. Pro adds payment links, a shop page and statements.',
    '/plans',
    `<h1 class="display">Free to start. Pro when it pays for itself.</h1>
<p class="lede">Every seller starts with 14 days of Pro, free. After that, keep Pro or stay on Free. Your records are yours either way.</p>
<div class="grid">
  <section class="plan">
    <h2 class="display">Free</h2>
    <div class="amount"><b class="display">GH₵ 0</b><span>for good</span></div>
    ${list(FREE)}
    ${cta('Start on WhatsApp', 'btn-line')}
  </section>
  <section class="plan pro">
    <span class="badge">14 DAYS FREE</span>
    <h2 class="display">Pro</h2>
    ${
      price !== null
        ? `<div class="amount"><span>from</span><b class="display">GH₵ ${periodPrice(price, 'week')}</b><span>a week</span></div>
    <p class="alt">Weekly, monthly or 3 months: see the prices below.</p>`
        : '<div class="amount"><b class="display">Free</b><span>while we launch</span></div>'
    }
    <p class="alt">Everything in Free, plus:</p>
    ${list(PRO)}
    ${cta('Start 14 days of Pro free', 'btn-green')}
  </section>
</div>
${price !== null ? `<h2 class="display tiers-head">Pick how you pay for Pro</h2>${tiers(price)}` : ''}
<div class="notes fine">
  <div>Pay by MoMo or card, from the chat. Nothing renews unless you switch it on, and you can switch it off any time.</div>
  <div>Stop paying and you move to Free: you keep recording, and you never lose your records.</div>
  <div>When customers pay you online, a small service fee is added to their total; you receive your full price.</div>
</div>
<div class="quizbox"><p>Not sure what you need? See where your money is slipping in one minute.</p><a class="btn btn-line" href="/check">Take the 1-minute check</a></div>`
  );
}

// ---- /check ---------------------------------------------------------------

/**
 * The questions. Each answer carries what it tells us: owed (a rough GHS
 * amount), and flags that pick the fixes on the result page.
 */
const QUESTIONS = [
  { id: 'sell', q: 'What do you sell?', a: [['Food', { sells: 'food' }], ['Provisions or groceries', { sells: 'provisions' }], ['Fashion or beauty', { sells: 'fashion' }], ['Something else', { sells: 'other' }]] },
  { id: 'orders', q: 'Where do your orders come from?', a: [['Mostly walk-in customers', {}], ['WhatsApp or Instagram', { online: 1 }], ['Both', { online: 1 }]] },
  { id: 'debtors', q: 'How many customers owe you money right now?', a: [['None', { debtors: 0 }], ['1 to 5', { debtors: 3 }], ['6 to 15', { debtors: 10 }], ['More than 15', { debtors: 20 }]] },
  { id: 'owed', q: 'Roughly how much do they owe you in total?', a: [['Nothing', { owed: 0 }], ['Under GH₵ 200', { owed: 120 }], ['GH₵ 200 to 1,000', { owed: 600 }], ['GH₵ 1,000 to 5,000', { owed: 3000 }], ['More than GH₵ 5,000', { owed: 7000 }]] },
  { id: 'track', q: 'How do you keep track of who owes you?', a: [['In my head', { untracked: 1 }], ['In a book', { book: 1 }], ['Notes on my phone', { book: 1 }], ["I don't really track it", { untracked: 1 }]] },
  { id: 'fake', q: 'Has a customer ever shown you a MoMo payment that never arrived, or have you been unsure a payment came in?', a: [['Yes', { fake: 1 }], ['Not sure', { fake: 1 }], ['No', {}]] },
  { id: 'profit', q: 'Do you know how much profit you made last week?', a: [['Yes, exactly', {}], ['Roughly', { profit: 1 }], ['No idea', { profit: 2 }]] },
] as const;

/** The fixes, each tied to an answer. Pro ones say so. */
/** What the first answer changes: how the result names the business, and the examples it shows. */
const TRADES = {
  food: { biz: 'food business', example: 'sold 3 jollof to Kwame credit', shop: 'Customers pick their meal and pay; you get the order with their number and delivery address.' },
  provisions: { biz: 'shop', example: 'sold 2 bags of rice to Ama credit', shop: 'Regulars order their usual and pay ahead; you get the list ready to pack.' },
  fashion: { biz: 'fashion or beauty business', example: 'sold 1 dress to Akos credit', shop: 'Share it on your status and Instagram: customers pick a style and size and pay before you deliver.' },
  other: { biz: 'business', example: 'sold 2 items to Kwame credit', shop: 'Customers pick what they want and pay; you get the order with their number and address.' },
};

const FIXES = {
  owed: { title: 'Know exactly who owes you', text: 'Every credit sale goes on a list with the amount and how long it has waited. Send OWED and the longest-waiting are on top.', plan: 'Free' },
  remind: { title: 'Get paid without chasing', text: 'One tap sends a polite reminder with a pay link. When they pay by MoMo or card, it records itself.', plan: 'Pro' },
  fake: { title: 'No more fake payment screenshots', text: 'Customers pay through your own link. You get the alert only when the money has really arrived.', plan: 'Pro' },
  profit: { title: 'See your real profit every evening', text: "Type sales and expenses as they happen. Today's report shows what came in, what went out and what's left.", plan: 'Free' },
  shop: { title: 'Take WhatsApp and Instagram orders in one place', text: 'Share your shop page. Customers pick and pay, and you get the order with their number and address.', plan: 'Pro' },
  loan: { title: 'Records a lender can read', text: 'Clean monthly statements from your own records, ready when a bank or loan officer asks.', plan: 'Pro' },
};

const CHECK_CSS = `
  .card { max-width:640px; margin:0 auto; background:#fff; border:1px solid var(--line); border-radius:22px; padding:28px; }
  .bar { height:6px; border-radius:99px; background:#E8EAF1; overflow:hidden; margin-bottom:22px; } .bar i { display:block; height:100%; width:0; background:var(--green); transition:width .3s; }
  .step { color:var(--muted); font-size:14px; font-weight:600; margin:0 0 6px; }
  .q { font-size:clamp(22px,4vw,28px); line-height:1.2; letter-spacing:-.02em; margin:0 0 20px; text-wrap:balance; }
  .opts { display:grid; gap:10px; }
  .opt { text-align:left; min-height:54px; padding:14px 16px; border-radius:14px; border:1.5px solid var(--line); background:#fff; font:600 16px Inter,system-ui,sans-serif; color:var(--ink); cursor:pointer; }
  .opt:hover, .opt:focus-visible { border-color:var(--green); outline:none; background:#F2FBF7; }
  .back { margin-top:16px; background:none; border:0; color:var(--muted); font:600 15px Inter,sans-serif; cursor:pointer; padding:6px 0; }
  .big { font-size:clamp(34px,6vw,46px); letter-spacing:-.03em; margin:4px 0 6px; }
  .risk { margin:18px 0 6px; padding:16px 18px; border-radius:14px; background:#FFF7E8; border:1px solid #F5D9A8; color:#7A4A06; line-height:1.5; }
  .fixes { display:grid; gap:12px; margin:22px 0; }
  .fix { padding:16px 18px; border-radius:14px; border:1px solid var(--line); }
  .fix h3 { margin:0 0 4px; font-size:17px; display:flex; justify-content:space-between; gap:10px; align-items:baseline; }
  .fix p { margin:0; color:var(--text); line-height:1.5; }
  .tag { flex:none; font:700 11px Inter,sans-serif; letter-spacing:.06em; padding:3px 8px; border-radius:99px; background:#E9F7F1; color:var(--green-d); }
  .tag.pro { background:var(--ink); color:var(--mint); }
  .ctas { display:flex; flex-wrap:wrap; gap:10px; }`;

export function checkPage(): string {
  const start = startLink();
  PAGE_CSS = CHECK_CSS;
  const data = JSON.stringify({ questions: QUESTIONS, fixes: FIXES, trades: TRADES, start }).replace(/</g, '\\u003c');
  return shell(
    'Shop Ledger 1-minute check',
    'Seven quick taps: see how much money is owed to your shop, how much may never come back, and what would fix it.',
    '/check',
    `<div class="card" id="app" aria-live="polite">
  <noscript><p>This check needs JavaScript. You can start Shop Ledger on WhatsApp straight away.</p></noscript>
</div>
<p class="fine" style="max-width:640px;margin:16px auto 0">Your answers stay in your browser; nothing is sent or saved.</p>`,
    `<script>
(function () {
  var D = ${data}, app = document.getElementById('app'), answers = [], i = 0;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  var ghs = function (n) { return 'GH\\u20b5 ' + Math.round(n).toLocaleString('en-GB'); };
  function ask() {
    var q = D.questions[i];
    app.innerHTML = '<div class="bar"><i style="width:' + Math.round(i / D.questions.length * 100) + '%"></i></div>'
      + '<p class="step">Question ' + (i + 1) + ' of ' + D.questions.length + '</p><h1 class="q display">' + esc(q.q) + '</h1>'
      + '<div class="opts">' + q.a.map(function (a, n) { return '<button class="opt" data-n="' + n + '">' + esc(a[0]) + '</button>'; }).join('') + '</div>'
      + (i > 0 ? '<button class="back">Back</button>' : '');
    app.querySelectorAll('.opt').forEach(function (b) { b.onclick = function () { answers[i] = q.a[+b.dataset.n][1]; i++; i < D.questions.length ? ask() : result(); }; });
    var back = app.querySelector('.back'); if (back) back.onclick = function () { i--; ask(); };
    var first = app.querySelector('.opt'); if (first) first.focus({ preventScroll: true });
  }
  function result() {
    var a = Object.assign.apply(null, [{}].concat(answers));
    var trade = D.trades[a.sells] || D.trades.other;
    var owed = a.owed || 0, fixes = [];
    if (owed > 0 || a.debtors) fixes.push(a.untracked || a.book ? 'owed' : 'remind');
    if (owed > 0) fixes.push('remind');
    if (a.fake) fixes.push('fake');
    if (a.profit) fixes.push('profit');
    if (a.online) fixes.push('shop');
    fixes.push('loan');
    fixes = fixes.filter(function (f, n) { return fixes.indexOf(f) === n; }).slice(0, 3);
    var head = owed > 0
      ? '<p class="step">Customers owe your ' + esc(trade.biz) + ' about</p><p class="big display">' + ghs(owed) + '</p>'
        + '<div class="risk">Ghanaian shopkeepers estimate that <b>5 to 15%</b> of credit sales are never paid back. For you, that could be <b>' + ghs(owed * 0.05) + ' to ' + ghs(owed * 0.15) + '</b>'
        + (a.untracked ? ', and it is easy to lose more when the list lives in your head.' : '.') + '</div>'
      : '<p class="step">Good news</p><p class="big display">Nobody owes you</p><p>Here is where Shop Ledger helps a ' + esc(trade.biz) + ' like yours most:</p>';
    app.innerHTML = '<div class="bar"><i style="width:100%"></i></div>' + head
      + '<div class="fixes">' + fixes.map(function (k) {
        var f = D.fixes[k];
        // The seller's own trade in the examples: what they'd type, how their orders arrive.
        var text = k === 'shop' ? trade.shop : k === 'owed' ? f.text + ' Just type: ' + trade.example : f.text;
        return '<div class="fix"><h3 class="display">' + esc(f.title) + '<span class="tag' + (f.plan === 'Pro' ? ' pro' : '') + '">' + f.plan.toUpperCase() + '</span></h3><p>' + esc(text) + '</p></div>';
      }).join('') + '</div>'
      + '<div class="ctas">' + (D.start ? '<a class="btn btn-green" href="' + esc(D.start) + '" rel="noopener">Start free on WhatsApp</a>' : '<span class="btn off">Opening soon</span>')
      + '<a class="btn btn-line" href="/plans">See plans</a></div>'
      + '<p class="fine" style="margin-top:18px">Estimates, not a promise. The 5 to 15% figure is what Ghanaian shopkeepers report (The High Street Business, 2026). Every seller starts with 14 days of Pro free; recording and reports stay free after that.</p>'
      + '<button class="back">Start again</button>';
    app.querySelector('.back').onclick = function () { answers = []; i = 0; ask(); };
  }
  ask();
})();
</script>`
  );
}
