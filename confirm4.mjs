import { chromium } from 'playwright';
const B = 'http://localhost:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(B + '/#account');
await page.fill('input[name=email]', 'qa-rider@example.test');
await page.fill('input[name=password]', 'QaRider12345!');
await page.click('#go');
await page.waitForTimeout(2000);
const placed = await page.evaluate(async () => {
  const me = await (await fetch('/api/me')).json();
  const a = me.user.addresses.find((x) => x.label === 'Work');
  const r = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'pillcheck2-' + Date.now() }, body: JSON.stringify({ restaurantId: 'rest_42', items: [{ itemId: 'item_choco_lava', qty: 1, modifiers: [] }], address: { line: a.line, phone: a.phone, lat: a.lat, lng: a.lng, note: '' }, payment: 'cod' }) });
  const d = await r.json();
  return { status: r.status, orderId: d.orderId || null, body: JSON.stringify(d).slice(0, 200) };
});
console.log('placed:', JSON.stringify(placed));
const oid = placed.orderId;
let ready = false;
for (let i = 0; i < 30 && oid; i++) {
  const s = await page.evaluate(async (id) => (await fetch('/api/orders/' + id)).status, oid);
  if (s === 200) { ready = true; break; }
  await page.waitForTimeout(700);
}
console.log('ready:', ready);
await page.goto(B + '/#order/' + oid);
await page.waitForSelector('#tmap canvas', { timeout: 25000 });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const el = document.querySelector('#teta');
  const cs = el ? getComputedStyle(el) : {};
  return { stage: document.querySelector('#otitle')?.innerText, pillText: el?.innerText, bg: cs.backgroundColor, hidden: el?.hidden, html: el?.innerHTML?.slice(0, 220) };
});
console.log('info:', JSON.stringify(info));
await page.screenshot({ path: 'c6-confirming.png' });
await browser.close();
console.log('DONE');
