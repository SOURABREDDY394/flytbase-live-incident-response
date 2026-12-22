import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const exe=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p=>fs.existsSync(p));
const browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const a=await browser.newContext(),b=await browser.newContext();
try {
  const p=await a.newPage(),q=await b.newPage(),errors=[];
  for(const page of [p,q]) page.on('pageerror',e=>errors.push(e.message));
  const first=process.env.ROOM_URL_A||'http://localhost:4190',second=process.env.ROOM_URL_B||'http://localhost:4191';
  await p.goto(first,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('#video-state')?.textContent==='Live',null,{timeout:25000});
  await p.getByRole('button',{name:'Room options'}).click();await p.locator('#new-title').fill('Cross-instance review');
  if(await p.locator('#new-name').count()) await p.locator('#new-name').fill('Room lead');
  await p.getByRole('button',{name:'Start incident'}).click();await p.waitForURL('**/?room=*');
  const id=new URL(p.url()).searchParams.get('room');
  await q.goto(second+'/?room='+id,{waitUntil:'domcontentloaded'});
  await q.locator('#join-name').fill('Second operator');await q.getByRole('button',{name:'Join room'}).click();
  await q.waitForFunction(()=>!document.querySelector('#dialog').open&&document.querySelector('#connection').textContent.includes('Connected'));
  await q.locator('#chat-input').fill('Message across instances');await q.getByRole('button',{name:'Send message'}).click();
  await p.waitForFunction(()=>document.querySelector('#messages').textContent.includes('Message across instances'));
  await b.setOffline(true);await q.locator('#chat-input').fill('Queued once');await q.getByRole('button',{name:'Send message'}).click();
  await b.setOffline(false);await p.waitForFunction(()=>document.querySelector('#messages').textContent.includes('Queued once'),null,{timeout:20000});
  await q.reload({waitUntil:'domcontentloaded'});await q.waitForFunction(()=>document.querySelector('#messages')?.textContent.includes('Queued once'));
  await q.waitForFunction(()=>[...document.querySelectorAll('.person-row')].some(e=>e.textContent.includes('Second operator')&&e.textContent.includes('connected')),null,{timeout:15000});
  assert.equal(await p.locator('.message').filter({hasText:'Queued once'}).count(),1);
  await p.getByRole('button',{name:'Room options'}).click();await p.getByRole('button',{name:'End incident'}).click();await p.locator('#confirm-end').click();
  await q.waitForFunction(()=>document.querySelector('#room-state').textContent==='Closed');
  assert.deepEqual(errors,[]);
  console.log('PASS cross-instance join, chat, offline replay once, reload persistence and closure');
} finally {await browser.close();}
