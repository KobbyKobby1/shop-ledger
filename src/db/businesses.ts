import { db } from './pool';

export interface Business {
  id: number;
  owner_whatsapp_number: string;
  name: string;
  created_at: Date;
  trial_ends_at: Date;
  paid_until: Date | null;
  plan_price: string | null; // locked at the first payment
  paystack_subaccount: string | null;
  slug: string | null;
  payments_paused: boolean; // set by staff, e.g. during an unresolved refund case
  autorenew: boolean; // card auto-renew, switched on only by the seller
  renew_auth: string | null; // reusable card authorization from their last card payment for Pro
  renew_card: string | null; // "Visa ending 4081"
  renew_period: 'week' | 'month' | 'quarter' | null;
}

export async function findBusinessByPhone(phone: string): Promise<Business | null> {
  const { rows } = await db.query<Business>(
    'SELECT * FROM businesses WHERE owner_whatsapp_number = $1',
    [phone]
  );
  return rows[0] ?? null;
}

export async function createBusiness(phone: string, name: string): Promise<Business> {
  const { rows } = await db.query<Business>(
    `INSERT INTO businesses (owner_whatsapp_number, name)
     VALUES ($1, $2)
     ON CONFLICT (owner_whatsapp_number) DO UPDATE SET name = EXCLUDED.name
     RETURNING *`,
    [phone, name]
  );
  return rows[0];
}
