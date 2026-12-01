import { chromium } from 'playwright';
const B = 'http://localhost:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
// home, signed out (hero visible)
await page.goto(B + '/#home');
await page.waitForSelector('.card .meta', { timeout: 20000 });
await page.waitForTimeout(5000);
await page.screenshot({ path: 'mock-home.png', fullPage: true });
// login for checkout + tracking
await page.goto(B + '/#account');
await page.fill('input[name=email]', 'qa-rider@example.test');
await page.fill('input[name=password]', 'QaRider12345!');
await page.click('#go');
await page.waitForTimeout(2000);
await page.evaluate(() => localStorage.setItem('gather-cart', JSON.stringify([{ signature: JSON.stringify({ itemId: 'item_choco_lava', modifiers: [] }), itemId: 'item_choco_lava', name: 'Choco Lava Cake', restaurantId: 'rest_42', restaurantName: 'Gather Kitchen', modifiers: [], qty: 2, unitMinor: 9900, veg: true }])));
await page.reload();
await page.waitForTimeout(3000);
await page.evaluate(() => { location.hash = 'checkout'; });
await page.waitForSelector('#co .pfc', { timeout: 20000 });
await page.waitForTimeout(3500);
await page.screenshot({ path: 'mock-checkout.png', fullPage: true });
const oid = await page.evaluate(async () => (await (await fetch('/api/orders')).json()).orders[0].orderId);
await page.goto(B + '/#order/' + oid);
await page.waitForSelector('#tmap canvas', { timeout: 20000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: 'mock-tracking.png', fullPage: true });
console.log('MOCKSHOTS-DONE');
await browser.close();
