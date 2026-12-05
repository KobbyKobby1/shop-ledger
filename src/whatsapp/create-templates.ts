// Submits Shop Ledger's message templates to Meta for approval: npm run templates
// Needs WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in .env. Approval
// usually takes minutes to a day; check WhatsApp Manager > Message templates.
// Once approved, set each template's env var (printed below) to its name.
import dotenv from 'dotenv';
import { CUSTOMER_TEMPLATES, TEMPLATES } from './notify';
import { publicUrl } from '../payments/pages';

dotenv.config();

const { WHATSAPP_TOKEN, WHATSAPP_BUSINESS_ACCOUNT_ID, WHATSAPP_API_VERSION = 'v20.0' } = process.env;

async function main() {
  if (!WHATSAPP_TOKEN || !WHATSAPP_BUSINESS_ACCOUNT_ID) {
    console.error('Set WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in .env first.');
    process.exit(1);
  }
  const owner = Object.values(TEMPLATES).map((t) => ({
    name: t.name,
    env: t.env,
    category: 'UTILITY',
    components: [
      { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: t.buttonText }] },
    ],
  }));
  // Customer alerts: a button to the shop page (the slug completes the
  // address) and one to stop them. Meta needs an https address it can reach.
  const shopPages = `${publicUrl()}/s/`;
  const customer = Object.values(CUSTOMER_TEMPLATES).map((t) => ({
    name: t.name,
    env: t.env,
    category: t.category,
    components: [
      { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'URL', text: t.urlButtonText, url: `${shopPages}{{1}}`, example: [`${shopPages}${t.urlExample}`] },
          { type: 'QUICK_REPLY', text: t.stopButtonText },
        ],
      },
    ],
  }));
  if (!shopPages.startsWith('https://')) console.log(`! PUBLIC_URL isn't https: Meta will reject the ${customer.map((t) => t.name).join(', ')} button address.`);

  for (const t of [...owner, ...customer]) {
    const res = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: t.name,
        language: process.env.WHATSAPP_TEMPLATE_LANG ?? 'en',
        category: t.category,
        components: t.components,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { message?: string; error_user_msg?: string } };
    if (res.ok) console.log(`✓ ${t.name}: submitted (${json.status ?? 'PENDING'}). When approved, set ${t.env}=${t.name}`);
    else console.log(`✗ ${t.name}: ${json.error?.error_user_msg ?? json.error?.message ?? res.status} (if it already exists, just set ${t.env}=${t.name})`);
  }
}

main();
