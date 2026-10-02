import { db } from './pool';
import { closestMatch } from '../commands/parser';

export interface Product {
  id: number;
  business_id: number;
  name: string;
  unit: string | null;
  price: string | null; // numeric comes back as string from pg
  stock_quantity: string;
  created_at: Date;
  updated_at: Date;
}

export async function findProductByName(businessId: number, name: string): Promise<Product | null> {
  const { rows } = await db.query<Product>(
    'SELECT * FROM products WHERE business_id = $1 AND lower(name) = lower($2)',
    [businessId, name]
  );
  return rows[0] ?? null;
}

/** Creates the product if it doesn't exist yet. Does not change stock. */
export async function findOrCreateProduct(businessId: number, name: string): Promise<Product> {
  const existing = await findProductByName(businessId, name);
  if (existing) return existing;

  // ON CONFLICT: two messages creating the same new product at once both get the one row.
  const { rows } = await db.query<Product>(
    `INSERT INTO products (business_id, name)
     VALUES ($1, $2)
     ON CONFLICT (business_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING *`,
    [businessId, name]
  );
  return rows[0];
}

/** An existing product name that `name` is probably a typo of, or null. */
export async function similarProductName(businessId: number, name: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>('SELECT name FROM products WHERE business_id = $1', [businessId]);
  return closestMatch(name, rows.map((r) => r.name));
}

/** Adjusts stock_quantity by delta (positive or negative) and returns the new row. */
export async function adjustStock(productId: number, delta: number): Promise<Product> {
  const { rows } = await db.query<Product>(
    `UPDATE products
     SET stock_quantity = stock_quantity + $2, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [productId, delta]
  );
  return rows[0];
}
