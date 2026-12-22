import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true});
const url=process.env.ROOM_URL||'http://localhost:4190';
try {
  const a=await browser.newPage(), b=await browser.newPage();
  await a.goto(url); await a.waitForFunction(()=>document.querySelector('#connection')?.textContent.includes('Connected'),null,{timeout:30000});
  const id=await a.evaluate(async()=>{
    const r=await fetch('/api/rooms',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Chat verification',ownerId:localStorage.getItem('incident.person.v2')})});
    return (await r.json()).id;
  });
  await b.goto(url+'/?room='+id);
  await b.locator('#join-name').fill('Chat recipient');await b.locator('#join-submit').click();
  await b.waitForFunction(()=>document.querySelector('#connection')?.dataset.roomJoined==='true',null,{timeout:30000});
  await a.goto(url+'/?room='+id);
  await a.locator('#dialog-close').click();
  await a.waitForFunction(()=>[...document.querySelector('#recipient').options].some(o=>o.textContent==='Chat recipient'),null,{timeout:30000});
  await a.locator('#recipient').selectOption({label:'Chat recipient'});
  await a.locator('#chat-input').fill('Direct draft survives joining');
  await a.locator('#chat-send').click();
  await a.locator('#join-name').fill('Chat sender');await a.locator('#join-submit').click();
  await b.locator('#messages').getByText('Direct draft survives joining',{exact:true}).waitFor({timeout:30000});
  await a.locator('#messages').getByText('Direct draft survives joining',{exact:true}).waitFor({timeout:30000});
  assert.equal(await a.locator('#messages .message').filter({hasText:'Direct draft survives joining'}).count(),1);
  assert.equal(await a.locator('#chat-input').inputValue(),'');
  console.log('PASS direct draft, join, delivery and deduplication');
} finally {await browser.close();}

