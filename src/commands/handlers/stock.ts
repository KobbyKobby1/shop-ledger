import { db } from '../../db/pool';
import { adjustStock } from '../../db/products';
import { splitCommand, splitAmountFirst, parseAmount } from '../parser';
import { resolveProduct } from '../names';
import { CommandHandler, afterRecord } from '../types';

/**
 * STOCK ADD <qty> | <product>      (also: "stock add 20 fried rice", "stock add fried rice 20")
 * STOCK REMOVE <qty> | <product>
 */
export const handleStock: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const { command: action, rest: afterAction } = splitCommand(rest);
  const [qtyRaw, productName] = splitAmountFirst(afterAction);
  const qty = qtyRaw ? parseAmount(qtyRaw) : null;

  if (!['ADD', 'REMOVE'].includes(action) || qty === null || !productName) {
    return `Couldn't read that. Format:\nSTOCK ADD <qty> | <product>\nSTOCK REMOVE <qty> | <product>\ne.g. STOCK ADD 20 | Fried Rice`;
  }

  const resolved = await resolveProduct(business.id, productName, rawMessage);
  if ('reply' in resolved) return resolved.reply;
  const { product } = resolved;

  await ctx?.beforeSave?.();

  const delta = action === 'ADD' ? qty : -qty;
  // First STOCK for this product: counting starts now. Sales made before it
  // (e.g. cooked food nobody counted) mustn't eat into the new count.
  // ponytail: undoing one of those earlier sales later still adds it back.
  const { rows: tracked } = await db.query('SELECT 1 FROM stock_movements WHERE product_id = $1 AND voided_at IS NULL LIMIT 1', [product.id]);
  if (!tracked.length) await db.query('UPDATE products SET stock_quantity = 0 WHERE id = $1', [product.id]);
  const updated = await adjustStock(product.id, delta);

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO stock_movements (business_id, product_id, product_name_raw, change_quantity, movement_type, raw_message)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [business.id, product.id, productName, delta, action === 'ADD' ? 'restock' : 'adjustment', rawMessage]
  );

  const newQty = parseFloat(updated.stock_quantity);
  const warning = newQty < 0 ? '\n⚠️ That puts it below zero. A sale or stock change may have been typed wrong: send UNDO to check.' : '';

  return afterRecord(
    `✅ Stock updated: you now have *${newQty} ${product.name}*.${warning}`,
    'stock',
    rows[0].id
  );
};
