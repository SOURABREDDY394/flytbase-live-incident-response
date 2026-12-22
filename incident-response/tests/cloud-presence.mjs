import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const base=process.env.ROOM_URL||'http://localhost:4190',context=await browser.newContext({viewport:{width:390,height:844}});
const name='Presence check '+Date.now();
try {
  const p=await context.newPage();await p.goto(base,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',null,{timeout:30000});
  assert.equal(await p.locator('#join-incident').isVisible(),true);
  for(const id of ['drone-1','drone-2','drone-3','drone-4']) {
    await p.locator('#drone-select').selectOption(id);
    await p.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live'&&
      document.querySelector('#telemetry-state')?.textContent.startsWith('Live')&&
      document.querySelector('#battery-age')?.textContent==='Live'&&document.querySelector('#altitude-age')?.textContent==='Live',null,{timeout:20000});
  }
  const marker=await p.locator('#mark-start').boundingBox();assert.ok(marker&&marker.x>=0&&marker.x+marker.width<=390,'Marker button overflows the phone viewport');
  await p.locator('#fields-toggle').click();
  assert.ok(!(await p.locator('#all-fields').innerText()).match(/\b\d{13}\b/),'Raw millisecond timestamp displayed');
  const dropped=await context.newPage();await dropped.route('**/media/sample-4.mp4',r=>r.abort());
  await dropped.goto(base,{waitUntil:'domcontentloaded'});await dropped.waitForFunction(()=>document.querySelector('#drone-select')?.options.length===4);
  await dropped.locator('#drone-select').selectOption('drone-4');
  await dropped.waitForFunction(()=>document.querySelector('#channel-health')?.textContent.toLowerCase().includes('camera unavailable')&&
    document.querySelector('#channel-health')?.textContent.toLowerCase().includes('telemetry live'),null,{timeout:20000});
  await dropped.close();
  await p.locator('#room-manage').click();await p.locator('#new-title').fill('Presence verification');
  await p.locator('#new-name').fill(name);await p.locator('#new-room').click();
  await p.waitForURL('**/?room=*');const roomId=new URL(p.url()).searchParams.get('room');
  await p.waitForFunction(()=>document.querySelector('#connection')?.dataset.roomJoined==='true');
  const q=await context.newPage();await q.goto(base+'/?room='+roomId,{waitUntil:'domcontentloaded'});
  const qName=name+' second tab';
  await q.locator('#join-name').fill(qName);await q.locator('#join-submit').click();
  await q.waitForFunction(()=>document.querySelector('#connection')?.dataset.roomJoined==='true');
  const qId=await q.evaluate(()=>sessionStorage.getItem('incident.person.v2'));
  const pId=await p.evaluate(()=>sessionStorage.getItem('incident.person.v2'));
  assert.notEqual(qId,pId,'Tabs must represent distinct participants');
  await q.reload({waitUntil:'domcontentloaded'});await q.waitForFunction(()=>document.querySelector('#connection')?.dataset.roomJoined==='true');
  assert.equal(await q.evaluate(()=>sessionStorage.getItem('incident.person.v2')),qId,'Reload must preserve identity');
  await p.waitForFunction(n=>[...document.querySelectorAll('.person-row')].filter(e=>e.textContent.includes(n)).length===1,qName);
  assert.equal(await p.locator('.person-row').filter({hasText:qName}).getAttribute('data-person-id'),qId);
  await q.close();
  const observer=await context.newPage();await observer.goto(base+'/?room='+roomId,{waitUntil:'domcontentloaded'});
  await observer.locator('#dialog-close').click();
  await observer.waitForFunction(n=>[...document.querySelectorAll('.person-row')].some(e=>e.textContent.includes(n)),name);
  await p.evaluate(()=>{
    const send=WebSocket.prototype.send;
    WebSocket.prototype.send=function(data){try{if(JSON.parse(data).op==='heartbeat')return;}catch{}return send.call(this,data);};
  });
  await observer.waitForFunction(n=>![...document.querySelectorAll('.person-row')].some(e=>e.textContent.includes(n)),name,{timeout:55000});
  await observer.close();await p.locator('#room-manage').click();await p.locator('#leave-room').click();
  await p.waitForFunction(n=>![...document.querySelectorAll('.person-row')].some(e=>e.textContent.includes(n)),name,{timeout:40000});
  await p.getByRole('button',{name:'History',exact:true}).click();
  assert.equal(await p.locator('#history-telemetry').isChecked(),false);
  assert.equal(await p.locator('#history-events').getByText(/telemetry checkpoint/i).count(),0);
  const widths=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);assert.ok(widths[1]<=widths[0]);
  console.log('PASS four drone freshness states, formatted fields, stable cross-tab identity, expired presence, clean phone history');
} finally {await context.close();await browser.close();}
