import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(process.env.ROOM_URL||'http://localhost:4190',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',null,{timeout:25000});
  await page.getByRole('button',{name:'Validation',exact:true}).click();
  async function run(expected) {
    await page.getByRole('button',{name:'Run checks'}).click();
    try {
      await page.waitForFunction(n=>document.querySelector('#validation-results')?.textContent.includes(`${n} of 6 browser preview checks passed`),expected,{timeout:45000});
    } catch (e) { console.error('Validation output:',await page.locator('#validation-results').innerText()); throw e; }
  }
  await run(6);
  for(const name of ['Double join','Stale data shown as live','Duplicate after reconnect']) await page.getByRole('switch',{name}).click();
  await run(3);
  const failed=await page.locator('.result-row').filter({has:page.locator('.result-status.fail')}).allTextContents();
  assert.equal(failed.length,3);
  for(const label of ['Rapid join','Telemetry freshness','Reconnect']) assert.ok(failed.some(s=>s.includes(label)),label+' was not detected');
  await page.getByRole('button',{name:'Clear injected bugs'}).click();
  await run(6);
  console.log('PASS 6/6 healthy, three injected defects detected, 6/6 after clearing');
} finally {await browser.close();}
