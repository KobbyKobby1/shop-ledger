import { listPrice, periodPrice } from '../billing/plan';
import { escapeHtml, iconTags, previewTags, publicUrl } from '../payments/pages';
import { internationalPhone } from '../commands/parser';

// The public home page. Built from the design mockup ("ShopLedger — landing
// page"): ledger-paper sections, an animated phone showing a real chat, a
// ticker of commands, feature cards, a dark pricing card and an FAQ. Copy only
// claims what the product does today. One button opens WhatsApp: WhatsApp
// proves the seller's number, so there's no form or password.
// Plain HTML + CSS; a few lines of script play the phone's chat (it shows the
// finished chat without them, and with reduced motion).

/** A number from the env in wa.me form (233…), local 0… numbers included, or null. */
export const contactNumber = (key: 'WHATSAPP_BOT_NUMBER' | 'SUPPORT_WHATSAPP') => internationalPhone(process.env[key] ?? '');

/** wa.me link to the bot with a first message typed in, or null if the number isn't set. */
export function startLink(): string | null {
  const number = contactNumber('WHATSAPP_BOT_NUMBER');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent('Hi Shop Ledger, I want to start')}` : null;
}

/** wa.me link to a person (SUPPORT_WHATSAPP), not the bot, or null if not set. */
export function supportLink(): string | null {
  const number = contactNumber('SUPPORT_WHATSAPP');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent('Hi, I need help with Shop Ledger')}` : null;
}

const ICON = {
  chat: '<path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3.5 21l1.4-4.9A8.5 8.5 0 1 1 21 12z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
};
const svg = (paths: string, size = 20, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${paths}</svg>`;

const FEATURES: { title: string; text: string; footL: string; footR: string; tint: string; icon: string; dark?: boolean; mono?: boolean }[] = [
  {
    title: 'Who owes you, and for how long',
    text: 'Debts sorted oldest first. Send polite one-tap WhatsApp reminders with a payment link — without the awkwardness.',
    footL: 'Aging', footR: 'Oldest debt: 14 days', tint: 'amber',
    icon: '<path d="M6 3h12M6 21h12M7 3v3a5 5 0 0 0 10 0V3M7 21v-3a5 5 0 0 1 10 0v3"/>',
  },
  {
    title: 'MoMo payments that record themselves',
    text: 'MTN, Telecel and AT Money, or card. When a customer pays your link, the sale is recorded, stock updates and their tab clears.',
    footL: 'Reconciliation', footR: 'Automatic', tint: 'mint', dark: true,
    icon: '<path d="M4 9h14l-3.5-3.5M20 15H6l3.5 3.5"/>',
  },
  {
    title: 'Your own shop page',
    text: 'One link for your WhatsApp Status or Instagram bio, with your current prices. Customers order and pay by MoMo; you get their address.',
    footL: 'Shop page', footR: '', tint: 'blue', mono: true,
    icon: '<path d="M4 10v10h16V10"/><path d="M3 4h18l-1 6H4L3 4z"/><path d="M9 20v-5h6v5"/>',
  },
  {
    title: 'End-of-day cash check',
    text: 'Send <code>CLOSE 820</code> to check the cash and MoMo you counted against today\'s records before you lock up.',
    footL: 'Drawer balance', footR: 'Short: GHS 0.00', tint: 'violet',
    icon: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
  },
  {
    title: 'PDF statements & Excel export',
    text: 'Any dates, every transaction. For a bank loan application, your accountant or your partners. Receipts for customers too.',
    footL: 'Formats', footR: 'PDF · Excel (CSV)', tint: 'rose',
    icon: '<path d="M14 3H6v18h12V7l-4-4z"/><path d="M14 3v4h4M9 13h6M9 17h4"/>',
  },
  {
    title: 'Needs attention',
    text: 'Overdue debts, broken promises to pay, a short till and deliveries still waiting, flagged at the top of every report.',
    footL: 'Where', footR: 'Top of every REPORT', tint: 'green',
    icon: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2z"/><path d="M10 21h4"/>',
  },
];

const FAQ: [string, string][] = [
  ['Do I need to install anything?', "No. Your ledger lives in a WhatsApp chat, which you already have, and your pay links and shop page work wherever you sell: Instagram, TikTok, Facebook or your status. If you can send a chat message, you're ready."],
  ['Who can see my records?', 'Only you, from your own WhatsApp number. Customers only see the payment page for what they are buying. We never sell or share your records.'],
  ['Where does customer money go?', 'Payments go through Paystack straight into your MTN MoMo, Telecel Cash, AT Money or bank account. Shop Ledger never holds your money.'],
  ['What if I stop paying for Pro?', "You move to the Free plan and keep going: recording sales, expenses and debts, reports, reminders and Excel export stay free for good. You're never locked out of your records."],
  ['I made a mistake — can I fix it?', 'Yes. Tap Undo under any record or reply <code>UNDO</code>, or send <code>EDIT</code> with the right details. Change a price any time with <code>PRICE</code>.'],
];

const TICKER = ['sold 5 bags rice paid cash', 'REPORT TODAY', 'sold 2 jollof to Ama credit', 'CLOSE 820', 'REMIND Kwame', 'PROMISE Kwame friday', 'SHOP', 'UNDO'];

/**
 * The three ways to pay for Pro, one card each: weekly for income that comes
 * and goes, monthly (the founding price), 3 months in one payment. Prices
 * follow the monthly price, so a new PLAN_PRICE_GHS updates all three.
 */
export function tiers(monthly: number): string {
  const ghs = (n: number) => `GH₵ ${Number.isInteger(n) ? n : n.toFixed(2)}`;
  const week = periodPrice(monthly, 'week');
  const quarter = periodPrice(monthly, 'quarter');
  const saving = Math.round(monthly * 3 - quarter);
  const card = (cls: string, name: string, amount: number, per: string, badge: string | null, note: string) =>
    `<div class="tier${cls}">
      <div class="tier-top"><span class="tier-name display">${name}</span>${badge ? `<span class="tier-badge">${badge}</span>` : ''}</div>
      <div class="tier-amount"><b class="display">${ghs(amount)}</b><span>${per}</span></div>
      <p class="pretty">${note}</p>
    </div>`;
  return `<div class="tiers">
    ${card('', 'Weekly', week, '/ week', null, 'For when sales come and go. Pay by MoMo one week at a time.')}
    ${card(' featured', 'Monthly', monthly, '/ month', 'Founding price', `The everyday choice: about ${ghs(Math.round((monthly / 30) * 100) / 100)} a day, kept for your first year.`)}
    ${card('', '3 months', quarter, '/ 3 months', saving > 0 ? `Save ${ghs(saving)}` : null, 'One payment covers a whole quarter. No reminders until it ends.')}
  </div>`;
}

export function landingPage(): string {
  const start = startLink();
  const support = supportLink();
  const email = process.env.SUPPORT_EMAIL?.trim();
  const price = listPrice();
  const fee = parseFloat(process.env.PLATFORM_FEE_PERCENT ?? '3');
  const host = publicUrl().replace(/^https?:\/\//, '');
  const v = escapeHtml;
  const cta = (label: string, cls: string, icon = '', after = '') =>
    start
      ? `<a class="btn ${cls}" href="${v(start)}" rel="noopener">${icon}<span>${label}</span>${after}</a>`
      : `<span class="btn ${cls} off" aria-disabled="true">${icon}<span>Opening soon</span></span>`;
  const priceText = price !== null ? `GH₵ ${Number.isInteger(price) ? price : price.toFixed(2)}` : 'Free';

  const features = FEATURES.map(
    (f) => `<div class="card lift${f.dark ? ' ledger-dark dark-card' : ''}">
      <span class="tile tile-${f.tint} lift-icon">${svg(f.icon, 24, ' stroke-width="1.9"')}</span>
      <h3 class="display">${f.title}</h3>
      <p class="pretty">${f.text}</p>
      <span class="foot"><span>${f.footL}</span><span class="${f.mono ? 'mono' : 'good'}">${f.mono ? `${v(host)}/s/your-shop` : f.footR}</span></span>
    </div>`
  ).join('');

  const faq = FAQ.map(
    ([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary class="display">${q}${svg(ICON.chev, 22, ' class="chev"')}</summary><p class="pretty">${a}</p></details>`
  ).join('');

  const tick = TICKER.map((t) => `<span>${t}</span><span class="dotsep">●</span>`).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shop Ledger — your shop's books, right in your chats</title>
${previewTags({ title: "Shop Ledger — your shop's books, right in your chats", description: `For vendors who sell on Instagram, TikTok, Facebook and WhatsApp: record sales by chat, track who owes you, and get paid by MoMo with every payment recorded for you.${price !== null ? ' 14 days free.' : ''}`, path: '/' })}
${iconTags()}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap">
<style>
  :root {
    --ink:#121E42; --ink-2:#1E2A55; --text:#45464E; --muted:#5B6478; --paper:#F8F7F2; --white:#fff;
    --green:#059669; --green-d:#047857; --green-l:#10B981; --mint:#4EDEA3; --mint-l:#6FFBBE; --gold:#F59E0B;
    --line:rgba(18,30,66,.08); --line-2:rgba(18,30,66,.1);
  }
  * { box-sizing:border-box; }
  html { -webkit-text-size-adjust:100%; scroll-behavior:smooth; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;
    -webkit-font-smoothing:antialiased; font-variant-numeric:tabular-nums; overflow-x:hidden; }
  a { color:var(--ink); } a:hover { color:var(--green-d); }
  .display { font-family:"Plus Jakarta Sans",Inter,system-ui,sans-serif; }
  .text-balance { text-wrap:balance; } .pretty { text-wrap:pretty; }
  .wrap { max-width:1200px; margin:0 auto; }
  code { padding:1px 6px; border-radius:5px; background:#F1F5F9; font:600 .95em Inter,system-ui,sans-serif; color:var(--ink); }
  .ledger-bg { background-color:var(--paper); background-image:
    linear-gradient(90deg,transparent 0 55px,rgba(217,119,6,.30) 55px 56px,transparent 56px 60px,rgba(217,119,6,.30) 60px 61px,transparent 61px),
    repeating-linear-gradient(180deg,transparent 0 35px,rgba(18,30,66,.065) 35px 36px); }
  .ledger-dark { background-color:var(--ink); background-image:repeating-linear-gradient(180deg,transparent 0 35px,rgba(255,255,255,.045) 35px 36px); }

  /* Buttons */
  .btn { display:inline-flex; align-items:center; gap:10px; text-decoration:none; font-weight:600; border-radius:12px;
    transition:transform 160ms cubic-bezier(0.23,1,0.32,1),box-shadow 160ms ease,background-color 160ms ease; }
  .btn:active { transform:scale(.97); }
  .btn:focus-visible, summary:focus-visible, a:focus-visible { outline:3px solid var(--gold); outline-offset:3px; }
  .btn.off { opacity:.6; pointer-events:none; }
  .btn-green { background:var(--green); color:#fff; } .btn-green:hover { background:var(--green-d); color:#fff; }
  .btn-indigo { background:var(--ink); color:#fff; box-shadow:0 14px 30px -12px rgba(18,30,66,.55),inset 0 1px 0 rgba(255,255,255,.08); }
  .btn-indigo:hover { background:var(--ink-2); color:#fff; box-shadow:0 18px 36px -12px rgba(18,30,66,.55); }
  .btn-nav { min-height:44px; padding:0 18px; border-radius:10px; font-size:15px; box-shadow:0 6px 16px -6px rgba(5,150,105,.6); }
  .btn-hero { min-height:56px; padding:0 26px; font-size:16px; gap:12px; }
  .btn-hero .wa { color:var(--mint); }

  /* Header */
  header { position:sticky; top:0; z-index:50; background:rgba(248,247,242,.82); backdrop-filter:saturate(160%) blur(14px);
    -webkit-backdrop-filter:saturate(160%) blur(14px); border-bottom:1px solid var(--line); }
  header .wrap { padding:14px 24px; display:flex; align-items:center; justify-content:space-between; gap:16px; }
  .brand { display:flex; align-items:center; gap:10px; text-decoration:none; color:var(--ink); }
  .brand-mark { width:42px; height:42px; display:block; flex:none; }
  .brand .led { color:var(--green); } .foot-grid .brand .led { color:var(--mint); }
  .brand b { font-size:20px; font-weight:800; letter-spacing:-.02em; white-space:nowrap; }
  .btn { white-space:nowrap; }
  nav { display:flex; align-items:center; gap:32px; font-size:15px; font-weight:500; }
  nav a { text-decoration:none; color:var(--text); }
  @media (max-width:880px) { nav { display:none; } }

  /* Hero */
  .hero { position:relative; overflow:hidden; padding:56px 24px 72px; }
  .hero-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(480px,100%),1fr)); gap:40px; align-items:center; }
  .hero-copy { display:flex; flex-direction:column; gap:28px; padding-left:24px; }
  .pill { align-self:flex-start; display:inline-flex; align-items:center; gap:10px; padding:7px 14px 7px 10px; border-radius:999px;
    background:#fff; border:1px solid var(--line-2); box-shadow:0 1px 2px rgba(18,30,66,.05);
    font-size:12px; font-weight:700; letter-spacing:.08em; color:#065F46; }
  .live { width:8px; height:8px; border-radius:50%; background:var(--green-l); }
  h1 { margin:0; font-size:clamp(2.6rem,4.4vw + .4rem,4.6rem); line-height:1.02; font-weight:800; letter-spacing:-.035em; }
  h1 .green { color:var(--green); }
  h1 .hl { position:relative; display:inline-block; color:var(--green); }
  h1 .hl svg { position:absolute; left:0; bottom:-10px; width:100%; height:14px; overflow:visible; }
  .lede { margin:0; max-width:540px; font-size:19px; line-height:1.6; color:var(--text); }
  .cta-row { display:flex; flex-wrap:wrap; align-items:center; gap:16px 20px; }
  .note { display:flex; align-items:center; gap:8px; font-size:14px; color:var(--text); }
  .note svg { color:var(--green); } .note strong { color:var(--ink); }
  .small { margin:-8px 0 0; font-size:13px; color:var(--muted); }
  .works { display:flex; flex-direction:column; gap:14px; padding-top:24px; border-top:1px dashed rgba(18,30,66,.18); max-width:560px; }
  .works p { margin:0; font-size:12px; font-weight:700; letter-spacing:.08em; color:var(--muted); }
  .chips { display:flex; flex-wrap:wrap; gap:10px; font-size:14px; font-weight:600; }
  .chips span { display:inline-flex; align-items:center; gap:8px; padding:7px 12px; border-radius:8px; background:#fff; border:1px solid var(--line-2); }
  .chips i { width:9px; height:9px; border-radius:50%; }
  .chips svg { color:var(--green); }

  /* The phone */
  .stage { position:relative; height:900px; display:flex; align-items:center; justify-content:center; perspective:1800px; }
  .glow { position:absolute; width:460px; height:460px; border-radius:50%; top:160px; left:50%; margin-left:-230px; filter:blur(10px);
    background:radial-gradient(closest-side,rgba(78,222,163,.38),rgba(78,222,163,0)); }
  .floor { position:absolute; bottom:22px; left:50%; margin-left:-150px; width:300px; height:34px; border-radius:50%; filter:blur(6px);
    background:radial-gradient(closest-side,rgba(18,30,66,.45),rgba(18,30,66,0)); }
  .tilt { transform:rotateY(-15deg) rotateX(6deg) rotateZ(1.5deg); transition:transform 600ms cubic-bezier(0.77,0,0.175,1); transform-style:preserve-3d; }
  .phone { position:relative; width:384px; height:806px; border-radius:66px; padding:4px;
    background:linear-gradient(140deg,#e4e1da 0%,#9a968e 18%,#d6d2ca 36%,#837f78 58%,#c9c5bd 78%,#8d8982 100%);
    box-shadow:0 0 0 1px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.55),inset 0 2px 3px rgba(255,255,255,.4),inset 0 -2px 4px rgba(0,0,0,.25),
      40px 60px 90px -30px rgba(18,30,66,.55),12px 24px 40px -18px rgba(18,30,66,.45); }
  .side { position:absolute; width:4px; background:linear-gradient(180deg,#c9c5bd,#8a867f); }
  .side.l { left:-3px; border-radius:3px 0 0 3px; } .side.r { right:-3px; border-radius:0 3px 3px 0; }
  .bezel { width:100%; height:100%; border-radius:62px; background:#050506; padding:11px; box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.07),inset 0 0 0 3px #000; }
  .screen { position:relative; width:100%; height:100%; border-radius:52px; overflow:hidden; display:flex; flex-direction:column; background:#F7F6F1;
    font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif; }
  .island { position:absolute; top:11px; left:50%; margin-left:-62px; width:124px; height:36px; border-radius:20px; background:#000; z-index:6; }
  .status { height:54px; flex:none; display:flex; align-items:center; justify-content:space-between; padding:6px 30px 0 40px; color:#0A0A0A;
    font-size:16px; font-weight:600; position:relative; z-index:5; }
  .status .clock { font-family:-apple-system,'SF Pro Text','Inter',sans-serif; font-weight:600; letter-spacing:-.01em; width:54px; text-align:center; }
  .status .sys { display:flex; align-items:center; gap:6px; }
  .chat-head { flex:none; display:flex; align-items:center; gap:10px; padding:6px 14px 10px 8px; background:rgba(247,246,241,.94); border-bottom:.5px solid rgba(0,0,0,.14); }
  .avatar { position:relative; width:38px; height:38px; border-radius:50%; flex:none; }
  .avatar img { width:38px; height:38px; border-radius:50%; display:block; }
  .avatar::after { content:""; position:absolute; right:0; bottom:0; width:10px; height:10px; border-radius:50%; background:var(--green-l); box-shadow:0 0 0 2px #F7F6F1; }
  .who { display:flex; flex-direction:column; flex:1; min-width:0; gap:1px; }
  .who b { font-size:16px; font-weight:600; color:#0A0A0A; }
  .who span { font-size:12.5px; color:var(--muted); } .who span.typing { color:var(--green-d); }
  .chat { flex:1; min-height:0; overflow:hidden; display:flex; flex-direction:column; justify-content:flex-end; gap:8px; padding:12px 12px 10px;
    background-color:#F1EDE4; background-image:repeating-linear-gradient(180deg,transparent 0 27px,rgba(18,30,66,.05) 27px 28px); }
  .day { align-self:center; margin-bottom:4px; padding:4px 10px; border-radius:8px; background:rgba(255,255,255,.85); font-size:11.5px; font-weight:600; color:var(--muted); }
  .out { align-self:flex-end; max-width:78%; padding:8px 10px 6px 12px; border-radius:18px 18px 5px 18px; background:var(--ink-2); color:#fff; font-size:15px; line-height:1.35; flex-direction:column; }
  .out small, .in small { display:block; text-align:right; margin-top:2px; font-size:10.5px; color:rgba(255,255,255,.6); }
  .in small { color:#8A8F9C; }
  .in { align-self:flex-start; width:84%; padding:11px 12px 9px; border-radius:18px 18px 18px 5px; background:#fff; color:var(--ink); box-shadow:0 1px 1px rgba(0,0,0,.08);
    display:flex; flex-direction:column; gap:8px; font-size:14px; line-height:1.4; }
  .in .ok { display:flex; align-items:center; gap:6px; font-weight:700; color:var(--green-d); }
  .rows { display:flex; flex-direction:column; gap:3px; font-size:13px; }
  .rows span { display:flex; justify-content:space-between; gap:8px; } .rows em { font-style:normal; color:var(--muted); }
  .owes { display:flex; justify-content:space-between; padding:6px 8px; border-radius:8px; background:#FEF3C7; color:#92400E; font-size:13px; font-weight:700; }
  .qbtns { display:flex; gap:6px; } .qbtns span { flex:1; height:30px; padding:0 4px; white-space:nowrap; border-radius:8px; background:#F1F5F9; color:#1E293B; font-size:11px; font-weight:600;
    display:flex; align-items:center; justify-content:center; }
  .linkbox { display:flex; flex-direction:column; gap:4px; padding:8px 9px; border-radius:10px; background:#F4F6FB; border:1px solid #E2E8F0; font-size:12px; }
  .linkbox b { color:var(--green-d); overflow-wrap:anywhere; } .linkbox i { color:var(--muted); }
  .paid { align-self:flex-start; width:88%; display:flex; gap:10px; align-items:flex-start; padding:11px 12px; border-radius:18px 18px 18px 5px;
    background:#ECFDF5; border:1px solid #A7F3D0; color:#064E3B; font-size:12.5px; }
  .paid .tick { width:30px; height:30px; border-radius:50%; background:var(--green); color:#fff; display:flex; align-items:center; justify-content:center; flex:none; }
  .paid b { display:block; font-size:14.5px; color:var(--green-d); }
  .typing-dots { align-self:flex-start; display:flex; gap:5px; padding:13px 15px; border-radius:18px 18px 18px 5px; background:#fff; }
  .typing-dots i { width:7px; height:7px; border-radius:50%; background:var(--muted); animation:dot 1.2s infinite; }
  .typing-dots i:nth-child(2) { animation-delay:.15s; } .typing-dots i:nth-child(3) { animation-delay:.3s; }
  .compose { flex:none; display:flex; align-items:center; gap:10px; padding:8px 12px 30px; background:rgba(247,246,241,.96); border-top:.5px solid rgba(0,0,0,.12); color:var(--green); }
  .compose span { flex:1; height:34px; border-radius:17px; background:#fff; border:.5px solid rgba(0,0,0,.16); display:flex; align-items:center; padding:0 14px; font-size:15px; color:#9AA0AC; }
  .home-bar { position:absolute; bottom:8px; left:50%; margin-left:-67px; width:134px; height:5px; border-radius:3px; background:#0A0A0A; z-index:6; }
  .shine { position:absolute; inset:0; pointer-events:none; z-index:7; border-radius:52px; overflow:hidden;
    background:linear-gradient(125deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,.05) 26%,rgba(255,255,255,0) 42%); }
  .float-card { position:absolute; z-index:10; display:flex; align-items:center; gap:12px; padding:14px 18px 14px 14px; border-radius:18px;
    background:rgba(255,255,255,.96); border:1px solid var(--line); box-shadow:0 24px 48px -18px rgba(18,30,66,.35); }
  .float-card.sales { top:120px; right:-4px; } .float-card.tab { bottom:40px; left:-8px; }
  .float-card .ic { width:42px; height:42px; border-radius:12px; background:#D1FAE5; color:var(--green-d); display:flex; align-items:center; justify-content:center; }
  .float-card .km { width:40px; height:40px; border-radius:50%; background:var(--ink); color:#fff; display:flex; align-items:center; justify-content:center; font-size:14px; font-weight:700; }
  .float-card small { display:block; font-size:12px; font-weight:600; color:var(--muted); }
  .float-card strong { font-size:20px; font-weight:800; letter-spacing:-.02em; }
  .tabline { display:flex; align-items:center; gap:7px; font-size:15px; font-weight:700; }
  .tabline i { width:8px; height:8px; border-radius:50%; }
  [data-step] { display:none; }
  [data-step].on { display:flex; }

  /* Ticker */
  .ticker-band { background:var(--ink); color:#DCE1FF; overflow:hidden; border-top:1px solid rgba(255,255,255,.06); }
  .ticker { display:flex; width:max-content; gap:48px; padding:18px 0; font-size:14px; font-weight:600; letter-spacing:.02em; white-space:nowrap; }
  .dotsep { color:var(--mint); }

  /* Sections */
  .sec { padding:112px 24px; }
  .sec-inner { display:flex; flex-direction:column; gap:56px; }
  .eyebrow { font-size:12px; font-weight:700; letter-spacing:.14em; color:var(--green-d); }
  h2 { margin:0; font-size:clamp(2rem,2.4vw + 1rem,2.8rem); line-height:1.1; font-weight:800; letter-spacing:-.03em; }
  .center-head { max-width:640px; margin:0 auto; text-align:center; display:flex; flex-direction:column; gap:14px; }
  .center-head p { margin:0; font-size:17px; line-height:1.6; color:var(--text); }
  .grid3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr)); gap:24px; }
  .grid-f { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr)); gap:20px; }
  .card { display:flex; flex-direction:column; gap:14px; padding:28px; border-radius:20px; background:#fff; border:1px solid var(--line); }
  .card h3 { margin:0; font-size:20px; font-weight:700; letter-spacing:-.015em; }
  .card p { margin:0; font-size:15px; line-height:1.6; color:var(--text); }
  .steps .card { background:var(--paper); }
  .steps .card h3 { margin-top:6px; font-size:21px; }
  .num { width:48px; height:48px; border-radius:12px; background:var(--ink); color:var(--mint); display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:800; }
  .bub { margin-top:auto; align-self:flex-end; max-width:90%; padding:9px 13px; border-radius:16px 16px 4px 16px; background:var(--ink-2); color:#fff; font-size:14px; }
  .bub.bot { align-self:flex-start; border-radius:16px 16px 16px 4px; background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:600; margin-top:0; }
  .bubs { margin-top:auto; display:flex; flex-direction:column; gap:8px; } .bubs .bub { margin-top:0; }
  .tile { width:48px; height:48px; border-radius:12px; display:flex; align-items:center; justify-content:center; }
  .tile-amber { background:#FEF3C7; color:#B45309; } .tile-mint { background:rgba(78,222,163,.16); color:var(--mint); }
  .tile-blue { background:#DBEAFE; color:#1D4ED8; } .tile-violet { background:#EDE9FE; color:#6D28D9; }
  .tile-rose { background:#FFE4E6; color:#BE123C; } .tile-green { background:#D1FAE5; color:var(--green-d); }
  .foot { margin-top:auto; padding-top:14px; border-top:1px solid #EEF1F6; display:flex; justify-content:space-between; gap:12px; font-size:13px; color:var(--muted); }
  .foot .good { font-weight:700; color:var(--green-d); text-align:right; }
  .foot .mono { font-weight:600; color:var(--ink); font-family:ui-monospace,Menlo,monospace; overflow-wrap:anywhere; text-align:right; }
  .card.dark-card { color:#fff; border-color:var(--ink); background-color:var(--ink);
    background-image:repeating-linear-gradient(180deg,transparent 0 35px,rgba(255,255,255,.045) 35px 36px); } .dark-card p { color:#C7CEEA; }
  .dark-card .foot { border-top-color:rgba(255,255,255,.12); color:#C7CEEA; } .dark-card .foot .good { color:var(--mint); }
  .feat-head { display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:20px 48px; padding-left:24px; }
  .feat-head > div { display:flex; flex-direction:column; gap:12px; max-width:620px; }
  .feat-head p { margin:0; max-width:420px; font-size:16px; line-height:1.6; color:var(--text); }
  .lift { transition:transform 200ms cubic-bezier(0.23,1,0.32,1),box-shadow 200ms ease,border-color 200ms ease; }
  .lift-icon { transition:transform 200ms cubic-bezier(0.23,1,0.32,1); }

  /* Pricing */
  /* The three Pro prices, one card each; monthly stands out. */
  .tiers { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr)); gap:16px; margin-bottom:24px; }
  .tier { display:flex; flex-direction:column; gap:10px; padding:26px; border-radius:24px; background:var(--paper); border:1px solid var(--line-2); }
  .tier.featured { background:var(--ink); color:#fff; border-color:var(--ink); box-shadow:0 24px 48px -20px rgba(18,30,66,.45); }
  .tier-top { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; }
  .tier-name { font-size:18px; font-weight:700; }
  .tier-badge { padding:4px 10px; border-radius:999px; background:#D1FAE5; color:var(--green-d); font-size:12px; font-weight:700; }
  .tier.featured .tier-badge { background:var(--mint-l); color:#002113; }
  .tier-amount { display:flex; align-items:baseline; gap:8px; }
  .tier-amount b { font-size:clamp(2.4rem,3vw + 1rem,3.2rem); font-weight:800; letter-spacing:-.04em; line-height:1; }
  .tier-amount span { font-size:16px; color:var(--muted); } .tier.featured .tier-amount span { color:#AEB8E0; }
  .tier p { margin:0; font-size:15px; line-height:1.5; color:var(--text); } .tier.featured p { color:#C9D1EC; }
  .plan .incl { margin:0 0 6px; font-size:24px; letter-spacing:-.02em; }
  .price-row { display:flex; flex-wrap:wrap; gap:24px; align-items:stretch; }
  .plan { flex:7 1 460px; min-width:0; position:relative; overflow:hidden; display:flex; flex-direction:column; gap:28px; padding:40px; border-radius:28px; color:#fff;
    box-shadow:0 40px 80px -40px rgba(18,30,66,.7); }
  .plan::before { content:""; position:absolute; right:-80px; top:-80px; width:280px; height:280px; border-radius:50%; background:radial-gradient(closest-side,rgba(16,185,129,.35),rgba(16,185,129,0)); }
  .plan > * { position:relative; }
  .plan-top { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; }
  .badge { padding:6px 12px; border-radius:999px; background:var(--mint-l); color:#002113; font-size:12px; font-weight:700; letter-spacing:.06em; }
  .locked { display:flex; align-items:center; gap:6px; font-size:13px; font-weight:600; color:var(--mint-l); }
  .amount { display:flex; align-items:baseline; gap:10px; }
  .amount b { font-size:clamp(3.2rem,4vw + 1rem,4.5rem); font-weight:800; letter-spacing:-.04em; line-height:1; }
  .amount span { font-size:18px; color:#AEB8E0; }
  .trial { font-size:14px; color:var(--mint-l); }
  .plan ul { list-style:none; margin:0; padding:26px 0 0; border-top:1px solid rgba(255,255,255,.12); display:flex; flex-direction:column; gap:14px; font-size:16px; }
  .plan li { display:flex; gap:12px; align-items:flex-start; } .plan li svg { flex:none; color:var(--mint); }
  .btn-plan { margin-top:auto; justify-content:center; min-height:56px; font-size:16px; background:var(--green-l); }
  .plan .compare { align-self:center; color:#C9D1EC; font-size:14px; font-weight:600; } .plan .compare:hover { color:#fff; }
  .side-cards { flex:5 1 340px; min-width:0; display:flex; flex-direction:column; gap:24px; }
  .side-cards .card { flex:1; background:var(--paper); border-radius:24px; gap:12px; }
  .side-cards h3 { font-size:19px; } .side-cards .t { display:flex; align-items:center; gap:12px; }
  .side-cards .tile { width:42px; height:42px; }
  .tag { margin-top:auto; padding:10px 12px; border-radius:10px; background:#fff; border:1px solid var(--line); font-size:13px; font-weight:600; color:var(--green-d); }
  .tag.plain { padding:0; background:none; border:0; color:var(--ink); font-weight:700; }

  /* FAQ */
  .faq { max-width:820px; margin:0 auto; display:flex; flex-direction:column; gap:48px; }
  .faq-list { display:flex; flex-direction:column; gap:12px; }
  details { border-radius:16px; background:#fff; border:1px solid var(--line-2); transition:border-color .25s,box-shadow .25s; }
  details[open] { border-color:rgba(5,150,105,.45); box-shadow:0 12px 30px -18px rgba(18,30,66,.25); }
  summary { list-style:none; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:16px; padding:22px 24px; font-size:18px; font-weight:700; }
  summary::-webkit-details-marker { display:none; }
  .chev { flex:none; color:var(--muted); transition:transform 200ms cubic-bezier(0.23,1,0.32,1); } details[open] .chev { transform:rotate(180deg); }
  details p { margin:0; padding:0 24px 22px; font-size:15px; line-height:1.7; color:var(--text); }

  /* Final call + footer */
  .final { position:relative; overflow:hidden; color:#fff; }
  .final::before { content:""; position:absolute; left:50%; top:50%; width:760px; height:760px; margin:-380px 0 0 -380px; border-radius:50%;
    background:radial-gradient(closest-side,rgba(16,185,129,.22),rgba(16,185,129,0)); }
  .final-inner { position:relative; max-width:760px; margin:0 auto; text-align:center; display:flex; flex-direction:column; align-items:center; gap:22px; }
  .final .bubble-ic { width:64px; height:64px; border-radius:18px; background:var(--green-l); color:#fff; display:flex; align-items:center; justify-content:center; box-shadow:0 20px 40px -14px rgba(16,185,129,.7); }
  .final h2 { font-size:clamp(2.2rem,3vw + 1rem,3.4rem); line-height:1.08; letter-spacing:-.035em; }
  .final p { margin:0; max-width:560px; font-size:18px; line-height:1.6; color:#C7CEEA; }
  .btn-final { min-height:58px; padding:0 30px; border-radius:14px; font-size:17px; gap:12px; background:var(--green-l); box-shadow:0 20px 40px -16px rgba(16,185,129,.8); }
  .final .points { display:flex; flex-wrap:wrap; justify-content:center; gap:10px 24px; font-size:14px; color:#AEB8E0; }
  footer { background:#000623; color:#C7CEEA; padding:64px 24px 40px; }
  .foot-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)); gap:32px; padding-bottom:40px; border-bottom:1px solid rgba(255,255,255,.1); }
  .foot-grid > div { display:flex; flex-direction:column; gap:12px; font-size:14px; }
  .foot-grid .brand { color:#fff; } .foot-grid .brand-mark { width:38px; height:38px; }
  .foot-grid .brand b { font-size:19px; }
  .foot-grid p { margin:0; line-height:1.6; max-width:320px; }
  .foot-grid h4 { margin:0; font-size:12px; font-weight:700; letter-spacing:.1em; color:var(--mint-l); }
  .foot-grid a { color:#C7CEEA; text-decoration:none; } .foot-grid a:hover { color:#fff; }
  .copy { padding-top:40px; font-size:13px; color:#9AA3C7; }

  /* Motion */
  @keyframes rise { from { opacity:0; transform:translateY(22px); } to { opacity:1; transform:none; } }
  .rise { animation:rise 600ms cubic-bezier(0.23,1,0.32,1) both; }
  .d1{animation-delay:0ms}.d2{animation-delay:60ms}.d3{animation-delay:120ms}.d4{animation-delay:180ms}.d5{animation-delay:240ms}.d6{animation-delay:300ms}
  @keyframes phoneIn { from { opacity:0; transform:translateY(60px) scale(.94); } to { opacity:1; transform:none; } }
  .phone-in { animation:phoneIn 1.2s .25s cubic-bezier(.16,1,.3,1) both; }
  @keyframes draw { from { stroke-dashoffset:300; } to { stroke-dashoffset:0; } }
  .draw { stroke-dasharray:300; animation:draw 1.2s .9s cubic-bezier(.6,0,.2,1) both; }
  @keyframes float { 0%,100% { transform:translateY(0); } 50% { transform:translateY(-12px); } }
  .float { animation:float 6.5s ease-in-out infinite; } .float-b { animation:float 7s ease-in-out -2.4s infinite; } .float-c { animation:float 8s ease-in-out -4.6s infinite; }
  @keyframes floorPulse { 0%,100% { transform:scale(1); opacity:.5; } 50% { transform:scale(.86); opacity:.32; } }
  .floor { animation:floorPulse 6.5s ease-in-out infinite; }
  @keyframes msgIn { from { opacity:0; transform:translateY(12px) scale(.94); } to { opacity:1; transform:none; } }
  [data-step].on { animation:msgIn 300ms cubic-bezier(0.23,1,0.32,1) both; }
  /* The loop fades the chat out and back in instead of cutting to empty. */
  .chat { transition:opacity 300ms cubic-bezier(0.23,1,0.32,1); } .chat.out { opacity:0; }
  /* The cards' values change with the chat: a short fade draws the eye to it. */
  @keyframes valIn { from { opacity:.35; } }
  .flash { animation:valIn 200ms cubic-bezier(0.23,1,0.32,1); }
  @keyframes dot { 0%,60%,100% { transform:translateY(0); opacity:.35; } 30% { transform:translateY(-4px); opacity:1; } }
  @keyframes pulse { from { transform:scale(1); opacity:.55; } to { transform:scale(2.2); opacity:0; } }
  .live { position:relative; }
  .live::after { content:""; position:absolute; inset:0; border-radius:50%; background:var(--green-l); animation:pulse 1.8s cubic-bezier(0.23,1,0.32,1) infinite; }
  @keyframes ticker { from { transform:translateX(0); } to { transform:translateX(-50%); } }
  .ticker { animation:ticker 32s linear infinite; }
  .ticker-band:hover .ticker, .ticker-band:focus-within .ticker { animation-play-state:paused; }
  /* Hover motion only where there's a mouse: on a phone a tapped card would stay lifted. */
  @media (hover: hover) and (pointer: fine) {
    .btn:hover { transform:translateY(-2px); }
    .lift:hover { transform:translateY(-5px); box-shadow:0 22px 44px -16px rgba(18,30,66,.22); border-color:rgba(5,150,105,.45); }
    .lift:hover .lift-icon { transform:rotate(-6deg) scale(1.08); }
    .stage:hover .tilt { transform:rotateY(-4deg) rotateX(2deg) rotateZ(.4deg); }
  }
  /* Reduced motion: no movement, but things still fade in gently instead of snapping. */
  @keyframes fade { from { opacity:0; } }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation:none !important; transition:none !important; }
    .rise, .phone-in { animation:fade 200ms ease both !important; }
  }

  @media (max-width:600px) {
    .hide-sm { display:none !important; }
    .stage { zoom:.8; }
    .float-card { gap:9px; padding:10px 14px 10px 10px; border-radius:14px; }
    .float-card.sales { right:0; } .float-card.tab { left:0; }
    .float-card .ic, .float-card .km { width:34px; height:34px; }
    .float-card strong { font-size:17px; }
    .sec { padding-top:72px; padding-bottom:72px; }
    .hero-copy, .feat-head { padding-left:0; }
    .plan { padding:28px; }
    .btn-nav { padding:0 14px; }
  }
  /* Narrow phones: the header button becomes the WhatsApp icon (label kept for screen readers). */
  @media (max-width:400px) {
    .btn-nav { padding:0 13px; }
    .btn-nav > span { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); }
  }
</style></head><body>

<header><div class="wrap">
  <a class="brand" href="#top"><img class="brand-mark" src="/brand/symbol-colour.svg" alt="" width="42" height="42"><b class="display">Shop <span class="led">Ledger</span></b></a>
  <nav aria-label="Main"><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a></nav>
  ${cta('Start on WhatsApp', 'btn-green btn-nav', svg(ICON.chat, 18))}
</div></header>

<main>
<section id="top" class="hero ledger-bg"><div class="wrap hero-grid">
  <div class="hero-copy">
    <span class="pill rise d1 display"><span class="live"></span>FOR SOCIAL MEDIA SELLERS IN GHANA</span>
    <h1 class="display rise d2 text-balance">Your shop's books, <span class="green">right in your </span><span class="hl">chats.<svg viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true"><path class="draw" d="M3 9 C 70 2, 180 2, 297 8" fill="none" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/></svg></span></h1>
    <p class="lede rise d3 pretty">For vendors who sell on Instagram, TikTok, Facebook and WhatsApp. Type what you sold the way you'd tell a friend: Shop Ledger records it, keeps track of who owes you, and lets customers pay by MoMo, with every payment written down for you.</p>
    <div class="cta-row rise d4">
      ${cta('Start free on WhatsApp', 'btn-indigo btn-hero', `<span class="wa">${svg(ICON.chat)}</span>`, svg(ICON.arrow, 18))}
      <span class="note">${svg(ICON.check, 18)}<span>Setup: <strong>two messages</strong></span></span>
    </div>
    <p class="small rise d5"><a href="/check">How much is owed to your shop? Take the 1-minute check</a></p>
    <p class="small rise d5">${price !== null ? '14 days free · ' : ''}No app to download · No passwords or forms</p>
    <div class="works rise d6">
      <p class="display">TAKE PAYMENTS BY</p>
      <div class="chips">
        <span><i style="background:#FBBF24"></i>MTN MoMo</span><span><i style="background:#E11D48"></i>Telecel Cash</span>
        <span><i style="background:#3B82F6"></i>AT Money</span><span>${svg(ICON.lock, 15, ' stroke-width="2.2"')}Payments by Paystack</span>
      </div>
    </div>
  </div>

  <div class="stage" aria-hidden="true">
    <div class="glow"></div><div class="floor"></div>
    <div class="phone-in"><div class="float"><div class="tilt">
      <div class="phone">
        <span class="side l" style="top:132px;height:30px"></span><span class="side l" style="top:192px;height:58px"></span>
        <span class="side l" style="top:264px;height:58px"></span><span class="side r" style="top:220px;height:92px"></span>
        <div class="bezel"><div class="screen">
          <div class="island"></div>
          <div class="status"><span class="clock">9:41</span><span class="sys">
            <svg width="19" height="12" viewBox="0 0 19 12" fill="currentColor" aria-hidden="true"><rect x="0" y="8" width="3.2" height="4" rx="1"/><rect x="5" y="5.5" width="3.2" height="6.5" rx="1"/><rect x="10" y="3" width="3.2" height="9" rx="1"/><rect x="15" y="0" width="3.2" height="12" rx="1"/></svg>
            <svg width="17" height="12" viewBox="0 0 17 12" aria-hidden="true"><path d="M1.6 4.9a9.8 9.8 0 0 1 13.8 0M4.3 7.6a6 6 0 0 1 8.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8.5 11.8 6.3 9.6a3.1 3.1 0 0 1 4.4 0z" fill="currentColor"/></svg>
            <svg width="27" height="13" viewBox="0 0 27 13" aria-hidden="true"><rect x=".5" y=".5" width="22" height="12" rx="3.6" fill="none" stroke="currentColor" opacity=".38"/><rect x="2.2" y="2.2" width="16.5" height="8.6" rx="2.2" fill="currentColor"/><path d="M24.2 4.4v4.2a2.2 2.2 0 0 0 0-4.2z" fill="currentColor" opacity=".45"/></svg>
          </span></div>
          <div class="chat-head">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>
            <span class="avatar"><img src="/brand/app-icon.svg" alt="" width="38" height="38"></span>
            <span class="who"><b>Shop Ledger</b><span id="st">online</span></span>
          </div>
          <div class="chat">
            <div class="day">Today</div>
            <div class="out on" data-step="1">sold 3 jollof to Kwame credit<small>10:42</small></div>
            <div class="typing-dots" data-step="2"><i></i><i></i><i></i></div>
            <div class="in on" data-step="3">
              <span class="ok">${svg(ICON.check, 16, ' stroke-width="2.4"')}Sale #231 recorded</span>
              <span class="rows"><span><em>Product</em><b>jollof x3</b></span><span><em>Amount</em><b>GHS 90.00</b></span><span><em>Customer</em><b>Kwame</b></span></span>
              <span class="owes"><span>Kwame now owes</span><span>GHS 90.00</span></span>
              <span class="qbtns"><span>Undo</span><span>Receipt</span><span>Today's report</span></span>
              <small>10:42</small>
            </div>
            <div class="out on" data-step="4">REMIND Kwame<small>11:15</small></div>
            <div class="typing-dots" data-step="5"><i></i><i></i><i></i></div>
            <div class="in on" data-step="6">
              <span>Reminder for Kwame, with a MoMo pay link. Tap to send it:</span>
              <span class="linkbox"><b>${v(host)}/p/k8Fq2Lw9xA</b><i>"Hello Kwame, a friendly reminder that GHS 90.00 is still outstanding…"</i></span>
              <small>11:15</small>
            </div>
            <div class="typing-dots" data-step="7"><i></i><i></i><i></i></div>
            <div class="paid on" data-step="8">
              <span class="tick">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 16, ' stroke-width="3"')}</span>
              <span><b>Kwame paid GHS 90.00</b>of what he owes (MoMo)<br><strong>All paid up.</strong></span>
            </div>
          </div>
          <div class="compose">${svg('<path d="M12 5v14M5 12h14"/>', 24)}<span>Message</span></div>
          <span class="home-bar"></span>
          <div class="shine"></div>
        </div></div>
      </div>
    </div></div></div>
    <div class="float-card sales float-b">
      <span class="ic">${svg('<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>', 22, ' stroke-width="2.2"')}</span>
      <span><small>Today's sales</small><strong class="display" id="sales">GHS 1,360.00</strong></span>
    </div>
    <div class="float-card tab float-c">
      <span class="km">KM</span>
      <span><small>Kwame's tab</small><span class="tabline" id="tab"><i style="background:#10B981"></i><span style="color:#047857">Settled</span></span></span>
    </div>
  </div>
</div></section>

<div class="ticker-band" aria-hidden="true"><div class="ticker">${tick}${tick}</div></div>

<section id="how-it-works" class="sec" style="background:#fff"><div class="wrap sec-inner">
  <div class="center-head">
    <span class="eyebrow display">EFFORTLESS BOOKKEEPING</span>
    <h2 class="display text-balance">Three steps, all in the chat</h2>
    <p class="pretty">No dashboards, no logins to remember. If you can send a WhatsApp message, you already know how to use Shop Ledger.</p>
  </div>
  <div class="grid3 steps">
    <div class="card lift"><span class="num display lift-icon">01</span><h3 class="display">Say hi and name your shop</h3>
      <p class="pretty">Tap Start, send one WhatsApp message, and tell the bot your shop's name. No sign-up forms or passwords.</p>
      <span class="bub">Mama Grace Provisions</span></div>
    <div class="card lift"><span class="num display lift-icon">02</span><h3 class="display">Type sales as they happen</h3>
      <p class="pretty">Just type naturally. It learns your prices, products and customer tabs as you go.</p>
      <span class="bub">sold 5 bags rice paid cash</span></div>
    <div class="card lift"><span class="num display lift-icon">03</span><h3 class="display">Get paid &amp; see where you stand</h3>
      <p class="pretty">Send customers MoMo payment links. Type REPORT any time for today, this week, this month or any dates.</p>
      <span class="bubs"><span class="bub">REPORT</span><span class="bub bot">Sales: GHS 2,120.00 (34)</span></span></div>
  </div>
</div></section>

<section id="features" class="sec ledger-bg"><div class="wrap sec-inner">
  <div class="feat-head">
    <div><span class="eyebrow display">BUILT FOR GHANA'S RETAIL PACE</span><h2 class="display text-balance">What it does for your business</h2></div>
    <p class="pretty">Replaces the exercise book with a ledger that chases debts, records payments and adds everything up for you.</p>
  </div>
  <div class="grid-f">${features}</div>
</div></section>

<section id="pricing" class="sec" style="background:#fff"><div class="wrap sec-inner">
  <div class="center-head">
    <span class="eyebrow display">HONEST &amp; SIMPLE</span>
    <h2 class="display text-balance">Free to start. Pro when it pays for itself.</h2>
    <p class="pretty">Recording, reports and debts are free for good. Pro adds the tools that bring money in. No commission on your cash sales.</p>
  </div>
  ${price !== null ? tiers(price) : ''}
  <div class="price-row">
    <div class="plan ledger-dark">
      <div class="plan-top"><span class="badge">SHOP LEDGER PRO</span></div>
      ${
        price !== null
          ? `<div><h3 class="display incl">What every Pro plan includes</h3><div class="trial">Start with 14 days free, no card needed. Choose weekly, monthly or 3 months in the chat when you're ready.</div></div>`
          : `<div><div class="amount"><b class="display">${priceText}</b><span>while we launch</span></div></div>`
      }
      <ul>
        <li>${svg(ICON.check, 22)}Payment links: MoMo or card, confirmed for you, so no fake screenshots</li>
        <li>${svg(ICON.check, 22)}Debt reminders with a pay link that records itself</li>
        <li>${svg(ICON.check, 22)}Your own shop page for WhatsApp &amp; Instagram orders</li>
        <li>${svg(ICON.check, 22)}PDF statements ready for a bank or loan officer</li>
        <li>${svg(ICON.check, 22)}Automatic daily, weekly and monthly reports</li>
      </ul>
      ${cta(price !== null ? 'Start 14 days of Pro free' : 'Start free on WhatsApp', 'btn-green btn-plan', svg(ICON.chat))}
      <a class="compare" href="/plans">Compare Free and Pro</a>
    </div>
    <div class="side-cards">
      <div class="card lift"><span class="t"><span class="tile tile-green lift-icon">${svg(ICON.check, 22, ' stroke-width="1.9"')}</span><h3 class="display">Free, for good</h3></span>
        <p class="pretty">Record sales, expenses and debts, see your reports, send reminders and receipts, and export everything to Excel. Your records are always yours.</p>
        <span class="tag">No card. No time limit.</span></div>
      <div class="card lift"><span class="t"><span class="tile tile-green lift-icon">${svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>', 22, ' stroke-width="1.9"')}</span><h3 class="display">When customers pay online</h3></span>
        <p class="pretty">You get 100% of your price in your MoMo or bank account. A ${fee}% service fee is paid by the buyer, shown before they pay.</p>
        <span class="tag">Cash and your own MoMo entries cost nothing extra</span></div>
      <div class="card lift"><span class="t"><span class="tile tile-amber lift-icon">${svg('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v5H5a1 1 0 0 1-1-1v-4zM20 14h-3v5h2a1 1 0 0 0 1-1v-4z"/>', 22, ' stroke-width="1.9"')}</span><h3 class="display">Setup help</h3></span>
        <p class="pretty">Send us your products, prices and the debts you're already owed, and we'll load them so you start with a complete book.</p>
        <span class="tag plain">Just ask in the chat</span></div>
    </div>
  </div>
</div></section>

<section id="faq" class="sec ledger-bg"><div class="faq">
  <div class="center-head"><span class="eyebrow display">COMMON QUESTIONS</span><h2 class="display text-balance">Questions sellers ask us</h2></div>
  <div class="faq-list">${faq}</div>
</div></section>

<section class="sec final ledger-dark"><div class="final-inner">
  <span class="bubble-ic float">${svg(ICON.chat, 30)}</span>
  <h2 class="display text-balance">Start keeping proper books today. It takes one message.</h2>
  <p class="pretty">Know where every cedi went, from the WhatsApp you already use every day.</p>
  ${cta('Start free on WhatsApp', 'btn-green btn-final', '', svg(ICON.arrow, 18))}
  <div class="points">${price !== null ? '<span>14-day free trial</span>' : ''}<span>No card required</span><span>Nothing to install</span></div>
</div></section>
</main>

<footer><div class="wrap">
  <div class="foot-grid">
    <div><span class="brand"><img class="brand-mark" src="/brand/symbol-dark.svg" alt="" width="38" height="38"><b class="display">Shop <span class="led">Ledger</span></b></span>
      <p class="pretty">Bookkeeping, debt recovery and MoMo payments, right inside WhatsApp. Payments by Paystack.</p></div>
    <div><h4 class="display">PRODUCT</h4><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#pricing">Pricing &amp; fees</a><a href="#faq">FAQ</a></div>
    <div><h4 class="display">LEGAL &amp; HELP</h4><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a>${support ? `<a href="${v(support)}" rel="noopener">Talk to a person on WhatsApp</a>` : ''}${email ? `<a href="mailto:${v(email)}">${v(email)}</a>` : ''}</div>
  </div>
  <div class="copy">© ${new Date().getFullYear()} Shop Ledger. Made for shops and sellers in Ghana.</div>
</div></footer>

<script>
// Plays the phone's chat: sale, reminder, payment, then starts over. Without
// this script (or with reduced motion) the finished chat simply shows.
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var parts = document.querySelectorAll('[data-step]'), st = document.getElementById('st');
  var sales = document.getElementById('sales'), tab = document.getElementById('tab'), chat = document.querySelector('.chat');
  var delays = [700, 1000, 1500, 2600, 1100, 1300, 2400, 1200, 4200], step = 0;
  // A card whose value changed fades in briefly, so the eye follows the chat's effect.
  function flash(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  function set(el, html, isText) {
    if ((isText ? el.textContent : el.innerHTML) === html) return;
    if (isText) el.textContent = html; else el.innerHTML = html;
    flash(el);
  }
  function next() {
    if (step < 8) { step++; show(); return; }
    // End of the story: fade the chat out, start over, fade it back in.
    chat.classList.add('out');
    setTimeout(function () { step = 0; show(); chat.classList.remove('out'); }, 320);
  }
  function show() {
    var typing = step === 2 || step === 5 || step === 7;
    parts.forEach(function (el) {
      var n = +el.dataset.step, typingDot = el.classList.contains('typing-dots');
      el.classList.toggle('on', typingDot ? n === step : n <= step);
    });
    st.textContent = typing ? 'typing…' : 'online';
    st.className = typing ? 'typing' : '';
    set(sales, step >= 8 ? 'GHS 1,450.00' : 'GHS 1,360.00', true);
    var t = step >= 8 ? ['#10B981', '#047857', 'Settled'] : step >= 3 ? ['#F59E0B', '#92400E', 'GHS 90.00 owed'] : ['#94A3B8', '#5B6478', 'No open tab'];
    set(tab, '<i style="background:' + t[0] + '"></i><span style="color:' + t[1] + '">' + t[2] + '</span>', false);
    setTimeout(next, delays[step] || 1200);
  }
  show();
})();
</script>
</body></html>`;
}
