import { chromium } from 'playwright';
const B = 'http://localhost:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(B + '/#account');
await page.fill('input[name=email]', 'qa-rider@example.test');
await page.fill('input[name=password]', 'QaRider12345!');
await page.click('#go');
await page.waitForTimeout(2000);
const orderId = await page.evaluate(async () => {
  const key = 'conf3-' + Date.now().toString(36) + '-xxxxxxxxxxxx'.slice(0, 8);
  const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ addressId: '32834978-0000-0000-0000-000000000000', lines: [{ itemId: 'item_choco_lava', qty: 1, modifiers: [] }], payment: { method: 'cod' } }) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, orderId: j.orderId || j.order?.orderId || null, body: JSON.stringify(j).slice(0, 300) };
});
console.log('place:', JSON.stringify(orderId));
let oid = orderId.orderId;
if (!oid) {
  // fall back: find newest order id from list
  for (let i = 0; i < 15; i++) {
    const l = await page.evaluate(async () => { const r = await fetch('/api/orders'); const j = await r.json(); return (j.orders || j || []).map(o => o.orderId || o.id).slice(0, 3); });
    if (l && l.length) { oid = l[0]; break; }
    await page.waitForTimeout(1000);
  }
}
console.log('oid:', oid);
let ok = false;
for (let i = 0; i < 25; i++) {
  const s = await page.evaluate(async (id) => { const r = await fetch('/api/orders/' + id); return r.status; }, oid);
  if (s === 200) { ok = true; break; }
  await page.waitForTimeout(800);
}
console.log('detail ready:', ok);
await page.goto(B + '/#order/' + oid);
await page.waitForSelector('#tmap canvas', { timeout: 25000 });
await page.waitForTimeout(2500);
const info = await page.evaluate(() => {
  const el = document.querySelector('#teta');
  const cs = el ? getComputedStyle(el) : {};
  return { stage: document.querySelector('#otitle')?.innerText, pillText: el?.innerText, bg: cs.backgroundColor, html: el?.innerHTML?.slice(0, 200) };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: 'c5-confirming.png' });
await browser.close();
console.log('DONE');
