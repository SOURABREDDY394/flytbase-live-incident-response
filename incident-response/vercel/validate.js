const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(fn, ms=9000, label='preview') {
  const end=Date.now()+ms;
  while(Date.now()<end) {try {const v=await fn();if(v) return v;} catch {} await sleep(150);}
  throw new Error('Timed out waiting for '+label);
}
const get = async url => {const r=await fetch(url);if(!r.ok) throw new Error('Could not read the room');return r.json();};
const assert = (condition,message) => {if(!condition) throw new Error(message);};

export async function validate() {
  const checks=[];
  async function check(name,fn) {
    try {checks.push({name,pass:true,detail:await fn()});}
    catch(e) {checks.push({name,pass:false,detail:e.message});}
  }
  await check('Map positions match the simulator',async()=>{
    const meta=window.__fieldMapMeta||await get('/map-metadata.json'), source=window.__preview.sourceView();
    const markers=[...document.querySelectorAll('#map-points [data-kind="drone"]')];
    assert(markers.length>0,'No aircraft are displayed');
    for(const el of markers) {
      const d=source.drones.find(x=>x.id===el.dataset.id); assert(d,'A displayed aircraft is absent from the simulator');
      const {latitude,longitude}=d.position.position, n=256*2**meta.zoom, rad=latitude*Math.PI/180;
      const x=((longitude+180)/360*n-meta.left)/meta.width*100;
      const y=((1-Math.log(Math.tan(rad)+1/Math.cos(rad))/Math.PI)/2*n-meta.top)/meta.height*100;
      assert(Math.abs(parseFloat(el.style.left)-x)<.1&&Math.abs(parseFloat(el.style.top)-y)<.1,'A map marker disagrees with its source');
    }
    return `${markers.length} displayed aircraft match their projected positions.`;
  });
  await check('Telemetry freshness and altitude',async()=>{
    const id=document.querySelector('#drone-select').value;
    const d=window.__preview.sourceView().drones.find(x=>x.id===id);assert(d,'No aircraft is selected');
    const status=document.querySelector('#telemetry-state').textContent.split(' · ')[0];
    const altitude=parseInt(document.querySelector('#metric-altitude').textContent,10);
    assert(status===d.status,`Screen says ${status}; simulator says ${d.status}.`);
    assert(altitude===Math.round(d.position.position.height),`Screen altitude ${altitude} m differs from the simulator.`);
    return `The selected aircraft shows ${status} and ${altitude} m.`;
  });
  await check('Selected camera playback',async()=>{
    const video=document.querySelector('#drone-video'), start=video.currentTime;
    await until(()=>video.readyState>=2&&video.currentTime!==start,5000);
    const d=window.__preview.sourceView().drones.find(x=>x.id===document.querySelector('#drone-select').value);
    assert(new URL(video.currentSrc).pathname===d.video.url,'The camera does not match the selected aircraft');
    return 'The selected sample camera is playing and its time advances.';
  });
  let id, frame;
  try {
    const res=await fetch('/api/rooms',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({title:'Preview validation',ownerId:crypto.randomUUID()})});
    id=(await res.json()).id;
    frame=document.createElement('iframe');frame.title='Isolated preview validation';
    frame.style.cssText='position:fixed;left:-12000px;top:0;width:1100px;height:850px;border:0';
    frame.src='/?room='+encodeURIComponent(id);document.body.append(frame);
    const doc=()=>frame.contentDocument;
    await until(()=>doc()?.querySelector('#join-submit')&&doc()?.querySelector('#connection')?.textContent.includes('Connected'),20000,'the room connection');
    doc().querySelector('#join-name').value='Preview participant';
    doc().querySelector('#join-submit').click();doc().querySelector('#join-submit')?.click();
    await until(()=>!doc().querySelector('#dialog').open&&doc().querySelector('#connection')?.dataset.roomJoined==='true'&&
      doc().querySelector('#connection')?.dataset.joinPending==='0',30000,'the join acknowledgement');
    await check('Rapid join matches room participants',async()=>{
      const r=await get('/api/rooms/'+id), rows=[...doc().querySelectorAll('.person-row')];
      const ids=rows.map(x=>x.dataset.personId);
      assert(rows.length===r.participants.length&&new Set(ids).size===ids.length,
        `Screen shows ${rows.length} participants; room has ${r.participants.length}.`);
      return 'Rapid joining produces one visible row per room participant.';
    });
    await check('Chat is recorded once',async()=>{
      const d=doc();d.querySelector('#chat-input').value='Preview validation message';d.querySelector('#chat-form').requestSubmit();
      await until(()=>d.querySelector('#messages')?.textContent.includes('Preview validation message'));
      const r=await get('/api/rooms/'+id), messages=r.events.filter(e=>e.text==='Preview validation message');
      assert(messages.length===1,'The room does not contain exactly one message');
      return 'The message is visible and appears once in the room record.';
    });
    await check('Reconnect preserves event identity',async()=>{
      doc().querySelector('#room-manage').click();doc().querySelector('#reconnect-room').click();
      await until(()=>doc().querySelector('#connection')?.dataset.roomJoined==='false',12000);
      await until(()=>doc().querySelector('#connection')?.dataset.roomJoined==='true',15000);
      doc().querySelector('[data-view="history"]').click();
      await until(()=>!doc().querySelector('#history-view').hidden);
      let detail='Waiting for the room and screen to agree';
      try {
        await until(async()=>{
          const r=await get('/api/rooms/'+id+'?history=1');
          const expected=r.events.filter(e=>e.type!=='telemetry').slice(-100).map(e=>e.id);
          const actual=[...doc().querySelectorAll('#history-events [data-event-id]')].map(e=>e.dataset.eventId);
          const messages=r.events.filter(e=>e.type==='message'||e.type==='share').slice(-60).map(e=>e.id);
          const visible=[...doc().querySelectorAll('#messages [data-message-id]')].map(e=>e.dataset.messageId);
          detail=`Screen has ${visible.length} messages; room has ${messages.length}. History has ${actual.length} of ${expected.length} events.`;
          return JSON.stringify(actual)===JSON.stringify(expected)&&new Set(actual).size===actual.length&&
            JSON.stringify(visible)===JSON.stringify(messages)&&new Set(visible).size===visible.length;
        },12000);
      } catch {throw new Error(detail);}
      return 'Messages and history match the room by ordered event ID after reconnecting.';
    });
  } catch(e) {
    checks.push({name:'Isolated room workflow',pass:false,detail:e.message});
  } finally {frame?.remove();if(id) window.__preview.discardRoom(id);}
  return {at:new Date().toISOString(),summary:`${checks.filter(c=>c.pass).length} of ${checks.length} browser preview checks passed`,checks};
}
