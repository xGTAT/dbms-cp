/**
 * MongoDB repository for the menu service.
 * Collections: menu_items, stock, reservations, processed_commands.
 * All multi-write operations run in a multi-document transaction, which
 * requires MongoDB to run as a replica set (the compose file runs rs0).
 */
import { MongoClient } from 'mongodb';
import { outOfStock, notFound } from './errors.js';
import { priceLine, aggregateStock } from './pricing.js';

export async function connectMongo(uri) {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();
  await Promise.all([
    db.collection('menu_items').createIndex({ restaurantId: 1, type: 1 }),
    db.collection('menu_items').createIndex({ 'modifierGroups.options.stockKey': 1 }),
    db.collection('reservations').createIndex({ orderId: 1 }),
  ]);
  try { await db.collection('reservations').dropIndex('expiresAt_1'); } catch(e) { if(![26,27].includes(e.code)) throw e; }
  return makeMongoRepo({ client, db });
}

export function makeMongoRepo({ client, db }) {
  const items = db.collection('menu_items');
  const stock = db.collection('stock');
  const reservations = db.collection('reservations');
  const processed = db.collection('processed_commands');
  const restaurants = db.collection('restaurants');

  async function seed({ menuItems, stockLevels, restaurants: rs }) {
    await restaurants.deleteMany({});
    if (rs?.length) await restaurants.insertMany(rs);
    await items.deleteMany({});
    await stock.deleteMany({});
    await reservations.deleteMany({});
    await processed.deleteMany({});
    await db.collection('reservation_summaries').deleteMany({});
    if (menuItems?.length) await items.insertMany(menuItems);
    if (stockLevels?.length) await stock.insertMany(stockLevels);
  }

  async function getMenu(restaurantId) {
    return items.find({ restaurantId }).toArray();
  }

  async function getStockLevels() {
    return stock.find({}).toArray();
  }

  /**
   * Reserve stock for an order. Idempotent per orderId: a replay returns the
   * original outcome without touching stock again.
   */
  async function reserveStock({ orderId, lines, reservationTtlSec = 900 }) {
    const existingSummary = await db.collection('reservation_summaries').findOne({ _id: orderId });
    if (existingSummary) {
      return { totalMinor: existingSummary.totalMinor, reservations: existingSummary.needed, replayed: true };
    }
    const priced = await priceOrderLines(lines);
    const needed = aggregateStock(priced.pricedLines);
    const expiresAt = new Date(Date.now() + reservationTtlSec * 1000);

    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        for (const { stockId, qty } of needed) {
          const r = await stock.updateOne(
            { _id: stockId, $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, qty] } },
            { $inc: { reserved: qty } },
            { session },
          );
          if (r.modifiedCount === 0) throw outOfStock(`${stockId} cannot cover qty ${qty}`);
        }
        if (needed.length) {
          await reservations.insertMany(
            needed.map(({ stockId, qty }) => ({
              _id: `reservation_${orderId}_${stockId}`,
              orderId, stockId, qty, status: 'RESERVED', expiresAt,
            })),
            { session },
          );
        }
        await db.collection('reservation_summaries').insertOne(
          { _id: orderId, totalMinor: priced.totalMinor, needed }, { session },
        );
        await processed.updateOne(
          { _id: `${orderId}:RESERVE_STOCK:DO` },
          { $setOnInsert: { processedAt: new Date() } },
          { upsert: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
    return { totalMinor: priced.totalMinor, reservations: needed, replayed: false };
  }

  async function priceOrderLines(lines) {
    const pricedLines = [];
    let totalMinor = 0;
    for (const line of lines) {
      const item = await items.findOne({ _id: line.itemId });
      const priced = priceLine(item, line);
      pricedLines.push({ ...line, ...priced });
      totalMinor += priced.unitMinor * line.qty;
    }
    return { pricedLines, totalMinor };
  }

  /** Release (compensation). Idempotent: already-released orders no-op. */
  async function releaseStock({ orderId }) {
    const session = client.startSession();
    let released = 0;
    try {
      await session.withTransaction(async () => {
        const held = await reservations.find({ orderId, status: 'RESERVED' }, { session }).toArray();
        for (const r of held) {
          await reservations.updateOne(
            { _id: r._id, status: 'RESERVED' },
            { $set: { status: 'RELEASED', releasedAt: new Date() } },
            { session },
          );
          await stock.updateOne({ _id: r.stockId }, { $inc: { reserved: -r.qty } }, { session });
          released += 1;
        }
        await processed.updateOne(
          { _id: `${orderId}:RESERVE_STOCK:UNDO` },
          { $setOnInsert: { processedAt: new Date() } },
          { upsert: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
    return { released };
  }

  async function consumeStock({ orderId }) {
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        const held = await reservations.find({ orderId, status: 'RESERVED' }, { session }).toArray();
        for (const r of held) {
          await reservations.updateOne({ _id:r._id, status:'RESERVED' }, { $set:{status:'CONSUMED'} }, { session });
          await stock.updateOne({ _id:r.stockId }, { $inc:{reserved:-r.qty,onHand:-r.qty} }, { session });
        }
      });
    } finally { await session.endSession(); }
    return { ok:true };
  }
  async function close() { await client.close(); }

  /** Admin stock edit: set absolute on-hand; reserved is never touched here. */
  async function setStock({ stockId, onHand }) {
    const r = await stock.findOneAndUpdate(
      { _id: stockId },
      { $set: { onHand } },
      { returnDocument: 'after' },
    );
    if (!r) throw notFound(`no stock row ${stockId}`);
    return r;
  }
  async function listRestaurants() { return restaurants.find({ status: { $ne: 'hidden' } }).toArray(); }
  async function getRestaurant(id) { return restaurants.findOne({ _id: id }); }
  async function putRestaurant(r) { await restaurants.replaceOne({ _id: r._id }, r, { upsert: true }); return r; }
  async function putItem(i) { await items.replaceOne({ _id: i._id }, i, { upsert: true }); return i; }
  async function getItem(id) { return items.findOne({ _id: id }); }
  async function removeItem(id) { await items.deleteOne({ _id: id }); return { ok: true }; }
  return { listRestaurants, getRestaurant, putRestaurant, putItem, getItem, removeItem, seed, getMenu, getStockLevels, reserveStock, releaseStock, priceOrderLines, consumeStock, setStock, close };
}
