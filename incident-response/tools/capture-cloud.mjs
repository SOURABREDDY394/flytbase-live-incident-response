// Capture a silent visual draft of the running shared room. Narration must be recorded by the candidate.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const dir=path.resolve('tmp/cloud-capture-'+Date.now());fs.mkdirSync(dir,{recursive:true});
const exe=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({executablePath:exe,headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});
let frame=0;
async function record(seconds) {
  const start=Date.now(), count=Math.round(seconds*6);
  for(let i=0;i<count;i++) {
    await page.screenshot({path:path.join(dir,String(frame++).padStart(5,'0')+'.jpg'),type:'jpeg',quality:85});
    const wait=start+(i+1)*1000/6-Date.now();if(wait>0) await page.waitForTimeout(wait);
  }
}
try {
  await page.goto(process.env.CAPTURE_URL||'http://localhost:4190',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',{},{timeout:25000});
  await record(6);
  await page.locator('#drone-select').selectOption('drone-2');await record(5);
  await page.locator('#fields-toggle').click();await record(4);
  await page.locator('#fields-toggle').click();
  await page.getByRole('button',{name:'Validation',exact:true}).click();
  await page.getByRole('button',{name:'Run checks'}).click();
  await page.waitForFunction(()=>document.querySelector('#validation-results')?.textContent.includes('browser preview checks passed'),{},{timeout:30000});
  await record(6);
  await page.getByRole('switch',{name:'Double join'}).click();
  await page.getByRole('switch',{name:'Stale data shown as live'}).click();
  await page.getByRole('button',{name:'Run checks'}).click();
  await page.waitForFunction(()=>document.querySelector('#validation-results')?.textContent.includes('4 of 6 browser preview checks passed'),{},{timeout:30000});
  await page.locator('#validation-results').scrollIntoViewIfNeeded();await record(10);
  await page.getByRole('switch',{name:'Double join'}).click();
  await page.getByRole('switch',{name:'Stale data shown as live'}).click();await record(3);
  await page.getByRole('button',{name:'History',exact:true}).click();await record(5);
  fs.writeFileSync(path.resolve('tmp/cloud-capture-latest.json'),JSON.stringify({dir,frames:frame,fps:6}));
  console.log('Captured '+frame+' frames in '+dir);
} finally {await browser.close();}
