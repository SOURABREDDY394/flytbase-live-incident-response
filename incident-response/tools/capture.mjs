import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const dir = path.resolve('artifacts/evidence');
fs.mkdirSync(dir,{recursive:true});
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless:true, args:['--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
page.on('pageerror',e => console.error('PAGE:',e.message));
await page.goto('http://localhost:4173',{waitUntil:'networkidle'});
await page.waitForTimeout(5000);
await page.screenshot({path:path.join(dir,'room-overview.png'),fullPage:true});
console.log('Title:',await page.title(),'drones:',await page.locator('#drone-select option').count(),
  'video:',await page.locator('#video-state').innerText());
await page.getByRole('button',{name:'Validation',exact:true}).click();
await page.waitForTimeout(500);
await page.screenshot({path:path.join(dir,'validation-overview.png'),fullPage:true});
await browser.close();
