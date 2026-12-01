import { chromium } from 'playwright';
const B = 'http://localhost:3000';
const OLD = '67fbfd90-0077-44a2-b8b3-8ea82400d6d2';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(B + '/#account');
await page.fill('input[name=email]', 'qa-rider@example.test');
await page.fill('input[name=password]', 'QaRider12345!');
await page.click('#go');
await page.waitForTimeout(2000);
const setup = await page.evaluate(async () => {
  const me = await (await fetch('/api/me')).json();
  const a = me.user.addresses.find((x) => x.label === 'Work');
  const rests = await (await fetch('/api/restaurants')).json();
  const list = (rests.restaurants || rests).filter((r) => r._id !== 'rest_42' && r.status !== 'hidden');
  let pick = null, item = null;
  for (const r of list) {
    const d = Math.hypot(a.lat - r.lat, (a.lng - r.lng) * Math.cos(r.lat * Math.PI / 180)) * 111000;
    if (d > 9000) continue;
    const m = await (await fetch('/api/restaurants/' + r._id)).json();
    const items = (m.items || m.menu || []).filter((i) => i.available !== false);
    if (items.length) { pick = r; item = items[0]; break; }
  }
  if (!pick) return { err: 'no restaurant' };
  const line = { signature: JSON.stringify({ itemId: item._id, modifiers: [] }), itemId: item._id, name: item.name, restaurantId: pick._id, restaurantName: pick.name, modifiers: [], qty: 2, unitMinor: item.basePrice ?? item.sizes?.[0]?.price ?? 0, veg: (item.tags || []).includes('veg') };
  localStorage.setItem('gather-cart', JSON.stringify([line]));
  return { rest: pick.name, rid: pick._id, item: item.name, unitMinor: line.unitMinor };
});
console.log('setup:', JSON.stringify(setup));
await page.reload();
await page.waitForTimeout(1500);
await page.goto(B + '/#checkout');
await page.waitForSelector('#reta:not([hidden])', { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1500);
const co = await page.evaluate(() => ({
  pill: document.querySelector('#reta')?.innerText,
  gst: [...document.querySelectorAll('.rc .r')].map((r) => r.innerText.replace(/\n/g, ' ')),
  total: document.querySelector('.rc .tot')?.innerText.replace(/\n/g, ' '),
  placeBtn: document.querySelector('#place')?.innerText,
}));
console.log('checkout:', JSON.stringify(co));
await page.screenshot({ path: 'd1-checkout.png' });
await page.click('#payrow input[value=cod]', { force: true });
await page.waitForTimeout(400);
const co2 = await page.evaluate(() => document.querySelector('#place')?.innerText);
await page.screenshot({ path: 'd2-cod.png' });
await page.click('#place');
await page.waitForURL(/#order\//, { timeout: 20000 });
const oid = location.href.split('#order/')[1];
await page.waitForSelector('#tmap canvas', { timeout: 25000 }).catch(() => {});
await page.waitForTimeout(2500);
const od = await page.evaluate(async (id) => {
  const o = await (await fetch('/api/orders/' + id)).json();
  return { subtotalMinor: o.subtotalMinor, taxMinor: o.taxMinor, totalMinor: o.totalMinor, pay: o.payment && { status: o.payment.status, amountMinor: o.payment.amountMinor, ledger: o.payment.ledger } };
}, oid);
console.log('order:', oid, JSON.stringify(od));
await page.screenshot({ path: 'd3-tracking.png' });
await page.goto(B + '/#order/' + OLD);
await page.waitForTimeout(3000);
const old = await page.evaluate(() => ({ gstRows: document.querySelectorAll('.rc .r.gst').length, total: document.querySelector('.rc .tot')?.innerText.replace(/\n/g, ' ') }));
console.log('old order:', JSON.stringify(old));
await page.screenshot({ path: 'd4-oldorder.png' });
await browser.close();
console.log('DONE placeBtn-cod:', co2);
