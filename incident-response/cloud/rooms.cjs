const {randomUUID}=require('node:crypto');
const {command,swap,notify}=require('./store.cjs');
const {snapshot}=require('./source.cjs');
const key=id=>`field-atlas:room:${id}`, log=id=>`${key(id)}:events`, presence=id=>`${key(id)}:presence`;
const isDemo=id=>id==='demo'||id==='demo-v2';
const ttl=id=>isDemo(id)?0:604800;
const PRESENCE_MS=30000;
function fail(message,status=400) {return Object.assign(new Error(message),{status});}
function event(r,type,actor,text,extra={}) {
  const e={id:`${r.id}:${++r.seq}`,type,actor,text,at:Date.now(),...extra};r.events.push(e);return e;
}
function newRoom(title,ownerId,demo=false) {
  const now=Date.now(),id=demo?(demo==='demo'?'demo':'demo-v2'):randomUUID();
  const r={id,title,ownerId,startedAt:demo?now-18*60000-42000:now,endedAt:null,seq:0,version:0,
    droneIds:snapshot().drones.map(d=>d.id),participants:{},markers:[],events:[]};
  event(r,'system','System','Incident opened');
  if(demo) {
    for(const [pid,name,role,latitude,longitude,state] of [
      ['p-maya','Maya Chen','Field lead',18.5631,73.6952,'connected'],
      ['p-jordan','Jordan Lee','Site operator',18.5595,73.6976,'connected'],
      ['p-sam','Sam Rivera','Utility crew',18.5629,73.699,'stale']]) {
      r.participants[pid]={id:pid,name,role,latitude,longitude,state,demo:true,joinedAt:now-720000,locationAt:now};
      event(r,'presence',name,'Joined the incident');
    }
    r.markers.push({id:'m-east',type:'point',label:'East access point',actor:'Maya Chen',points:[[18.5599,73.699]],at:now-90000},
      {id:'m-perimeter',type:'area',label:'Incident perimeter',actor:'Maya Chen',points:[[18.5626,73.6949],[18.5598,73.698]],at:now-80000});
    event(r,'marker','Maya Chen','Marked East access point');
    event(r,'message','Maya Chen','East access point is clear. Staging at the gate.',{to:'all'});
    event(r,'message','Jordan Lee','Copy. Drone 1 is showing the east side.',{to:'all'});
    for(const d of snapshot().drones.filter(d=>d.position)) event(r,'telemetry','Telemetry',
      `${d.name} telemetry checkpoint`,{droneId:d.id,position:d.position,sourceAt:d.positionAt});
  }
  return r;
}
async function create(title,ownerId,demo=false) {
  const r=newRoom(title,ownerId,demo);
  const ok=await swap(key(r.id),'',JSON.stringify(r),ttl(r.id),log(r.id),r.events);
  return ok?r:read(r.id);
}
async function read(id) {
  if(!/^[\w-]{1,80}$/.test(id)) throw fail('Invalid room',404);
  const raw=await command('GET',key(id));
  if(!raw&&isDemo(id)) return create('West Industrial Park',null,id);
  if(!raw) throw fail('Room not found',404);
  return JSON.parse(raw);
}
async function mutate(id,fn) {
  await read(id);
  for(let attempt=0;attempt<10;attempt++) {
    const raw=await command('GET',key(id));if(!raw) throw fail('Room not found',404);
    const r=JSON.parse(raw), before=r.seq, result=fn(r);
    if(result===false) return r;
    r.version++;const added=r.events.filter(e=>Number(e.id.split(':').at(-1))>before);
    if(r.events.length>540) {
      const activity=r.events.filter(e=>e.type!=='telemetry').slice(-500);
      const telemetry=r.events.filter(e=>e.type==='telemetry').slice(-40);
      r.events=[...activity,...telemetry].sort((a,b)=>Number(a.id.split(':').at(-1))-Number(b.id.split(':').at(-1)));
    }
    if(await swap(key(id),raw,JSON.stringify(r),ttl(id),log(id),added)) return r;
  }
  throw fail('Room is busy. Please retry.',409);
}
async function active(id) {
  const members=await command('ZRANGEBYSCORE',presence(id),String(Date.now()-PRESENCE_MS),'+inf');
  return new Set((members||[]).map(x=>String(x).split('|')[0]));
}
async function view(r,viewer='',history=false,liveSet=null) {
  const live=liveSet||await active(r.id), participants=Object.values(r.participants)
    .filter(p=>p.demo||live.has(p.id)).map(p=>p.demo?p:
    {...p,state:live.has(p.id)?'connected':'disconnected'});
  let events=r.events;
  if(history) {
    const entries=await command('XRANGE',log(r.id),'-','+','COUNT','10000');
    events=(entries||[]).map(x=>JSON.parse(x[1][1]));
  }
  return {...r,participants,events:events.filter(e=>!e.to||e.to==='all'||e.actorId===viewer||e.to===viewer)};
}
async function join(id,b,connectionId) {
  if(!b.personId||!String(b.name||'').trim()) throw fail('A name is required');
  const prior=await active(id);
  const r=await mutate(id,r=>{
    if(r.endedAt) throw fail('This incident is closed');
    const now=Date.now();
    for(const [pid,p] of Object.entries(r.participants)) {
      if(!p.demo&&pid!==r.ownerId&&pid!==b.personId&&!prior.has(pid)&&now-(p.lastSeenAt||p.joinedAt)>3600000) delete r.participants[pid];
    }
    const old=r.participants[b.personId];
    const p=old||{id:b.personId,role:String(b.role||'Participant').slice(0,40),joinedAt:now,
      latitude:18.5598,longitude:73.6928,locationAt:now};
    const nextName=String(b.name).trim().slice(0,40),reconnected=Boolean(old?.disconnectedAt);
    if(old&&!reconnected&&old.name===nextName) return false;
    p.name=nextName;p.state='connected';p.lastSeenAt=now;delete p.disconnectedAt;r.participants[p.id]=p;
    if(!old||reconnected) event(r,'presence',p.name,old?'Reconnected':'Joined the incident');
  });
  await command('ZADD',presence(id),String(Date.now()),`${b.personId}|${connectionId}`);
  await command('EXPIRE',presence(id),'86400');
  await notify(key(id));
  return view(r,b.personId);
}
async function heartbeat(id,personId,connectionId) {
  await command('ZADD',presence(id),String(Date.now()),`${personId}|${connectionId}`);
  await command('ZREMRANGEBYSCORE',presence(id),'-inf',String(Date.now()-PRESENCE_MS));
  await command('EXPIRE',presence(id),'86400');
}
async function leave(id,personId,connectionId) {
  if(!id||!personId) return;
  await command('ZREM',presence(id),`${personId}|${connectionId}`);
  if(!(await active(id)).has(personId)) await mutate(id,r=>{
    const p=r.participants[personId];
    if(r.endedAt||!p||p.disconnectedAt) return false;
    p.disconnectedAt=p.lastSeenAt=Date.now();p.state='disconnected';
    event(r,'presence',p.name,'Disconnected');
  });
  await notify(key(id));
}
async function checkpoint(id,feed) {
  if(!feed.connected) return;
  return mutate(id,r=>{
    if(r.endedAt||Date.now()-(r.lastSampleAt||0)<30000) return false;
    const drones=feed.drones.filter(d=>r.droneIds.includes(d.id)&&d.position);
    if(!drones.length) return false;
    r.lastSampleAt=Date.now();
    for(const d of drones) event(r,'telemetry','Telemetry',`${d.name} telemetry checkpoint`,
      {droneId:d.id,position:d.position,sourceAt:d.positionAt});
  });
}
async function initializeAssets(id,feed) {
  if(!feed.drones.length) return;
  return mutate(id,r=>{
    if(r.endedAt||r.droneIds.length) return false;
    r.droneIds=feed.drones.map(d=>d.id);event(r,'system','System','Incident aircraft available');
  });
}
async function action(id,personId,b) {
  return mutate(id,r=>{
    const p=r.participants[personId];if(!p||r.endedAt) throw fail('Incident is not live');
    const actor=p.name;
    if(b.type==='message') {
      const text=String(b.text||'').trim().slice(0,1500);if(!text) throw fail('Message is empty');
      const messageKey=b.clientId?`${personId}:${b.clientId}`:null;
      if(messageKey&&((r.messageKeys||[]).includes(messageKey)||r.events.some(e=>e.type==='message'&&e.actorId===personId&&e.clientId===b.clientId))) return false;
      if(messageKey) r.messageKeys=[...(r.messageKeys||[]),messageKey].slice(-2000);
      event(r,'message',actor,text,{to:r.participants[b.to]?b.to:'all',actorId:personId,context:b.context||null,clientId:b.clientId||null});
    } else if(b.type==='marker') {
      if(!Array.isArray(b.points)||!b.points.length) throw fail('Choose a map location');
      const old=r.markers.find(m=>m.id===b.replaceId);if(old) old.replacedAt=Date.now();
      const m={id:randomUUID(),type:b.shape==='area'?'area':'point',label:String(b.label||'Map note').slice(0,80),
        points:b.points.slice(0,2),actor,at:Date.now()};r.markers.push(m);event(r,'marker',actor,(old?'Updated ':'Marked ')+m.label,{markerId:m.id});
    } else if(b.type==='location') {
      if(!Number.isFinite(b.latitude)||!Number.isFinite(b.longitude)) throw fail('Invalid location');
      Object.assign(p,{latitude:b.latitude,longitude:b.longitude,locationAt:Date.now()});event(r,'location',actor,'Updated shared location');
    } else if(b.type==='share') {
      if(!/^data:image\/(png|jpeg|webp);base64,/.test(b.image||'')||b.image.length>550000) throw fail('Choose a supported image under 400 KB');
      event(r,'share',actor,String(b.caption||'Site photo').slice(0,200),{image:b.image,context:b.context||null});
    } else if(b.type==='drones') {
      if(r.ownerId!==personId) throw fail('Only the incident owner can change room drones');
      const ids=snapshot().drones.filter(d=>b.ids?.includes(d.id)).map(d=>d.id);if(!ids.length) throw fail('Select at least one drone');
      r.droneIds=ids;event(r,'system',actor,'Updated the incident drone list',{droneIds:ids});
    } else if(b.type==='receipt') {
      const m=r.events.find(e=>e.id===b.eventId&&e.type==='message');
      if(!m||m.actorId===personId||(m.to!=='all'&&m.to!==personId)||(m.receipts||[]).includes(personId)) return false;
      (m.receipts??=[]).push(personId);
    } else if(b.type==='close') {
      if(r.ownerId!==personId) throw fail('Only the incident owner can close this room');
      r.endedAt=Date.now();r.closedSource=snapshot();event(r,'system',actor,'Incident closed');
    } else throw fail('Unknown action');
  });
}
module.exports={create,read,view,join,leave,heartbeat,action,active,checkpoint,initializeAssets,fail};
