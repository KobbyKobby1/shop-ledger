import { db } from './pool';
import { closestMatch } from '../commands/parser';

export interface Product {
  id: number;
  business_id: number;
  name: string;
  unit: string | null;
  price: string | null; // legacy single price, moved into product_prices; use getPrices()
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

export interface ProductPrice {
  price: number;
  label: string | null; // size name, e.g. "large"
}

/** A product's prices, cheapest first. */
export async function getPrices(productId: number): Promise<ProductPrice[]> {
  const { rows } = await db.query<{ price: string; label: string | null }>(
    'SELECT price, label FROM product_prices WHERE product_id = $1 ORDER BY price',
    [productId]
  );
  return rows.map((r) => ({ price: parseFloat(r.price), label: r.label }));
}

/** Replaces a product's whole price list (PRICE jollof 30 40 50). */
export async function setPrices(productId: number, prices: { price: number; label?: string }[]): Promise<void> {
  await db.query('DELETE FROM product_prices WHERE product_id = $1', [productId]);
  for (const p of prices) await addPrice(productId, p.price, p.label);
}

/** Adds one price to a product's list; keeps an existing size name unless a new one is given. */
export async function addPrice(productId: number, price: number, label?: string): Promise<void> {
  await db.query(
    `INSERT INTO product_prices (product_id, price, label) VALUES ($1, $2, $3)
     ON CONFLICT (product_id, price) DO UPDATE SET label = COALESCE(EXCLUDED.label, product_prices.label)`,
    [productId, price, label ?? null]
  );
}

/** One price on a product's list, found by its amount or its size name. */
export type PriceMatch = { price: number } | { label: string };

async function findPriceId(productId: number, match: PriceMatch): Promise<string | null> {
  const { rows } =
    'price' in match
      ? await db.query<{ id: string }>('SELECT id FROM product_prices WHERE product_id = $1 AND price = $2', [productId, match.price])
      : await db.query<{ id: string }>('SELECT id FROM product_prices WHERE product_id = $1 AND lower(label) = lower($2)', [
          productId,
          match.label,
        ]);
  return rows[0]?.id ?? null;
}

/** Changes one price (keeping its size name). Returns false if there's no such price. */
export async function changePrice(productId: number, match: PriceMatch, newPrice: number): Promise<boolean> {
  const id = await findPriceId(productId, match);
  if (!id) return false;
  // If the new amount is already on the list as another entry, this one replaces it.
  await db.query('DELETE FROM product_prices WHERE product_id = $1 AND price = $2 AND id <> $3', [productId, newPrice, id]);
  await db.query('UPDATE product_prices SET price = $2 WHERE id = $1', [id, newPrice]);
  return true;
}

/** Removes one price from a product's list. Returns false if there's no such price. */
export async function removePrice(productId: number, match: PriceMatch): Promise<boolean> {
  const id = await findPriceId(productId, match);
  if (!id) return false;
  await db.query('DELETE FROM product_prices WHERE id = $1', [id]);
  return true;
}

/** Every named size in the shop ("jollof" + "large"), for reading "sold 2 large jollof". */
export async function sizedProducts(businessId: number): Promise<{ product: string; label: string }[]> {
  const { rows } = await db.query<{ product: string; label: string }>(
    `SELECT p.name AS product, pp.label FROM product_prices pp JOIN products p ON p.id = pp.product_id
     WHERE p.business_id = $1 AND pp.label IS NOT NULL`,
    [businessId]
  );
  return rows;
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
