import { Product, findProductByName, findOrCreateProduct, similarProductName } from '../db/products';
import { Customer, findCustomerByName, findOrCreateCustomer, similarCustomerName } from '../db/customers';
import { CREDIT_WORDS } from '../db/credit';
import { db } from '../db/pool';
import { unquote } from './parser';

// Payment words recognised even before a shop has used them.
const COMMON_PAYMENTS = ['cash', 'momo', 'mobile money', 'card', 'bank', 'transfer', 'bank transfer', 'pos'];

/** The shop's product and customer names and payment words, for reading sales typed without separators. */
export async function knownSaleWords(
  businessId: number
): Promise<{ products: string[]; customers: string[]; payments: string[] }> {
  const [products, customers, payments] = await Promise.all([
    db.query<{ name: string }>('SELECT name FROM products WHERE business_id = $1', [businessId]),
    db.query<{ name: string }>('SELECT name FROM customers WHERE business_id = $1', [businessId]),
    db.query<{ name: string }>(
      'SELECT DISTINCT payment_method AS name FROM sales WHERE business_id = $1 AND payment_method IS NOT NULL',
      [businessId]
    ),
  ]);
  return {
    products: products.rows.map((r) => r.name),
    customers: customers.rows.map((r) => r.name),
    payments: [...COMMON_PAYMENTS, ...CREDIT_WORDS, ...payments.rows.map((r) => r.name)],
  };
}
import { Reply, didYouMean } from './types';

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
