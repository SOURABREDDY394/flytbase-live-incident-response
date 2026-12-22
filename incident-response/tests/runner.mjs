// Black-box browser checks. This runner deliberately never reads the lab's fault flags.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const BASE = process.env.ROOM_URL || 'http://localhost:4173';
const COCKPIT = process.env.COCKPIT_URL || 'http://localhost:4000';
const out = path.resolve('artifacts'), evidence = path.join(out,'evidence');
const runId = new Date().toISOString().replace(/[^0-9T]/g,'');
fs.mkdirSync(evidence,{recursive:true});
const exe = [process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium']
  .filter(Boolean).find(p => fs.existsSync(p));
const browser = await chromium.launch({...(exe ? {executablePath:exe} : {}),headless:true,
  args:['--autoplay-policy=no-user-gesture-required']});
const a = await browser.newContext({viewport:{width:1365,height:900}});
const b = await browser.newContext({viewport:{width:1365,height:900}});
const page = await a.newPage(), peer = await b.newPage();
await a.tracing.start({screenshots:true,snapshots:true,sources:false});
await b.tracing.start({screenshots:true,snapshots:true,sources:false});
const checks = [], requests = [];
page.on('request',req => { if (req.url().includes('/whep')) requests.push(req.url()); });
async function get(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP '+r.status+' '+url); return r.json(); }
async function post(url,body) {
  const r = await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  if (!r.ok) throw new Error('HTTP '+r.status+' '+url); return r.json();
}
const sleep = ms => new Promise(r => setTimeout(r,ms));
async function wait(fn, timeout=15000) {
  const end = Date.now()+timeout; let last;
  while (Date.now()<end) { try { const v=await fn(); if(v) return v; } catch(e) { last=e; } await sleep(350); }
  throw last || new Error('Timed out waiting for the expected state');
}
async function shot(p,name) {
  const file=runId+'-'+name;
  try { await p.screenshot({path:path.join(evidence,file),timeout:5000}); return file; } catch { return null; }
}
async function check(name,filename,p,fn) {
  try {
    const detail = await fn();
    checks.push({name,pass:true,detail:detail || 'Observed expected behavior.',evidence:await shot(p,filename)});
  } catch(e) {
    checks.push({name,pass:false,detail:e.message,evidence:await shot(p,filename)});
  }
  console.log((checks.at(-1).pass?'PASS ':'FAIL ')+name+' — '+checks.at(-1).detail);
}
function projectIndependent(lat,lon,m) {
  const n=256*2**m.zoom, r=lat*Math.PI/180;
  const x=(lon+180)/360*n, y=(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n;
  return [(x-m.left)/m.width*100,(y-m.top)/m.height*100];
}
function meters(x,y) {
  const rad=Math.PI/180, p=(y.latitude-x.latitude)*rad, q=(y.longitude-x.longitude)*rad;
  const h=Math.sin(p/2)**2+Math.cos(x.latitude*rad)*Math.cos(y.latitude*rad)*Math.sin(q/2)**2;
  return 12710000*Math.asin(Math.min(1,Math.sqrt(h)));
}
let roomId, invite, meta;
try {
  await page.goto(BASE,{waitUntil:'domcontentloaded'});
  await wait(async()=>await page.locator('#drone-select option').count()>=1 && await page.locator('#connection').innerText()==='Connected');
  await wait(async()=>await page.locator('#video-state').innerText()==='Live',20000);
  meta=await get(BASE+'/map-metadata.json');
  await check('Visual UI and phone layout','01-responsive.png',page,async()=>{
    assert.match(await page.title(),/Incident room/);
    assert.ok(await page.getByRole('heading',{name:/Incident room/}).isVisible());
    const mobile=await browser.newPage({viewport:{width:390,height:844}});
    try {
      await mobile.goto(BASE,{waitUntil:'domcontentloaded'});
      await wait(()=>mobile.locator('#drone-select option').count().then(n=>n>0));
      const widths=await mobile.evaluate(()=>({screen:innerWidth,body:document.documentElement.scrollWidth}));
      assert.ok(widths.body<=widths.screen,'Phone layout overflows horizontally: '+JSON.stringify(widths));
      assert.ok(await mobile.getByRole('button',{name:'Place marker'}).isVisible());
      await shot(mobile,'01-phone.png');
      return 'Desktop and 390 px phone layouts render without horizontal overflow.';
    } finally { await mobile.close(); }
  });
  await check('Start an incident and join twice quickly','02-join.png',peer,async()=>{
    await page.getByRole('button',{name:'Room options'}).click();
    await page.locator('#new-title').fill('Validation incident '+new Date().toISOString().slice(11,19));
    await page.getByRole('button',{name:'Start incident',exact:true}).click();
    await wait(async()=>!page.url().endsWith(BASE+'/') && page.url().includes('room='));
    roomId=new URL(page.url()).searchParams.get('room');
    await wait(async()=>!(await page.locator('#dialog').isVisible()));
    await page.getByRole('button',{name:'Invite',exact:true}).click();
    invite=await page.locator('#invite-link').inputValue();
    await page.getByRole('button',{name:'Close dialog'}).click();
    await peer.goto(invite,{waitUntil:'domcontentloaded'});
    await peer.locator('#join-name').fill('Field observer');
    // Two rapid clicks reproduce an impatient join without knowing implementation flags.
    await peer.locator('#join-submit').dispatchEvent('click');
    await peer.locator('#join-submit').dispatchEvent('click');
    await wait(async()=>!(await peer.locator('#dialog').isVisible()));
    await sleep(300);
    await peer.getByRole('tab',{name:/People/}).click();
    const ids=await peer.locator('[data-person-id]').evaluateAll(els=>els.map(e=>e.dataset.personId));
    const api=await get(BASE+'/api/rooms/'+roomId);
    assert.equal(new Set(ids).size,ids.length,'Screen shows '+ids.length+' participants, including a repeated ID; API reports '+api.participants.length+' unique participants.');
    assert.equal(ids.length,api.participants.length,'Screen and room API participant counts disagree');
    assert.equal(api.participants.filter(p=>p.name==='Field observer').length,1);
    return ids.length+' visible participants match the room API after two rapid Join actions.';
  });
  await check('Shared chat and map annotation','03-collaboration.png',peer,async()=>{
    assert.ok(roomId,'Incident creation did not complete');
    await peer.getByRole('tab',{name:/Chat/}).click();
    const text='Browser check '+Date.now();
    await page.locator('#chat-input').fill(text);
    await page.getByRole('button',{name:'Send message'}).click();
    await peer.locator('#messages').getByText(text,{exact:true}).waitFor({timeout:8000});
    await page.getByRole('button',{name:'Place marker'}).click();
    const label='Check point '+Date.now();
    await page.locator('#marker-label').fill(label);
    await page.getByRole('button',{name:'Choose location'}).click();
    await page.locator('#map-viewport').click({position:{x:320,y:280}});
    await peer.getByRole('button',{name:label,exact:true}).waitFor({timeout:8000});
    const api=await get(BASE+'/api/rooms/'+roomId);
    assert.equal(api.markers.filter(m=>m.label===label).length,1);
    assert.equal(api.events.filter(e=>e.type==='message'&&e.text===text).length,1);
    return 'A second browser received the message and the exact map marker once.';
  });
  await check('Direct message and receipt','03b-direct.png',page,async()=>{
    const api=await get(BASE+'/api/rooms/'+roomId), observer=api.participants.find(p=>p.name==='Field observer');
    assert.ok(observer,'Observer is missing');
    await page.locator('#recipient').selectOption(observer.id);
    const text='Direct check '+Date.now();
    await page.locator('#chat-input').fill(text);
    await page.getByRole('button',{name:'Send message'}).click();
    await peer.locator('#messages').getByText(text,{exact:true}).waitFor({timeout:8000});
    await wait(async()=>await page.locator('#messages .message').filter({hasText:text}).innerText().then(t=>t.includes('Read by 1')));
    await page.locator('#recipient').selectOption('all');
    return 'The addressed participant received the message and the sender saw its read receipt.';
  });
  await check('Offline message survives reconnection','03c-recovery.png',page,async()=>{
    const text='Offline check '+Date.now();
    await a.setOffline(true);
    try {
      await wait(async()=>await page.locator('#connection').innerText()==='Reconnecting');
      await page.locator('#chat-input').fill(text);
      await page.getByRole('button',{name:'Send message'}).click();
      assert.match(await page.locator('#pending-messages').innerText(),/waiting to send/);
    } finally { await a.setOffline(false); }
    await peer.locator('#messages').getByText(text,{exact:true}).waitFor({timeout:15000});
    const api=await get(BASE+'/api/rooms/'+roomId);
    assert.equal(api.events.filter(e=>e.text===text).length,1,'Queued message was duplicated');
    return 'A message queued offline reached the second browser exactly once after reconnecting.';
  });
  await check('Map and telemetry agree with simulator','04-map.png',page,async()=>{
    const src=await get(BASE+'/api/source'), sim=await get(COCKPIT+'/api/control/state');
    const dom=await page.locator('[data-kind="drone"]').evaluateAll(els=>{
      const w=document.querySelector('#map-world').getBoundingClientRect();
      return els.map(e=>{const r=e.getBoundingClientRect();return {id:e.dataset.id,
        x:(r.left+r.width/2-w.left)/w.width*100,y:(r.top+r.height/2-w.top)/w.height*100};});
    });
    assert.ok(dom.length>0,'No drone markers on screen');
    for (const marker of dom) {
      const d=src.drones.find(x=>x.id===marker.id), s=sim.drones[marker.id];
      assert.ok(d?.position&&s,'Missing socket or simulator source for '+marker.id);
      const p=d.position.position, [x,y]=projectIndependent(p.latitude,p.longitude,meta);
      assert.ok(Math.abs(marker.x-x)<.08&&Math.abs(marker.y-y)<.08,'Map marker differs from socket position for '+marker.id);
      if(d.status==='Live') assert.ok(meters(p,s)<35,'Simulator and socket positions diverge for '+marker.id);
    }
    const chosen=await page.locator('#drone-select').inputValue(), d=src.drones.find(x=>x.id===chosen);
    const altitude=await page.locator('#metric-altitude').innerText();
    assert.equal(altitude,Math.round(d.position.position.height)+' m','Displayed altitude differs from socket');
    await page.getByRole('button',{name:/All fields/}).click();
    const temp=await page.locator('#all-fields .field-row').filter({hasText:'battery.temperature'}).innerText();
    assert.ok(temp.includes(String(d.fields.battery.value.temperature)),'Expanded telemetry differs from socket');
    await page.getByRole('button',{name:/All fields/}).click();
    return dom.length+' map positions agree with socket projection and live simulator values; altitude '+altitude+'.';
  });
  await check('Moving simulator data reaches the map','04b-moving.png',page,async()=>{
    const id='drone-3', initial=(await get(COCKPIT+'/api/control/state')).drones[id];
    assert.equal(initial.status,'standby','Drone 3 must be on the ground for this scenario');
    await post(COCKPIT+'/api/control/command',{deviceId:id,type:'takeoff'});
    try {
      await page.locator('#drone-select').selectOption(id);
      await wait(async()=> (await get(COCKPIT+'/api/control/state')).drones[id].status==='in_flight',16000);
      await sleep(2200);
      const [src,sim]=await Promise.all([get(BASE+'/api/source'),get(COCKPIT+'/api/control/state')]);
      const d=src.drones.find(x=>x.id===id), s=sim.drones[id];
      assert.ok(meters(initial,s)>10,'Simulator did not move');
      assert.ok(meters(d.position.position,s)<35,'Moving socket position differs from simulator');
      assert.equal(await page.locator('#metric-altitude').innerText(),Math.round(d.position.position.height)+' m');
      return 'The simulator moved '+Math.round(meters(initial,s))+' m; socket position and displayed altitude followed.';
    } finally { await post(COCKPIT+'/api/control/command',{deviceId:id,type:'land'}); }
  });
  await check('Camera selection follows the drone','05-video.png',page,async()=>{
    const src=await get(BASE+'/api/source'), second=src.drones[1];
    assert.ok(second?.video?.url,'Second drone has no video URL');
    await page.locator('#drone-select').selectOption(second.id);
    await wait(async()=>await page.locator('#video-caption').innerText()===(second.name.toUpperCase()+' / CAMERA 01'));
    await wait(async()=>requests.some(u=>u===second.video.url)&&await page.locator('#video-state').innerText()==='Live',20000);
    const t1=await page.locator('#drone-video').evaluate(v=>v.currentTime); await sleep(1200);
    const t2=await page.locator('#drone-video').evaluate(v=>v.currentTime);
    assert.ok(t2>t1,'Camera frames did not advance');
    return 'Selected '+second.name+' requested its own WHEP URL and advanced from '+t1.toFixed(1)+'s to '+t2.toFixed(1)+'s.';
  });
  await check('Old telemetry is visibly stale','06-stale.png',page,async()=>{
    // Exercise the supplied environment fault, independent of product defect switches.
    await post(COCKPIT+'/api/control/fault',{kind:'socket-drop',value:100,seconds:12});
    try {
    await sleep(3900);
    const delayed=await page.locator('#telemetry-state').innerText();
    assert.match(delayed,/^Delayed/,'Intermediate age should be delayed, got '+delayed);
    await sleep(4000);
      const src=await get(BASE+'/api/source'), id=await page.locator('#drone-select').inputValue();
      const d=src.drones.find(x=>x.id===id), label=await page.locator('#telemetry-state').innerText();
      assert.ok(Date.now()-d.positionAt>6000,'Source did not become stale');
      assert.match(label,/^Stale/,'Screen says '+label+' while the socket has not updated for '+Math.round((Date.now()-d.positionAt)/1000)+'s.');
      assert.equal(await page.locator('#metric-altitude').innerText(),Math.round(d.position.position.height)+' m','Stale altitude differs from last socket value');
      return 'After '+Math.round((Date.now()-d.positionAt)/1000)+'s without telemetry, the screen says '+label+'.';
    } finally { await fetch(COCKPIT+'/api/control/fault/socket-drop',{method:'DELETE'}); await sleep(2300); }
  });
  await check('Frozen video is not labelled live','07-freeze.png',page,async()=>{
    const id=await page.locator('#drone-select').inputValue();
    await post(COCKPIT+'/api/control/fault',{kind:'video-freeze',deviceId:id,seconds:12});
    try {
      await sleep(9300);
      const state=await page.locator('#video-state').innerText();
      assert.notEqual(state,'Live','Frozen camera still labelled Live');
      return 'During the stopped stream, the camera label changed to '+state+'.';
    } finally { await fetch(COCKPIT+'/api/control/fault/video-freeze?deviceId='+encodeURIComponent(id),{method:'DELETE'}); await sleep(2500); }
  });
  await check('Reconnect preserves one copy of each event','08-reconnect.png',page,async()=>{
    assert.ok(roomId,'Incident creation did not complete');
    await page.getByRole('button',{name:'Room options'}).click();
    await page.getByRole('button',{name:'Reconnect room'}).click();
    await wait(async()=>await page.locator('#connection').innerText()==='Connected');
    await sleep(1200);
    await page.getByRole('button',{name:'History',exact:true}).click();
    await page.locator('#history-telemetry').check();
    const ids=await page.locator('#history-events [data-event-id]').evaluateAll(els=>els.map(e=>e.dataset.eventId));
    const publicRecord=await get(BASE+'/api/rooms/'+roomId);
    const api=await get(BASE+'/api/rooms/'+roomId+'?viewer='+encodeURIComponent(publicRecord.ownerId));
    assert.equal(new Set(ids).size,ids.length,'History contains duplicate event IDs: '+JSON.stringify(ids.filter((v,i)=>ids.indexOf(v)!==i)));
    assert.equal(ids.length,api.events.length,'Screen history count differs from room API');
    return ids.length+' rendered events match the API with unique IDs after reconnect.';
  });
  await check('Keyboard navigation and ordered history','08b-history.png',page,async()=>{
    await page.getByRole('button',{name:'Live room',exact:true}).focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.getByRole('button',{name:'Place marker'}).isVisible());
    await page.getByRole('button',{name:'History',exact:true}).focus();
    await page.keyboard.press('Enter');
    const api=await get(BASE+'/api/rooms/'+roomId);
    const seq=api.events.map(e=>Number(e.id.split(':').at(-1)));
    assert.ok(seq.every((v,i)=>i===0||v>seq[i-1]),'Recorded event sequence is out of order');
    const times=api.events.map(e=>e.at);
    assert.ok(times.every((v,i)=>i===0||v>=times[i-1]),'Recorded timestamps are out of order');
    return 'Primary views work by keyboard; the incident record has increasing IDs and timestamps.';
  });
  await check('Short running-session stability','08c-stability.png',page,async()=>{
    await page.getByRole('button',{name:'Live room',exact:true}).click();
    const frames=await page.evaluate(()=>new Promise(resolve=>{
      let n=0, start=performance.now();
      function tick(t){n++;if(t-start>=4000)resolve(n);else requestAnimationFrame(tick);}
      requestAnimationFrame(tick);
    }));
    assert.ok(frames>=32,'Only '+frames+' animation frames in four seconds');
    return frames+' browser animation frames over four seconds with live data and two participants.';
  });
  await check('Close incident and retain a read-only record','09-closed.png',page,async()=>{
    assert.ok(roomId,'Incident creation did not complete');
    await page.getByRole('button',{name:'Room options'}).click();
    await page.locator('#end-room').click();
    await page.locator('#confirm-end').click();
    await wait(async()=> (await get(BASE+'/api/rooms/'+roomId)).endedAt);
    assert.match(await page.locator('#room-state').innerText(),/Closed/);
    assert.ok(await page.getByRole('button',{name:'Invite',exact:true}).isDisabled());
    const api=await get(BASE+'/api/rooms/'+roomId);
    assert.ok(api.events.some(e=>e.text==='Incident closed'));
    return 'Closure is recorded and the live invitation is disabled.';
  });
} catch(e) {
  checks.push({name:'Browser setup',pass:false,detail:e.message});
} finally {
  await a.tracing.stop({path:path.join(evidence,runId+'-owner-trace.zip')}).catch(()=>{});
  await b.tracing.stop({path:path.join(evidence,runId+'-observer-trace.zip')}).catch(()=>{});
  await browser.close();
  const passed=checks.filter(c=>c.pass).length;
  const report={runId,at:new Date().toISOString(),summary:passed+' of '+checks.length+' browser checks passed',
    checks,traces:[runId+'-owner-trace.zip',runId+'-observer-trace.zip'],roomId};
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  if(passed!==checks.length) process.exitCode=1;
}
