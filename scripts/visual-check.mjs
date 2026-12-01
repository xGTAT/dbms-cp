/* global document */
import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const out=process.env.SCREENSHOT_DIR || '/tmp/gather-screenshots';
const server=spawn(process.execPath,['scripts/preview.mjs'],{stdio:['ignore','pipe','pipe']});
server.stderr.on('data',d=>process.stderr.write(d));
await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(d.toString().includes('PREVIEW_READY'))resolve();});server.on('exit',c=>reject(new Error(`preview exited ${c}`)));});
let browser;
try{
 await mkdir(out,{recursive:true});browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});const page=await context.newPage();const errors=[];const audits=[];async function audit(name){const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();audits.push({name,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))});}page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:3000');await page.getByRole('heading',{name:'Hungry? Start here.'}).waitFor();await page.getByText('Kayani Bakery').first().waitFor();await page.screenshot({path:`${out}/home-desktop.png`,fullPage:true});await audit('home');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${out}/home-mobile.png`,fullPage:true});
 await page.getByText('Kayani Bakery').first().click();await page.getByRole('heading',{name:'Kayani Bakery'}).waitFor();await page.screenshot({path:`${out}/restaurant-mobile.png`,fullPage:true});await audit('restaurant');await page.getByRole('button',{name:'ADD',exact:true}).first().click();
 await page.getByRole('button',{name:/Open cart/}).click();await page.getByRole('link',{name:/Checkout/}).waitFor();await page.locator('#toast').evaluate(el=>el.classList.remove('show'));await page.screenshot({path:`${out}/cart-mobile.png`,fullPage:true});
 await page.getByRole('link',{name:/Checkout/}).click();await page.getByRole('button',{name:'Create account',exact:true}).click();
 await page.getByLabel('Name',{exact:true}).fill('Kitchen Tester');await page.getByLabel('Email',{exact:true}).fill('tester@example.test');await page.getByLabel('Password',{exact:true}).fill('testing-customer-passphrase');await page.screenshot({path:`${out}/account-mobile.png`,fullPage:true});await page.getByRole('button',{name:'Create account',exact:true}).last().click();
 await page.getByRole('heading',{name:/Checkout/}).waitFor();await page.getByLabel('Address',{exact:true}).fill('42 Test Lane, Pune, Maharashtra');await page.getByLabel('Phone',{exact:true}).fill('9876543210');await page.evaluate(()=>{for(const [l,v] of [['Latitude','18.4700'],['Longitude','73.8760']]){const i=[...document.querySelectorAll('label')].find(x=>x.textContent.trim().startsWith(l))?.querySelector('input')||document.querySelector('[name="'+l.toLowerCase().slice(0,3)+'"]');if(i){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));}}});await page.locator('#toast').evaluate(el=>el.classList.remove('show'));await page.screenshot({path:`${out}/checkout-mobile.png`,fullPage:true});await audit('checkout');
 await page.evaluate(()=>document.querySelector('#toast').classList.remove('show'));await page.getByRole('button',{name:/Place order/}).click();await page.waitForURL(/#order\//);await page.getByRole('heading',{name:/Kayani Bakery/}).waitFor();await page.screenshot({path:`${out}/tracking-mobile.png`,fullPage:true});const orderId=page.url().split('/').at(-1);
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:`${out}/tracking-desktop.png`,fullPage:true});
 await page.getByRole('link',{name:'Orders',exact:true}).first().click();await page.getByRole('heading',{name:'Orders',exact:true}).waitFor();await page.getByRole('link',{name:/Open order/}).first().waitFor();await page.screenshot({path:`${out}/orders-desktop.png`,fullPage:true});
 await page.getByRole('link',{name:'Account',exact:true}).click();await page.getByRole('heading',{name:/Hello,/}).waitFor();await page.screenshot({path:`${out}/profile-desktop.png`,fullPage:true});await audit('profile');await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${out}/profile-mobile.png`,fullPage:true});
 await page.goto('http://127.0.0.1:3000/driver.html');await page.getByLabel('Your name').fill('Asha');await page.getByLabel('PIN').fill(process.env.PREVIEW_PIN||'4170');await page.getByRole('button',{name:'Sign in'}).click();await page.getByRole('heading',{name:'Orders, in motion.'}).waitFor();await page.screenshot({path:`${out}/workspace-desktop.png`,fullPage:true});await audit('workspace');
 for(const label of ['Start preparing','Ready for pickup','Start delivery']){await page.getByRole('button',{name:label,exact:true}).click();}
 page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Complete delivery',exact:true}).click();await page.getByRole('heading',{name:'All caught up.'}).waitFor();
 const res=await page.request.get(`http://127.0.0.1:3000/api/orders/${orderId}`);const order=await res.json();if(order.stage!=='DELIVERED')throw new Error('Delivery state failed');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:/All orders/}).click();await page.screenshot({path:`${out}/workspace-mobile.png`,fullPage:true});
 console.log(JSON.stringify({audits,browserErrors:errors,orderStage:order.stage,screenshots:out,url:page.url()}));if(errors.length)throw new Error(errors.join('\n'));if(audits.some(a=>a.violations.length))throw new Error('Accessibility violations remain');
}finally{await browser?.close();server.kill('SIGTERM');}
