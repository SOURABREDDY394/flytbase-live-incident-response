// Capture an actual browser demonstration. No generated product screens are used.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
const tmp=path.resolve('tmp/video'), frames=path.join(tmp,'demo'), plates=path.join(tmp,'plates');
fs.mkdirSync(frames,{recursive:true}); fs.mkdirSync(plates,{recursive:true});
let frame=0;
async function record(seconds) {
  const count=Math.round(seconds*5), start=Date.now();
  for(let i=0;i<count;i++) {
    const name=String(frame++).padStart(5,'0')+'.jpg';
    await page.screenshot({path:path.join(frames,name),type:'jpeg',quality:78,animations:'allow'});
    const target=start+(i+1)*200;
    if(Date.now()<target) await page.waitForTimeout(target-Date.now());
  }
}
try {
  await page.goto('http://localhost:4173',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',{},{timeout:25000});
  await page.screenshot({path:path.join(plates,'room.png')});
  await record(5);
  await page.locator('#drone-select').selectOption('drone-2');
  await page.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',{},{timeout:20000});
  await record(3);
  await page.getByRole('button',{name:'Validation',exact:true}).click();
  await page.screenshot({path:path.join(plates,'validation.png')});
  await record(2);
  await page.getByRole('switch',{name:'Double join'}).click();
  await page.waitForTimeout(500);
  await page.getByRole('switch',{name:'Stale data shown as live'}).click();
  await page.waitForTimeout(500);
  await record(4);
  await page.getByRole('button',{name:'Run checks'}).click();
  await record(8);
  await page.waitForFunction(()=>!document.querySelector('#run-validation')?.disabled,{},{timeout:240000});
  const report=await (await fetch('http://localhost:4173/api/validation/report')).json();
  fs.writeFileSync('artifacts/demo-injected-report.json',JSON.stringify(report.report,null,2));
  await page.evaluate(()=>window.scrollTo(0,0));
  await record(6);
  await page.getByText('Start an incident and join twice quickly',{exact:true}).scrollIntoViewIfNeeded();
  await record(5);
  await page.getByText('Old telemetry is visibly stale',{exact:true}).scrollIntoViewIfNeeded();
  await record(6);
  await page.screenshot({path:path.join(plates,'failure.png')});
  await page.getByRole('button',{name:'Clear injected bugs'}).click();
  await page.waitForTimeout(500);
  await record(5);
  // Keep the clip at sixty seconds by holding the observed report.
  if(frame<300) await record((300-frame)/5);
  fs.writeFileSync(path.join(tmp,'demo-frames.json'),JSON.stringify({frames:frame,fps:5}));
  console.log('Captured',frame,'frames. Report:',report.report?.summary);
} finally {
  // Restore the demo switches after capture.
  await fetch('http://localhost:4173/api/lab/flags',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({doubleJoin:false,staleLive:false,duplicateReplay:false})}).catch(()=>{});
  await browser.close();
}
