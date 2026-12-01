import { chromium } from 'playwright';
const B = 'http://localhost:3000';
const OID = '7eab7d05-107e-4998-8576-0f702ebd5f2d';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push('PAGEERR: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text().slice(0, 200)); });
await page.goto(B + '/#account');
await page.fill('input[name=email]', 'qa-rider@example.test');
await page.fill('input[name=password]', 'QaRider12345!');
await page.click('#go');
await page.waitForTimeout(2000);
await page.goto(B + '/#order/' + OID);
await page.waitForSelector('.rc', { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(4000);
const tr = await page.evaluate(() => ({
  title: document.querySelector('#otitle')?.innerText,
  gst: [...document.querySelectorAll('.rc .r.gst')].map((r) => r.innerText.replace(/\n/g, ' ')),
  total: document.querySelector('.rc .tot')?.innerText.replace(/\n/g, ' '),
  payRow: [...document.querySelectorAll('#odetails .panel .row')].map((r) => r.innerText.replace(/\n/g, ' ')),
}));
console.log('tracking:', JSON.stringify(tr));
console.log('errors:', JSON.stringify(errs.slice(0, 5)));
await page.screenshot({ path: 'd5-tracking.png' });
const OLD = '67fbfd90-0077-44a2-b8b3-8ea82400d6d2';
await page.goto(B + '/#order/' + OLD);
await page.waitForSelector('.rc', { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(3000);
const old = await page.evaluate(() => ({ gstRows: document.querySelectorAll('.rc .r.gst').length, total: document.querySelector('.rc .tot')?.innerText.replace(/\n/g, ' ') }));
console.log('old order:', JSON.stringify(old));
await page.screenshot({ path: 'd6-oldorder.png' });
await browser.close();
console.log('DONE');
