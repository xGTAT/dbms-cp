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
 await page.getByRole('heading',{name:/Checkout/}).waitFor();await page.getByLabel('Address',{exact:true}).fill('42 Test Lane, Pune, Maharashtra');await page.getByLabel('Phone',{exact:true}).fill('9876543210');await page.evaluate(()=>{for(const [l,v] of [['Latitude','18.4700'],['Longitude','73.8760']]){const i=[...document.querySelectorAll('label')].find(x=>x.textContent.trim().startsWith(l))?.querySelector('input')||document.querySelector('[name="'+l.toLowerCase().slice(0,3)+'"]');if(i){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));}}});await page.locator('#toast').evaluate(el=>el.classList.remove('show'));await page.waitForTimeout(1500);await page.screenshot({path:`${out}/checkout-mobile.png`,fullPage:true});await audit('checkout');
 await page.getByLabel(/Leave at the door/).check();await page.getByLabel(/ring the doorbell/).check();await page.evaluate(()=>document.querySelector('#toast').classList.remove('show'));await page.getByRole('button',{name:/Place order/}).click();await page.waitForURL(/#order\//);await page.getByRole('heading',{name:/Kayani Bakery/}).waitFor();await page.waitForTimeout(2500);await page.screenshot({path:`${out}/tracking-mobile.png`,fullPage:true});const orderId=page.url().split('/').at(-1);
 await page.setViewportSize({width:1440,height:1000});await page.waitForTimeout(1500);await page.screenshot({path:`${out}/tracking-desktop.png`,fullPage:true});
 await page.getByRole('link',{name:'Orders',exact:true}).first().click();await page.getByRole('heading',{name:'Orders',exact:true}).waitFor();await page.getByRole('link',{name:/Open order/}).first().waitFor();await page.screenshot({path:`${out}/orders-desktop.png`,fullPage:true});
 await page.locator('#accbtn').click();await page.getByRole('heading',{name:/Hello,/}).waitFor();await page.screenshot({path:`${out}/profile-desktop.png`,fullPage:true});await audit('profile');await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${out}/profile-mobile.png`,fullPage:true});
 await page.goto('http://127.0.0.1:3000/driver.html');await page.getByLabel('Your name').fill('Asha');await page.getByLabel('PIN').fill(process.env.PREVIEW_PIN||'4170');await page.getByRole('button',{name:'Sign in'}).click();await page.getByRole('heading',{name:'Orders, in motion.'}).waitFor();await page.screenshot({path:`${out}/workspace-desktop.png`,fullPage:true});await audit('workspace');
 for(const label of ['Start preparing','Ready for pickup','Start delivery']){await page.getByRole('button',{name:label,exact:true}).click();}
 page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Complete delivery',exact:true}).click();await page.getByRole('heading',{name:'All caught up.'}).waitFor();
 const res=await page.request.get(`http://127.0.0.1:3000/api/orders/${orderId}`);const order=await res.json();if(order.stage!=='DELIVERED')throw new Error('Delivery state failed');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:/All orders/}).click();await page.screenshot({path:`${out}/workspace-mobile.png`,fullPage:true});
 // review flow on the delivered order page
 await page.goto(`http://127.0.0.1:3000/#order/${orderId}`);await page.getByRole('heading',{name:/Delivered/}).waitFor();
 await page.getByRole('radio',{name:'5 stars'}).click();await page.locator('#rtext').fill('Hot, fresh and early.');
 await page.screenshot({path:`${out}/review-form.png`,fullPage:true});
 await page.getByRole('button',{name:'Post review'}).click();await page.getByRole('button',{name:'Update review'}).waitFor();await audit('review');
 await page.goto('http://127.0.0.1:3000/#orders');await page.getByText('Your review (5/5)').waitFor();await page.screenshot({path:`${out}/orders-reviewed.png`,fullPage:true});
 await page.goto('http://127.0.0.1:3000/#home');await page.getByText('Kayani Bakery').first().click();await page.getByRole('heading',{name:'Kayani Bakery'}).waitFor();await page.getByText('Hot, fresh and early.').waitFor();await page.screenshot({path:`${out}/restaurant-reviews.png`,fullPage:true});
 // settings: delivery preferences and favorites
 await page.goto('http://127.0.0.1:3000/#settings');await page.getByRole('heading',{name:'Settings'}).waitFor();await page.getByText('No favorites yet.').waitFor();await page.screenshot({path:`${out}/settings-mobile.png`,fullPage:true});await audit('settings');
 await page.goto('http://127.0.0.1:3000/#home');await page.getByText('Kayani Bakery').first().waitFor();await page.locator('.cardw .favb').first().click();await page.locator('.cardw .favb.on').first().waitFor();
 await page.goto('http://127.0.0.1:3000/#settings');await page.locator('#favlist .fvr').first().waitFor();await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:`${out}/settings-desktop.png`,fullPage:true});
 // business registration wizard and dashboard, including the Reviews tab
 await page.goto('http://127.0.0.1:3000/#business');await page.getByRole('heading',{name:'Open your kitchen'}).waitFor();
 await page.getByLabel('Your name').fill('Test Owner');await page.getByLabel('Email').fill('owner@example.test');await page.getByLabel('Password').fill('owner-passphrase-1');
 await page.getByRole('button',{name:/Next/}).click();
 await page.getByLabel('Restaurant name').fill('Frame Check Kitchen');await page.locator('#cuisineSel').selectOption('Maharashtrian');await page.getByLabel('Area').fill('Kothrud');
 await page.getByRole('button',{name:/Next/}).click();
 await page.getByLabel('Address').fill('12 Frame Road, Kothrud, Pune');await page.getByLabel('Phone').fill('9876500000');
 await page.evaluate(()=>{const f=document.querySelector('#bf');f.elements.lat.value='18.5074';f.elements.lng.value='73.8077';});
 await page.screenshot({path:`${out}/business-wizard.png`,fullPage:true});
 await page.getByRole('button',{name:/Open my kitchen/}).click();await page.getByRole('heading',{name:'Frame Check Kitchen'}).waitFor();await page.screenshot({path:`${out}/business-dashboard.png`,fullPage:true});await audit('dashboard');
 await page.getByRole('link',{name:'Reviews',exact:true}).click();await page.getByText(/No reviews yet/).waitFor();await page.screenshot({path:`${out}/business-reviews.png`,fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${out}/business-reviews-mobile.png`,fullPage:true});
 console.log(JSON.stringify({audits,browserErrors:errors,orderStage:order.stage,screenshots:out,url:page.url()}));if(errors.length)throw new Error(errors.join('\n'));if(audits.some(a=>a.violations.length))throw new Error('Accessibility violations remain');
}finally{await browser?.close();server.kill('SIGTERM');}
