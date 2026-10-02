import { db } from './pool';
import { closestMatch } from '../commands/parser';

export interface Customer {
  id: number;
  business_id: number;
  name: string;
  phone: string | null;
  created_at: Date;
}

export async function findCustomerByName(businessId: number, name: string): Promise<Customer | null> {
  const { rows } = await db.query<Customer>(
    'SELECT * FROM customers WHERE business_id = $1 AND lower(name) = lower($2)',
    [businessId, name]
  );
  return rows[0] ?? null;
}

/** An existing customer name that `name` is probably a typo of, or null. */
export async function similarCustomerName(businessId: number, name: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>('SELECT name FROM customers WHERE business_id = $1', [businessId]);
  return closestMatch(name, rows.map((r) => r.name));
}

export async function findOrCreateCustomer(
  businessId: number,
  name: string,
  phone?: string | null
): Promise<Customer> {
  const existing = await findCustomerByName(businessId, name);
  if (existing) {
    // If we now have a phone number and didn't before, save it.
    if (phone && !existing.phone) {
      const { rows } = await db.query<Customer>(
        'UPDATE customers SET phone = $2 WHERE id = $1 RETURNING *',
        [existing.id, phone]
      );
      return rows[0];
    }
    return existing;
  }

  // ON CONFLICT: two messages creating the same new customer at once both get the one row.
  const { rows } = await db.query<Customer>(
    `INSERT INTO customers (business_id, name, phone)
     VALUES ($1, $2, $3)
     ON CONFLICT (business_id, name) DO UPDATE SET phone = COALESCE(customers.phone, EXCLUDED.phone)
     RETURNING *`,
    [businessId, name, phone ?? null]
  );
  return rows[0];
}
