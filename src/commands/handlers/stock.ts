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
  const updated = await adjustStock(product.id, delta);

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO stock_movements (business_id, product_id, product_name_raw, change_quantity, movement_type, raw_message)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [business.id, product.id, productName, delta, action === 'ADD' ? 'restock' : 'adjustment', rawMessage]
  );

  const newQty = parseFloat(updated.stock_quantity);
  const warning = newQty < 0 ? '\n⚠️ Stock is negative — check your records.' : '';

  return afterRecord(
    `Stock change #${rows[0].id} recorded\n${product.name}: ${newQty} in stock${warning}`,
    'stock',
    rows[0].id
  );
};
