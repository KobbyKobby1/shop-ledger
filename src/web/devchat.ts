import express, { Router } from 'express';
import { db } from '../db/pool';
import { handleIncomingMessage } from '../commands/router';
import { devOutbox, sendWhatsAppMessage } from '../whatsapp/client';
import { CUSTOMER_TEMPLATES, TEMPLATES, touchOwner } from '../whatsapp/notify';
import { internationalPhone } from '../commands/parser';

/**
 * A template the way the phone shows it: its approved wording with the values
 * filled in, its button names, and the shop link as a real link.
 */
function asPhoneShows(m: (typeof devOutbox)[number]) {
  const t = m.template;
  const def = t && [...Object.values(TEMPLATES), ...Object.values(CUSTOMER_TEMPLATES)].find((d) => d.name === t.name);
  if (!t || !def) return { text: m.reply.text, options: m.reply.options ?? [], template: false, link: null };
  const text = def.body.replace(/\{\{(\d+)\}\}/g, (_: string, n: string) => t.params[Number(n) - 1] ?? '');
  const buttonText = 'buttonText' in def ? def.buttonText : 'stopButtonText' in def ? def.stopButtonText : null;
  return {
    text,
    options: (m.reply.options ?? []).map((o) => ({ ...o, title: buttonText ?? o.title })),
    template: true,
    link: t.url && 'urlButtonText' in def ? { title: def.urlButtonText, href: t.url } : null,
  };
}

// The chat simulator: <PUBLIC_URL>/dev, on only with DEV_CHAT=on. You type as
// any phone number and get the bot's replies, buttons and files in the
// browser, so every command can be tried without WhatsApp. Nothing is sent to
// WhatsApp while it's on (see devMode in client.ts); payment alerts and
// reminders show up in the same chat.
// NEVER switch it on for a public server: anyone could type as any shop.

export const devChatRouter = Router();
devChatRouter.use('/dev', express.json({ limit: '10kb' }));

// 0547307078 and 233547307078 are the same phone, as they are on real WhatsApp.
const toPhone = (p: unknown) => (typeof p === 'string' ? internationalPhone(p) : null);

/** One message from the "phone", handled exactly as the webhook would. */
devChatRouter.post('/dev/send', async (req, res) => {
  const phone = toPhone(req.body?.phone);
  const text = req.body?.text;
  if (!phone || typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'phone and text needed' });
  try {
    await touchOwner(phone);
    await sendWhatsAppMessage(phone, await handleIncomingMessage(phone, text.slice(0, 4096)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Dev chat failed:', err);
    res.status(500).json({ error: String(err) });
  }
});

/** Everything "sent" to a phone since message `after`: replies, alerts, files. */
devChatRouter.get('/dev/outbox', (req, res) => {
  const phone = toPhone(String(req.query.phone ?? '')) ?? '';
  const after = Number(req.query.after ?? 0);
  res.json(
    devOutbox
      .filter((m) => m.to === phone && m.id > after)
      .map((m) => ({
        id: m.id,
        document: m.reply.document
          ? {
              filename: m.reply.document.filename,
              href: `data:${m.reply.document.mimeType ?? 'application/pdf'};base64,${m.reply.document.data.toString('base64')}`,
            }
          : null,
        ...asPhoneShows(m),
        image: m.image ? `data:${m.image.mimeType};base64,${m.image.data.toString('base64')}` : null,
      }))
  );
});

/** Shortcuts for things that otherwise take days: age records, end the trial, start over. */
devChatRouter.post('/dev/tools', async (req, res) => {
  const phone = toPhone(req.body?.phone);
  const action = req.body?.action;
  if (!phone) return res.status(400).json({ error: 'phone needed' });
  const { rows } = await db.query<{ id: string }>('SELECT id FROM businesses WHERE owner_whatsapp_number = $1', [phone]);
  const id = rows[0]?.id;
  if (action === 'reset') {
    await db.query('DELETE FROM businesses WHERE owner_whatsapp_number = $1', [phone]);
    await db.query('DELETE FROM conversation_state WHERE phone = $1', [phone]);
    return res.json({ done: 'Shop deleted. Send any message to sign up again.' });
  }
  if (!id) return res.status(400).json({ error: 'Sign up first.' });
  if (action === 'age') {
    // Move every record 15 days back: debts become overdue, deliveries stale, promises broken.
    for (const t of ['sales', 'expenses', 'credit_payments', 'supplier_payments', 'stock_movements', 'deliveries']) {
      await db.query(`UPDATE ${t} SET created_at = created_at - interval '15 days' WHERE business_id = $1`, [id]);
    }
    await db.query(`UPDATE payment_promises SET promised_for = promised_for - 15 WHERE business_id = $1`, [id]);
    await db.query(`UPDATE daily_closes SET day = day - 15 WHERE business_id = $1`, [id]);
    return res.json({ done: 'Records moved 15 days back. Try X or OWED.' });
  }
  if (action === 'endtrial') {
    await db.query(`UPDATE businesses SET trial_ends_at = now() - interval '1 minute', paid_until = NULL WHERE id = $1`, [id]);
    return res.json({ done: 'Trial ended (only matters when PLAN_PRICE_GHS is set). Try recording a sale, then SUBSCRIBE.' });
  }
  if (action === 'quiet') {
    await db.query(`UPDATE businesses SET last_message_at = now() - interval '2 days' WHERE id = $1`, [id]);
    return res.json({ done: 'Marked as silent for 2 days: the next alert goes as a template.' });
  }
  res.status(400).json({ error: 'unknown action' });
});

devChatRouter.get('/dev', (_req, res) => {
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Shop Ledger simulator</title>
<style>
  :root { --ink:#1e2a55; --soft:#5a6488; --chat:#e9e3d8; --me:#dcf3e3; --bot:#fff; --rule:#c9cee0; --gold:#c9890a; --ground:#eef0f6; }
  @media (prefers-color-scheme: dark) { :root { --ink:#e6e9f5; --soft:#a3abc8; --chat:#161b36; --me:#1f4a35; --bot:#232a4f; --rule:#39416a; --ground:#10142a; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--ground); color:var(--ink); font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  .wrap { max-width:30rem; margin:0 auto; height:100vh; display:flex; flex-direction:column; padding:0.75rem; gap:0.5rem; }
  header { display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; }
  header b { margin-right:auto; }
  input, button, select { font:inherit; color:var(--ink); }
  input, select { padding:0.5rem 0.625rem; border:1px solid var(--rule); border-radius:0.5rem; background:var(--bot); }
  button { padding:0.5rem 0.75rem; border:1px solid var(--rule); border-radius:0.5rem; background:var(--bot); cursor:pointer; }
  #log { flex:1; overflow-y:auto; background:var(--chat); border-radius:0.75rem; padding:0.75rem; display:flex; flex-direction:column; gap:0.5rem; }
  .msg { max-width:88%; padding:0.5rem 0.75rem; border-radius:0.75rem; white-space:pre-wrap; overflow-wrap:anywhere; }
  .me { align-self:flex-end; background:var(--me); }
  .bot { align-self:flex-start; background:var(--bot); }
  .note { align-self:center; font-size:0.8125rem; color:var(--soft); text-align:center; }
  .opts { display:flex; flex-wrap:wrap; gap:0.375rem; margin-top:0.5rem; }
  .opts button { padding:0.25rem 0.625rem; font-size:0.875rem; border-radius:1rem; color:#0b6bcb; }
  .msg a { color:#0b6bcb; }
  form { display:flex; gap:0.5rem; }
  form input { flex:1; }
  .tools { display:flex; gap:0.375rem; flex-wrap:wrap; font-size:0.8125rem; }
  .tools button { padding:0.25rem 0.5rem; }
</style></head><body><div class="wrap">
<header><b>Shop Ledger simulator</b>
  <label>Phone <input id="phone" value="233550000001" size="13" inputmode="numeric"></label></header>
<div class="tools">
  <button data-a="age">Age records 15 days</button><button data-a="endtrial">End trial</button>
  <button data-a="quiet">Silent 2 days</button><button data-a="reset">Delete this shop</button>
  <a href="/" target="_blank">Home page</a>
</div>
<div id="log" aria-live="polite"></div>
<form id="f"><input id="t" placeholder="Type like a shop owner, e.g. sold 2 jollof to Ama for 60 momo" autocomplete="off" autofocus><button>Send</button></form>
</div>
<script>
  var log = document.getElementById('log'), phone = document.getElementById('phone'), after = 0;
  var esc = function (s) { return s.replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  var links = function (s) { return esc(s).replace(/(https?:\\/\\/[^\\s]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); };
  function add(cls, html) { var d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; }
  function note(t) { add('note', esc(t)); }
  function send(text) {
    add('me', esc(text));
    fetch('/dev/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: phone.value, text: text }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.error) note('Error: ' + j.error); poll(); });
  }
  function poll() {
    fetch('/dev/outbox?phone=' + encodeURIComponent(phone.value) + '&after=' + after).then(function (r) { return r.json(); }).then(function (msgs) {
      msgs.forEach(function (m) {
        after = Math.max(after, m.id);
        // *bold* the way WhatsApp shows it.
        var html = links(m.text).replace(/\\*([^*\\n]+)\\*/g, '<b>$1</b>')
          .replace(/\\x60{3}\\n?([\\s\\S]*?)\\n?\\x60{3}/g, '<pre style="margin:4px 0;font:13px/1.45 ui-monospace,Consolas,monospace;white-space:pre">$1</pre>');
        if (m.image) html = '<img src="' + m.image + '" alt="" style="display:block;max-width:220px;border-radius:8px;margin-bottom:6px">' + html;
        if (m.link) html += '<div class="opts"><a class="urlbtn" href="' + esc(m.link.href) + '" target="_blank" rel="noopener">↗ ' + esc(m.link.title) + '</a></div>';
        if (m.template) html = '<small style="display:block;opacity:.6;margin-bottom:4px">Template message</small>' + html;
        if (m.document) html += '<div class="opts"><a download="' + esc(m.document.filename) + '" href="' + m.document.href + '">📎 ' + esc(m.document.filename) + '</a></div>';
        if (m.options.length) html += '<div class="opts">' + m.options.map(function (o) { return '<button type="button" data-id="' + esc(o.id) + '" title="' + esc(o.description || o.id) + '">' + esc(o.title) + '</button>'; }).join('') + '</div>';
        add('bot', html);
      });
    });
  }
  log.addEventListener('click', function (e) { var b = e.target.closest('button[data-id]'); if (b) send(b.dataset.id); });
  document.getElementById('f').addEventListener('submit', function (e) { e.preventDefault(); var t = document.getElementById('t'); if (t.value.trim()) { send(t.value); t.value = ''; } });
  document.querySelector('.tools').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-a]'); if (!b) return;
    if (b.dataset.a === 'reset' && !confirm('Delete this shop and all its records?')) return;
    fetch('/dev/tools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: phone.value, action: b.dataset.a }) })
      .then(function (r) { return r.json(); }).then(function (j) { note(j.done || j.error); });
  });
  phone.addEventListener('change', function () { log.innerHTML = ''; after = 0; note('Now typing as ' + phone.value); poll(); });
  setInterval(poll, 2500); // payment alerts arrive on their own
  note('Typing as ' + phone.value + '. Nothing is sent to WhatsApp while the simulator is on.');
  poll();
</script></body></html>`);
});

