/**
 * Polymorphic pricing: menu documents of different shapes live in one
 * collection, and each type prices itself differently.
 *   pizza  -> basePrice + selected modifier option priceDeltas
 *   drink  -> sizes[] chosen by a "Size" selection
 *   parcel_service -> basePrice (flat)
 * Returns { unitMinor, stockKeys: [{ stockId, qty }] } per order line.
 */
import { badRequest, notFound } from './errors.js';

export function priceLine(item, line) {
  const qty = line.qty;
  if (!Number.isInteger(qty) || qty < 1) throw badRequest(`bad qty for ${line.itemId}`);
  if (!item) throw notFound(`menu item ${line.itemId} not found`);
  if (item.available === false) throw badRequest(`${item.name} is unavailable`);

  const modifiers=line.modifiers || [];
  if(new Set(modifiers.map(m=>`${m.group}:${m.optionId}`)).size!==modifiers.length) throw badRequest('Duplicate modifier');
  for(const m of modifiers) if(m.group!=='Size' && !(item.modifierGroups||[]).some(g=>g.name===m.group)) throw badRequest('Unknown modifier group');
  let unitMinor;
  const stockKeys = [];
  if (item.stockKey) stockKeys.push({ stockId: `${item.restaurantId}:${item.stockKey}`, qty });

  if (item.type === 'drink') {
    const sel = (line.modifiers || []).find((m) => m.group === 'Size');
    if (!sel) throw badRequest(`${item.name} needs a Size selection`);
    const size = (item.sizes || []).find((s) => String(s.ml) === String(sel.optionId));
    if (!size) throw badRequest(`unknown size ${sel.optionId} for ${item.name}`);
    unitMinor = size.price;
    return { unitMinor, stockKeys };
  }

  unitMinor = item.basePrice;
  for (const group of item.modifierGroups || []) {
    const chosen = (line.modifiers || []).filter((m) => m.group === group.name);
    if (group.required && chosen.length < (group.min || 1)) {
      throw badRequest(`${item.name}: group "${group.name}" requires at least ${group.min || 1}`);
    }
    if (chosen.length > (group.max ?? Infinity)) {
      throw badRequest(`${item.name}: group "${group.name}" allows at most ${group.max}`);
    }
    for (const c of chosen) {
      const opt = group.options.find((o) => o.id === c.optionId);
      if (!opt) throw badRequest(`${item.name}: unknown option ${c.optionId} in "${group.name}"`);
      unitMinor += opt.priceDelta || 0;
      if (opt.stockKey) stockKeys.push({ stockId: `${item.restaurantId}:${opt.stockKey}`, qty });
    }
  }
  return { unitMinor, stockKeys };
}

export function aggregateStock(lines) {
  const byStock = new Map();
  for (const { stockKeys } of lines) {
    for (const { stockId, qty } of stockKeys) {
      byStock.set(stockId, (byStock.get(stockId) || 0) + qty);
    }
  }
  return [...byStock.entries()].map(([stockId, qty]) => ({ stockId, qty }));
}
