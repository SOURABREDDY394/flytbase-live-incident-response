import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
  await page.goto(process.env.ROOM_URL||'https://flytbase-live-incident-response-two.vercel.app',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',null,{timeout:30000});
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:path.join(root,'artifacts','FlytBase-Workspace.png'),clip:{x:0,y:0,width:1440,height:810},animations:'disabled'});
} finally {await browser.close();}
