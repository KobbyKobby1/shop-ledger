import { db } from './pool';

export interface Business {
  id: number;
  owner_whatsapp_number: string;
  name: string;
  created_at: Date;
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
