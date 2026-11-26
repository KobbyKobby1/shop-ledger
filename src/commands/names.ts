import { Product, findProductByName, findOrCreateProduct, similarProductName, sizedProducts } from '../db/products';
import { Customer, findCustomerByName, findOrCreateCustomer, similarCustomerName } from '../db/customers';
import { CREDIT_WORDS } from '../db/credit';
import { db } from '../db/pool';
import { closestMatch, unquote } from './parser';
import { Reply, didYouMean } from './types';

// Payment words recognised even before a shop has used them.
const COMMON_PAYMENTS = ['cash', 'momo', 'mobile money', 'card', 'bank', 'transfer', 'bank transfer', 'pos'];

/** The shop's product and customer names and payment words, for reading sales typed without separators. */
export async function knownSaleWords(
  businessId: number
): Promise<{ products: string[]; customers: string[]; payments: string[] }> {
  const [products, customers, payments, sized] = await Promise.all([
    db.query<{ name: string }>('SELECT name FROM products WHERE business_id = $1', [businessId]),
    db.query<{ name: string }>('SELECT name FROM customers WHERE business_id = $1', [businessId]),
    db.query<{ name: string }>(
      'SELECT DISTINCT payment_method AS name FROM sales WHERE business_id = $1 AND voided_at IS NULL AND payment_method IS NOT NULL',
      [businessId]
    ),
    sizedProducts(businessId),
  ]);
  return {
    // Sized names count as products too, so "large jollof ama" splits as
    // product "large jollof" + customer "ama" (the sale then reads the size).
    products: [...products.rows.map((r) => r.name), ...sized.flatMap((s) => [`${s.label} ${s.product}`, `${s.product} ${s.label}`])],
    customers: customers.rows.map((r) => r.name),
    payments: [...COMMON_PAYMENTS, ...CREDIT_WORDS, ...payments.rows.map((r) => r.name)],
  };
}

/** Longest name for a new product, and for a size name on a price (PRICE jollof large 50). */
export const MAX_PRODUCT_NAME = 80;
export const MAX_SIZE_LABEL = 40;

/**
 * Finds the product the owner meant, creating it if it's genuinely new. If the
 * name looks like a typo of an existing product ("fried rce"), returns a
 * "did you mean Fried Rice?" reply instead, so typos don't create duplicates.
 * A name typed in "quotes" skips the check.
 */
export async function resolveProduct(
  businessId: number,
  typed: string,
  rawMessage: string
): Promise<{ product: Product } | { reply: Reply }> {
  const { name, exact } = unquote(typed);
  const existing = await findProductByName(businessId, name);
  if (existing) return { product: existing };
  if (!exact) {
    const match = await similarProductName(businessId, name);
    if (match) return { reply: didYouMean(rawMessage, typed, match, 'product', true) };
  }
  // A new product's name shows on receipts and the shop page: keep it to a line or two.
  if (name.length > MAX_PRODUCT_NAME) {
    return { reply: { text: `That product name is ${name.length} characters long. Please keep it to ${MAX_PRODUCT_NAME} or fewer, e.g. "Waakye family pack", so it fits on receipts and your shop page.` } };
  }
  return { product: await findOrCreateProduct(businessId, name) };
}

/**
 * Same for customers. A misspelled customer on a credit sale would split one
 * person's debt across two names. With `createIfNew` false (PAID, OWED), an
 * unknown name with no close match returns { customer: null }.
 */
export async function resolveCustomer(
  businessId: number,
  typed: string,
  rawMessage: string,
  createIfNew: boolean
): Promise<{ customer: Customer | null } | { reply: Reply }> {
  const { name, exact } = unquote(typed);
  const existing = await findCustomerByName(businessId, name);
  if (existing) return { customer: existing };
  if (!exact) {
    const match = await similarCustomerName(businessId, name);
    if (match) return { reply: didYouMean(rawMessage, typed, match, 'customer', createIfNew) };
  }
  return { customer: createIfNew ? await findOrCreateCustomer(businessId, name) : null };
}

export interface Supplier {
  id: number;
  name: string;
}

/**
 * Same for suppliers (payables), so "Mama Ngozi" and "mama ngozy" stay one
 * supplier. With `createIfNew` false (PAID TO, OWING), an unknown name with no
 * close match returns { supplier: null }.
 */
export async function resolveSupplier(
  businessId: number,
  typed: string,
  rawMessage: string,
  createIfNew: boolean
): Promise<{ supplier: Supplier | null } | { reply: Reply }> {
  const { name, exact } = unquote(typed);
  const { rows } = await db.query<Supplier>('SELECT id, name FROM suppliers WHERE business_id = $1', [businessId]);
  const existing = rows.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (existing) return { supplier: existing };
  if (!exact) {
    const match = closestMatch(name, rows.map((s) => s.name));
    if (match) return { reply: didYouMean(rawMessage, typed, match, 'supplier', createIfNew) };
  }
  if (!createIfNew) return { supplier: null };
  // ON CONFLICT: two messages creating the same new supplier at once both get the one row.
  const created = await db.query<Supplier>(
    `INSERT INTO suppliers (business_id, name) VALUES ($1, $2)
     ON CONFLICT (business_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id, name`,
    [businessId, name]
  );
  return { supplier: created.rows[0] };
}
