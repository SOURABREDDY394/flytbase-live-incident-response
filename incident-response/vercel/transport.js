import { freshness } from './geo.js';

// A browser-local simulator for the hosted preview. The full local application
// continues to use the starter's Socket.IO connection and WHEP streams.
window.__FIELD_PREVIEW__ = true;
const KEY = 'flytbase.field-atlas.preview.v1';
const REPORT = KEY + '.report';
const uid = () => crypto.randomUUID();
const defaults = () => ({ doubleJoin:false, staleLive:false, duplicateReplay:false });
const read = () => JSON.parse(localStorage.getItem(KEY) || 'null');
const sockets = new Set();
const event = (room, type, actor, text, extra = {}) => {
  const e = { id:room.id + ':' + (++room.seq), type, actor, text, at:Date.now(), ...extra };
  room.events.push(e); return e;
};
const devices = [1,2,3,4].map((n) => ({
  id:'drone-' + n, name:'Drone ' + n, type:'drone',
  latitude:18.5613 + (n-2)*.00028, longitude:73.6957 + (n-2)*.00075,
  height:[42,38,51,34][n-1], speed:[3.2,2.8,4.1,2.1][n-1], battery:[86,74,92,68][n-1],
}));
function sourceView() {
  const now = Date.now(), state=read(), stale=state.flags.staleLive;
  const at = stale ? (state.staleAt || now-9000) : now;
  return { connected:navigator.onLine, now, revision:Math.floor(now/1000), drones:devices.map((d,i) => {
    const phase=at/1000/8+i*1.3;
    const position = { position:{latitude:d.latitude+Math.sin(phase)*.00006,
      longitude:d.longitude+Math.cos(phase)*.00006,height:d.height}, speed:{horizontal:d.speed}, timestamp:at };
    const video = {enabled:true,url:'/media/sample-' + (i+1) + '.mp4'};
    return {id:d.id,name:d.name,type:d.type,position,positionAt:at,status:freshness(at,now,navigator.onLine),video,
      fields:{global_position:{value:position,at},battery:{value:{percent:d.battery},at},
        flight_status:{value:{flight_status:'in_flight'},at},video:{value:video,at}}};
  }) };
}
function newRoom(title, ownerId, demo = false) {
  const now = Date.now(), id = demo ? 'demo' : uid();
  const r = {id,title,ownerId,startedAt:demo?now-18*60000-42000:now,endedAt:null,seq:0,
    droneIds:devices.map(d=>d.id),participants:{},markers:[],events:[]};
  event(r,'system','System','Incident opened');
  if (demo) {
    for (const [pid,name,role,latitude,longitude,state] of [
      ['p-maya','Maya Chen','Field lead',18.5631,73.6952,'connected'],
      ['p-jordan','Jordan Lee','Site operator',18.5595,73.6976,'connected'],
      ['p-sam','Sam Rivera','Utility crew',18.5629,73.6990,'stale'],
    ]) {
      r.participants[pid]={id:pid,name,role,latitude,longitude,state,demo:true,joinedAt:now-12*60000,locationAt:now-1200};
      event(r,'presence',name,'Joined the incident');
    }
    r.markers.push({id:'m-east',type:'point',label:'East access point',actor:'Maya Chen',points:[[18.5599,73.699]],at:now-90000},
      {id:'m-perimeter',type:'area',label:'Incident perimeter',actor:'Maya Chen',points:[[18.5626,73.6949],[18.5598,73.698]],at:now-80000});
    event(r,'marker','Maya Chen','Marked East access point');
    event(r,'message','Maya Chen','East access point is clear. Staging at the gate.',{to:'all'});
    event(r,'message','Jordan Lee','Copy. Drone 1 is showing the east side.',{to:'all'});
  }
  return r;
}
if (!read()) localStorage.setItem(KEY, JSON.stringify({flags:defaults(),rooms:{demo:newRoom('West Industrial Park',null,true)}}));
function save(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
  queueMicrotask(() => { for (const s of sockets) s.refresh(); });
}
function visibleRoom(r, viewer = '') {
  if (!r) return null;
  return {...r,participants:Object.values(r.participants),events:r.events.filter(e=>!e.to||e.to==='all'||e.actorId===viewer||e.to===viewer)};
}
function action(s, b) {
  const state = read(), r=state.rooms[s.roomId], p=r?.participants[s.personId];
  if (!r || !p || r.endedAt) return {error:'Incident is not live'};
  const actor=p.name;
  if (b.type==='message') {
    const text=String(b.text||'').trim().slice(0,1500);
    if (!text) return {error:'Message is empty'};
    if (b.clientId && r.events.some(e=>e.type==='message'&&e.actorId===p.id&&e.clientId===b.clientId)) return {ok:true};
    event(r,'message',actor,text,{to:r.participants[b.to]?b.to:'all',actorId:p.id,context:b.context||null,clientId:b.clientId||null});
  } else if (b.type==='marker') {
    if (!Array.isArray(b.points)||!b.points.length) return {error:'Choose a map location'};
    const old=r.markers.find(m=>m.id===b.replaceId); if(old) old.replacedAt=Date.now();
    const m={id:uid(),type:b.shape==='area'?'area':'point',label:String(b.label||'Map note').slice(0,80),points:b.points.slice(0,2),actor,at:Date.now()};
    r.markers.push(m); event(r,'marker',actor,(old?'Updated ':'Marked ')+m.label,{markerId:m.id});
  } else if (b.type==='location') {
    if (!Number.isFinite(b.latitude)||!Number.isFinite(b.longitude)) return {error:'Invalid location'};
    Object.assign(p,{latitude:b.latitude,longitude:b.longitude,locationAt:Date.now()}); event(r,'location',actor,'Updated shared location');
  } else if (b.type==='share') {
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(b.image||'')) return {error:'Choose a supported image'};
    event(r,'share',actor,String(b.caption||'Site photo').slice(0,200),{image:b.image,context:b.context||null});
  } else if (b.type==='drones') {
    if (r.ownerId!==p.id) return {error:'Only the incident owner can change room drones'};
    const ids=devices.filter(d=>b.ids?.includes(d.id)).map(d=>d.id); if(!ids.length) return {error:'Select at least one drone'};
    r.droneIds=ids; event(r,'system',actor,'Updated the incident drone list');
  } else if (b.type==='receipt') {
    const m=r.events.find(e=>e.id===b.eventId&&e.type==='message');
    if(m&&m.actorId!==p.id&&(m.to==='all'||m.to===p.id)) { m.receipts??=[]; if(!m.receipts.includes(p.id)) m.receipts.push(p.id); }
  } else if (b.type==='close') {
    if(r.ownerId!==p.id) return {error:'Only the incident owner can close this room'};
    r.endedAt=Date.now(); r.closedSource=sourceView(); event(r,'system',actor,'Incident closed');
  } else return {error:'Unknown action'};
  try { save(state); } catch { return {error:'Browser storage is full. Try a smaller photo.'}; }
  return {ok:true};
}
class PreviewSocket {
  constructor() { this.connected=false; this.handlers=new Map(); sockets.add(this); }
  on(name, fn) { const list=this.handlers.get(name)||[]; list.push(fn); this.handlers.set(name,list); return this; }
  fire(name, value) { for (const fn of this.handlers.get(name)||[]) fn(value); }
  connect() { if(this.connected||!navigator.onLine) return this; this.connected=true; this.fire('connect'); this.refresh(); return this; }
  leave() {
    if(!this.roomId) return;
    const state=read(), r=state.rooms[this.roomId], p=r?.participants[this.personId];
    if(p&&!r.endedAt) {p.state='disconnected';p.disconnectedAt=Date.now();event(r,'presence',p.name,'Disconnected');save(state);}
    this.roomId=null;
  }
  disconnect() { if(this.connected) {this.leave();this.connected=false;this.fire('disconnect');} return this; }
  refresh() {
    if(!this.connected) return;
    const state=read(); this.fire('lab:flags',state.flags);
    if(this.roomId) {
      const r=state.rooms[this.roomId]; if(!r) return;
      this.fire('room',visibleRoom(r,this.personId));
      const v=sourceView(); this.fire('source',{...v,drones:v.drones.filter(d=>r.droneIds.includes(d.id))});
    }
  }
  timeout() { return {emit:(name,b,cb)=>this.emit(name,b,(result)=>cb(null,result))}; }
  emit(name,b,cb=()=>{}) {
    if(name==='room:leave') {this.leave();return;}
    if(name==='room:join') {
      const state=read(), r=state.rooms[b.roomId];
      if(!r||r.endedAt) return cb({error:'This incident is closed or unavailable'});
      if(!b.personId||!String(b.name||'').trim()) return cb({error:'A name is required'});
      const already=this.roomId===r.id&&this.personId===b.personId;
      if(this.roomId&&!already) this.leave();
      const old=r.participants[b.personId], now=Date.now();
      const p=old||{id:b.personId,role:b.role||'Participant',joinedAt:now,latitude:18.5598,longitude:73.6928,locationAt:now};
      Object.assign(p,{name:String(b.name).trim().slice(0,40),state:'connected',disconnectedAt:null});
      r.participants[p.id]=p; this.roomId=r.id;this.personId=p.id;
      if(!already) event(r,'presence',p.name,old?'Reconnected':'Joined the incident');
      if(r.id==='demo'&&!r.ownerId) r.ownerId=p.id;
      save(state); return cb({room:visibleRoom(r,p.id)});
    }
    if(name==='room:action') return cb(action(this,b));
  }
}
window.io = () => new PreviewSocket();
window.addEventListener('storage', e => { if(e.key===KEY) for(const s of sockets) s.refresh(); });
window.addEventListener('pagehide', () => { for(const s of sockets) s.leave(); });
setInterval(() => { for(const s of sockets) if(s.connected&&s.roomId) {
  const v=sourceView(), r=read().rooms[s.roomId];
  if(r) s.fire('source',{...v,drones:v.drones.filter(d=>r.droneIds.includes(d.id))});
} }, 1000);

const nativeFetch = window.fetch.bind(window);
const json = (data,status=200) => Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}}));
window.fetch = (input, init={}) => {
  const u=new URL(typeof input==='string'?input:input.url,location.href);
  if(u.origin!==location.origin||!u.pathname.startsWith('/api/')) return nativeFetch(input,init);
  const state=read(), b=init.body?JSON.parse(init.body):{}, p=u.pathname;
  if(p==='/api/source') return json(sourceView());
  if(p==='/api/lab/flags') {
    if(init.method==='POST') {
      for(const k of Object.keys(state.flags)) if(typeof b[k]==='boolean') state.flags[k]=b[k];
      if(b.staleLive===true) state.staleAt=Date.now()-9000;
      if(b.staleLive===false) delete state.staleAt;
      save(state);
    }
    return json(state.flags);
  }
  if(p==='/api/rooms'&&init.method==='POST') {
    const r=newRoom(String(b.title||'Untitled incident').slice(0,80),b.ownerId||''); state.rooms[r.id]=r; save(state); return json(visibleRoom(r,b.ownerId),201);
  }
  const match=p.match(/^\/api\/rooms\/([\w-]+)$/);
  if(match) {const r=state.rooms[match[1]];return r?json(visibleRoom(r,u.searchParams.get('viewer')||'')):json({error:'Room not found'},404);}
  if(p==='/api/validation/report') return json({running:false,report:JSON.parse(localStorage.getItem(REPORT)||'null')});
  if(p==='/api/validation/run'&&init.method==='POST') {
    setTimeout(async()=>{
      let report;
      try {const {validate}=await import('./preview-validate.js');report=await validate();}
      catch(e) {report={error:e.message};}
      localStorage.setItem(REPORT,JSON.stringify(report)); for(const s of sockets) s.fire('validation:done',report);
    },250);
    return json({running:true},202);
  }
  return json({error:'Preview endpoint unavailable'},404);
};
window.__preview = {sourceView,discardRoom(id) { const state=read();if(id!=='demo') {delete state.rooms[id];save(state);} },
  downloadReport() {return JSON.parse(localStorage.getItem(REPORT)||'null');} };
document.addEventListener('DOMContentLoaded',()=>{
  const badge=document.createElement('span');badge.className='preview-badge';badge.textContent='Browser simulation';
  document.querySelector('.subtitle')?.append(badge);
  const label=document.querySelector('.video-label');if(label?.lastChild) label.lastChild.textContent=' SIMULATED FEED';
  const footer=document.querySelector('.shell-footer span:last-child');if(footer) footer.innerHTML='BROWSER SIMULATION <i></i> FIELD ATLAS';
});
