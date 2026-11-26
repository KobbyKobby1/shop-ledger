import { escapeHtml, iconTags } from '../payments/pages';
import { listPrice } from '../billing/plan';
import { contactNumber, startLink, supportLink } from './landing';
import { isLocalSetup } from '../whatsapp/client';

// The Privacy Policy (/privacy) and Terms of Service (/terms). Written to match
// what the code actually does with people's data; change them together when
// that changes. ponytail: a draft to be reviewed by a Ghanaian lawyer before
// launch. The business details come from env vars so the text never shows a
// placeholder: LEGAL_NAME, BUSINESS_ADDRESS, SUPPORT_EMAIL.

export const LAST_UPDATED = '2 November 2026';

const contact = () => {
  const name = process.env.LEGAL_NAME?.trim() || 'Shop Ledger';
  const address = process.env.BUSINESS_ADDRESS?.trim();
  const email = process.env.SUPPORT_EMAIL?.trim();
  const wa = supportLink() ?? startLink();
  return { name, address, email, wa };
};

/** "+233 24 123 4567" from "233241234567"; other lengths are left as digits. */
export function displayPhone(digits: string): string {
  return /^233\d{9}$/.test(digits) ? `+233 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}` : `+${digits}`;
}

/** "email x, or WhatsApp us on +233 …" with whatever is configured, number shown. */
function contactLine(): string {
  const c = contact();
  const number = contactNumber('SUPPORT_WHATSAPP') ?? contactNumber('WHATSAPP_BOT_NUMBER');
  const ways = [
    c.email ? `email <a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : null,
    c.wa && number ? `WhatsApp us on <a href="${escapeHtml(c.wa)}" rel="noopener">${displayPhone(number)}</a>` : null,
  ].filter(Boolean);
  if (ways.length) return ways.join(', or ');
  // Never a made-up number on the live site; a visible reminder while testing.
  return isLocalSetup()
    ? 'WhatsApp us on <mark>+233 XX XXX XXXX (set SUPPORT_WHATSAPP)</mark>'
    : 'message us on the Shop Ledger WhatsApp number';
}

/** " Shop Ledger is run by X, address." once LEGAL_NAME is set, else nothing (never "run by Shop Ledger"). */
function runBy(): string {
  return process.env.LEGAL_NAME?.trim() ? ` Shop Ledger is run by ${who()}.` : '';
}

function who(): string {
  const c = contact();
  return `${escapeHtml(c.name)}${c.address ? `, ${escapeHtml(c.address)}` : ''}`;
}

function layout(title: string, intro: string, sections: [string, string][]): string {
  const toc = sections.map(([h], i) => `<li><a href="#s${i + 1}">${h}</a></li>`).join('');
  const body = sections.map(([h, html], i) => `<section id="s${i + 1}"><h2 class="display">${i + 1}. ${h}</h2>${html}</section>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Shop Ledger</title>
${iconTags()}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@700;800&display=swap">
<style>
  :root { --ink:#121E42; --text:#45464E; --muted:#5B6478; --paper:#F8F7F2; --green:#059669; --green-d:#047857; --mint:#4EDEA3; --line:rgba(18,30,66,.1); }
  * { box-sizing:border-box; }
  html { -webkit-text-size-adjust:100%; scroll-behavior:smooth; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.7 Inter,system-ui,-apple-system,"Segoe UI",sans-serif; -webkit-font-smoothing:antialiased; }
  .display { font-family:"Plus Jakarta Sans",Inter,system-ui,sans-serif; }
  a { color:var(--green-d); } a:focus-visible { outline:3px solid #F59E0B; outline-offset:2px; }
  header { border-bottom:1px solid var(--line); background:rgba(248,247,242,.9); }
  header div, main, footer div { max-width:46rem; margin:0 auto; padding-left:16px; padding-right:16px; }
  header div { display:flex; align-items:center; justify-content:space-between; gap:16px; padding-top:14px; padding-bottom:14px; }
  .brand { display:flex; align-items:center; gap:10px; text-decoration:none; color:var(--ink); font-weight:800; font-size:19px; white-space:nowrap; }
  .mark { width:36px; height:36px; display:block; }
  header nav { display:flex; gap:20px; font-size:15px; } header nav a { color:var(--text); text-decoration:none; } header nav a[aria-current] { color:var(--ink); font-weight:600; }
  main { padding-top:48px; padding-bottom:64px; }
  h1 { margin:0 0 8px; font-size:clamp(2rem,3vw + 1rem,2.75rem); line-height:1.1; letter-spacing:-.03em; }
  .updated { margin:0 0 24px; color:var(--muted); font-size:14px; }
  .intro { font-size:18px; color:var(--text); }
  .toc { margin:32px 0 40px; padding:20px 24px; border-radius:16px; background:#fff; border:1px solid var(--line); }
  .toc strong { font-size:14px; letter-spacing:.06em; color:var(--muted); }
  .toc ol { margin:8px 0 0; padding-left:20px; columns:2 16rem; column-gap:32px; } .toc li { break-inside:avoid; }
  .toc a { color:var(--ink); text-decoration:none; } .toc a:hover { color:var(--green-d); text-decoration:underline; }
  section { scroll-margin-top:16px; }
  h2 { margin:40px 0 8px; font-size:22px; letter-spacing:-.015em; }
  h3 { margin:20px 0 4px; font-size:16px; }
  p, li { color:var(--text); } ul { padding-left:20px; } li + li { margin-top:4px; }
  .box { margin:16px 0; padding:14px 16px; border-radius:12px; background:#ECFDF5; border:1px solid #A7F3D0; color:#064E3B; }
  .box p { margin:0; color:inherit; }
  table { width:100%; border-collapse:collapse; margin:12px 0; font-size:15px; }
  th, td { text-align:left; vertical-align:top; padding:10px 12px; border-bottom:1px solid var(--line); }
  th { color:var(--ink); font-weight:600; background:#fff; }
  .scroll { overflow-x:auto; }
  footer { border-top:1px solid var(--line); padding:24px 0 40px; color:var(--muted); font-size:14px; }
  footer div { display:flex; flex-wrap:wrap; gap:8px 20px; } footer a { color:var(--muted); }
</style></head><body>
<header><div>
  <a class="brand display" href="/"><img class="mark" src="/brand/symbol-colour.svg" alt="" width="36" height="36"><span>Shop <span style="color:var(--green)">Ledger</span></span></a>
  <nav aria-label="Legal"><a href="/privacy"${title.startsWith('Privacy') ? ' aria-current="page"' : ''}>Privacy</a><a href="/terms"${title.startsWith('Terms') ? ' aria-current="page"' : ''}>Terms</a></nav>
</div></header>
<main>
  <h1 class="display">${title}</h1>
  <p class="updated">Last updated ${LAST_UPDATED}</p>
  <p class="intro">${intro}</p>
  <nav class="toc" aria-label="Contents"><strong>CONTENTS</strong><ol>${toc}</ol></nav>
  ${body}
</main>
<footer><div><span>© ${new Date().getFullYear()} ${escapeHtml(contact().name)}</span><a href="/">Home</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="/data-deletion">Delete your data</a></div></footer>
</body></html>`;
}

export function privacyPage(): string {
  return layout(
    'Privacy Policy',
    `This policy explains what information Shop Ledger collects, why, who it is shared with, and the choices you have. It covers shop owners who use Shop Ledger on WhatsApp and their customers who pay through a Shop Ledger payment link or shop page.${runBy()}`,
    [
      [
        'Who is responsible for your information',
        `<p><strong>Shop owners' accounts:</strong> ${process.env.LEGAL_NAME?.trim() ? who() : 'Shop Ledger'} decides how this information is used and is responsible for it.</p>
        <p><strong>Records a shop owner keeps about their own customers</strong> (names, phone numbers, what they bought and what they owe) belong to that shop. The shop decides what to record; we store and process it for them, only to provide the service. If you are a shop's customer and want your details changed or removed, ask the shop, or contact us and we will pass your request on and help.</p>
        <p>We handle personal data in line with Ghana's Data Protection Act, 2012 (Act 843).</p>`,
      ],
      [
        'What we collect',
        `<div class="scroll"><table>
          <tr><th>From</th><th>What</th></tr>
          <tr><td>Shop owners</td><td>Your WhatsApp number and profile name, your shop's name, and everything you send the bot: sales, expenses, stock, prices, deliveries, debts and payments, and the names and phone numbers of customers and suppliers you record. When you set up payouts: the MoMo or bank account number and the account name your network or bank returns. Your plan payments.</td></tr>
          <tr><td>Customers paying a link or ordering from a shop page</td><td>The name, phone number and (optional) email address you type, any delivery address or note, what you bought, the amount, and how you paid (for example MoMo or card) with the payment reference. From Paystack, its confirmation of each payment: amount, time, method, and details such as the MoMo network or the card type and last four digits.</td></tr>
          <tr><td>Everyone using our web pages</td><td>The technical details any website receives, such as your IP address and browser type, in our server logs.</td></tr>
        </table></div>
        <p><strong>We never see or store card numbers or MoMo PINs.</strong> You enter those on Paystack's secure page, not ours.</p>
        <p>Our pages do not use cookies, advertising trackers or analytics.</p>`,
      ],
      [
        'How we use it',
        `<ul>
          <li>To run the service: record what you send, work out totals, debts and stock, and reply with reports, statements, receipts and reminders.</li>
          <li>To take payments: create payment links and shop pages, send customers to Paystack, record each confirmed payment for the shop, and pay the shop through Paystack.</li>
          <li>To send you messages you asked for or need: replies, payment alerts, automatic summaries you switched on, and reminders about your plan.</li>
          <li>To bill you for your plan and keep financial records the law requires.</li>
          <li>To keep the service secure, prevent fraud and fix problems.</li>
        </ul>
        <p>We use your information because it is needed to provide the service you signed up for, to meet legal obligations, and for our legitimate interest in keeping the service safe. We do not sell personal information, and we do not use it for advertising.</p>`,
      ],
      [
        'Who we share it with',
        `<p>Only the companies that help us run the service, and only what they need:</p>
        <ul>
          <li><strong>Meta (WhatsApp)</strong> carries every message between you and the bot.</li>
          <li><strong>Paystack</strong> processes payments, checks payout account names, and pays shops.</li>
          <li><strong>Our hosting and database providers</strong> store the service and its data.</li>
          <li><strong>Google Fonts</strong> serves the typefaces on our web pages, so your browser contacts Google when it loads them.</li>
        </ul>
        <p>When a customer pays a shop, the shop sees the customer's name, phone number, email (if given), delivery note and what they bought. Shops do not see each other's records.</p>
        <p>We may share information if the law requires it, or to protect people from fraud or harm. Some of these providers store data outside Ghana; we only use providers that protect it to a standard comparable to Ghanaian law.</p>`,
      ],
      [
        'How long we keep it',
        `<ul>
          <li>Your records stay for as long as you have an account, so your reports and statements stay complete. Records you undo or replace are kept, marked as undone, so there is a trail if a sale is ever disputed.</li>
          <li>If your plan lapses, your records stay and you can still read and export them.</li>
          <li>You can delete your account any time by sending <strong>DELETE ACCOUNT</strong> to the bot and confirming. Your shop and all its records are deleted straight away. Payments already made stay in Paystack's own records, which the law requires them to keep. You can also ask us to do it for you; we do it within 30 days.</li>
          <li>WhatsApp message IDs, used to stop messages being recorded twice, are deleted after 7 days.</li>
          <li>Payment confirmations and refund cases (including who did what and when) are kept with the shop's records, so any question about a payment can be answered from our own records.</li>
        </ul>`,
      ],
      [
        'Your rights',
        `<p>You can ask us to:</p>
        <ul>
          <li><strong>See your information.</strong> Shop owners can get everything any time: <strong>EXPORT ALL</strong> sends a file of every record, and <strong>STATEMENT</strong> a PDF.</li>
          <li><strong>Correct it.</strong> Use <strong>EDIT</strong> or <strong>UNDO</strong> in the chat, or ask us.</li>
          <li><strong>Delete it</strong>, or close your account: send <strong>DELETE ACCOUNT</strong> to the bot.</li>
          <li><strong>Object</strong> to how we use it, or ask us to stop.</li>
        </ul>
        <p>To make a request, ${contactLine()}. We reply within 30 days. If you are unhappy with how we handled it, you can complain to Ghana's Data Protection Commission.</p>`,
      ],
      [
        'Security',
        `<p>Information travels encrypted (HTTPS). We check that every message really comes from WhatsApp and every payment confirmation really comes from Paystack before recording anything, and each shop can only reach its own records. No system is perfectly secure: keep your phone locked, because anyone who can use your WhatsApp can use your Shop Ledger. If we learn of a breach that affects you, we will tell you and the Data Protection Commission as the law requires.</p>`,
      ],
      [
        'Children',
        `<p>Shop Ledger is for people running a business, aged 18 or older. We do not knowingly collect information from children.</p>`,
      ],
      [
        'Changes to this policy',
        `<p>If we change this policy, we will update the date at the top. If a change matters to how your information is used, we will tell shop owners on WhatsApp before it takes effect.</p>`,
      ],
      ['Contact us', `<p>Questions or requests about your information: ${contactLine()}.</p>`],
    ]
  );
}

/** The data-deletion instructions URL Meta asks for when an app is published. */
export function dataDeletionPage(): string {
  return layout(
    'Deleting your data',
    'How to delete your Shop Ledger account and the records in it, or ask us to do it for you. See our <a href="/privacy">Privacy Policy</a> for everything we keep and why.',
    [
      [
        'Delete it yourself, in the chat',
        `<ol>
          <li>Open your Shop Ledger chat on WhatsApp.</li>
          <li>Send <strong>DELETE ACCOUNT</strong>.</li>
          <li>Tap the button to confirm.</li>
        </ol>
        <p>Your shop and all its records are deleted straight away: sales, expenses, stock, customers, debts, schedules and payment links. This can't be undone, so send <strong>EXPORT ALL</strong> first if you want a copy of your records.</p>`,
      ],
      [
        'Ask us to do it',
        `<p>If you can't use the chat (for example you lost the phone), ${contactLine()} from the number on the account, or tell us the shop name and that number. We confirm it's you, delete the account within 30 days, and tell you when it's done.</p>`,
      ],
      [
        'If you are a shop\'s customer',
        `<p>Your name and number in a shop's records belong to that shop. Ask the shop to remove them, or contact us and we will pass your request on and help.</p>`,
      ],
      [
        'What stays',
        `<p>Payments already made stay in Paystack's own records, which the law requires them to keep.</p>`,
      ],
    ]
  );
}

export function termsPage(): string {
  const price = listPrice();
  const fee = parseFloat(process.env.PLATFORM_FEE_PERCENT ?? '3');
  return layout(
    'Terms of Service',
    `These terms are the agreement between you and ${process.env.LEGAL_NAME?.trim() ? `${who()} ("Shop Ledger", "we")` : 'Shop Ledger ("we")'} for using Shop Ledger. Please read them; by using Shop Ledger you agree to them. If you pay a shop through a Shop Ledger link or shop page, section 6 applies to you.`,
    [
      [
        'The service',
        `<p>Shop Ledger lets shop owners keep business records by sending WhatsApp messages: sales, expenses, stock, prices, deliveries, money owed to them and money they owe, with reports, statements and receipts. It also lets shops take payments from customers through payment links and a shop page, processed by Paystack.</p>
        <p>Shop Ledger is a record-keeping tool. It is not accounting, tax, legal or financial advice. Check important figures yourself, and speak to a professional for tax or legal matters.</p>`,
      ],
      [
        'Your account',
        `<ul>
          <li>You must be 18 or older and use Shop Ledger for a genuine business.</li>
          <li>Your account is tied to your WhatsApp number. Anyone who can use your WhatsApp can use your account, so keep your phone secure and tell us at once if you lose it.</li>
          <li>The information you give us, including your shop's name and payout account, must be true and must be yours.</li>
        </ul>`,
      ],
      [
        'Plans, trial and billing',
        `<ul>
          <li>New shops get a 14-day free trial with every feature. No card is needed.</li>
          <li>After the trial, Shop Ledger costs ${price !== null ? `GHS ${Number.isInteger(price) ? price : price.toFixed(2)}` : 'the monthly price shown on our website'} a month, paid in advance through a payment link the bot sends you (<strong>SUBSCRIBE</strong>). Paying early adds a month after your current one ends, so no days are lost.</li>
          <li>Founding sellers keep the price of their first payment for 12 months. After that, or for anyone else, we may change the price; we will tell you on WhatsApp at least 30 days before a new price applies to you.</li>
          <li>There is no automatic renewal: nothing is charged unless you pay. If you don't renew, your plan lapses. Your records are not deleted, and you can still read and export them, but recording new things, payment links and your shop page pause until you renew.</li>
          <li>Plan payments are not refunded for unused days, except where the law requires or we made a billing mistake, in which case we refund the mistake in full.</li>
          <li>Optional setup help (loading your products, prices and existing debts) is agreed separately in the chat before any work starts.</li>
        </ul>`,
      ],
      [
        'Taking payments from customers',
        `<ul>
          <li>Payments are processed by Paystack. To receive them you set a payout account (<strong>PAYOUT</strong>), and Paystack pays your share directly into that MoMo or bank account. Shop Ledger never holds your customers' money. Paystack's own terms also apply, and Paystack may ask for information about your business.</li>
          <li>You receive your full price. The customer pays a service fee of ${fee}% (minimum GHS ${parseFloat(process.env.PLATFORM_FEE_MIN ?? '0.5').toFixed(2)}) on top, shown before they pay; it is kept by Shop Ledger and covers payment processing.</li>
          <li>The sale is between you and your customer. You are responsible for what you sell, its price, delivering it, and dealing with complaints, returns and refunds.</li>
          <li>If a customer disputes a payment or it is reversed (a chargeback), it may be reversed from your payout, and we may share the details of the sale with Paystack to resolve it.</li>
          <li><strong>Double payments.</strong> If a customer pays twice for the same order, Shop Ledger records one payment and asks the customer whether to refund the second one or keep it as a second order (refunded automatically after 48 hours if they don't answer). If it is refunded, Shop Ledger refunds the whole second payment to the customer from its own balance, tells you, and recovers your share of that payment (which reached your account) by deducting it from your next online payments through Shop Ledger; each deduction appears in your records. If it can't be recovered that way within a reasonable time, you agree to pay it back on request, and we may pause your payment links and shop page until it is settled. You can't delete your account while a refund is being recovered.</li>
          <li>Only sell goods and services that are legal in Ghana, and describe them honestly.</li>
        </ul>`,
      ],
      [
        'Acceptable use',
        `<p>Don't use Shop Ledger to:</p>
        <ul>
          <li>break the law, sell illegal or prohibited items, or commit fraud;</li>
          <li>harass people, or send reminders or messages to people who have not dealt with you;</li>
          <li>pretend to be someone else or use someone else's payout account;</li>
          <li>record personal information about people that you have no business reason to keep;</li>
          <li>interfere with the service, try to reach other shops' records, or overload it.</li>
        </ul>
        <p>We may pause or close an account that breaks these rules, and report illegal activity to the authorities.</p>`,
      ],
      [
        'If you pay a shop through Shop Ledger',
        `<ul>
          <li>You are buying from the shop named on the page, not from Shop Ledger. Questions about the goods, delivery, returns and refunds go to that shop.</li>
          <li>The page shows the shop's price, the service fee and the total before you pay. The service fee pays for processing the payment; it is refunded if the payment is reversed in full, and otherwise is not refundable.</li>
          <li>Your payment is processed by Paystack; card and MoMo details go to Paystack, not to us or the shop.</li>
          <li><strong>Paid twice by mistake?</strong> We detect it automatically: the page you return to shows a case number and lets you get the second payment refunded now, or keep it as a second order if you meant to buy twice. If you do nothing, it is refunded automatically after 48 hours to the card or Mobile Money account you paid with. You can follow it at <a href="/help">/help</a> with the case number and the phone number you paid with.</li>
          <li>The details you type are shared with the shop so they know who paid and can contact or deliver to you. See our <a href="/privacy">Privacy Policy</a>.</li>
        </ul>`,
      ],
      [
        'Availability',
        `<p>We work to keep Shop Ledger running, but it depends on WhatsApp, Paystack, mobile networks and other services we don't control, so it may sometimes be slow or unavailable. We may change or improve features. If we ever stop the service, we will give you at least 30 days' notice to export your records.</p>`,
      ],
      [
        'Your records and our responsibility',
        `<ul>
          <li>Your records are yours. You give us permission to store and process them only to provide the service.</li>
          <li>Shop Ledger records what you send it. You are responsible for checking that your records are accurate; use <strong>UNDO</strong> and <strong>EDIT</strong> to fix mistakes.</li>
          <li>As far as the law allows, we are not responsible for indirect losses such as lost profits or lost business, and our total responsibility to you for any claim is limited to the plan fees you paid us in the 3 months before it. Nothing here limits rights you have by law that cannot be limited.</li>
        </ul>`,
      ],
      [
        'Ending the agreement',
        `<p>You can stop using Shop Ledger at any time, and delete your account and all its records by sending <strong>DELETE ACCOUNT</strong> to the bot (see our <a href="/privacy">Privacy Policy</a>). We may close an account that breaks these terms, or that has been unused and unpaid for over 12 months, after warning you on WhatsApp and giving you time to export your records.</p>`,
      ],
      [
        'Changes and law',
        `<p>We may update these terms; the date at the top shows the latest version, and we will tell you on WhatsApp about important changes before they apply. These terms are governed by the laws of Ghana, and the courts of Ghana deal with any dispute we cannot settle by talking first.</p>`,
      ],
      ['Contact us', `<p>${contactLine()[0].toUpperCase()}${contactLine().slice(1)}.</p>`],
    ]
  );
}
