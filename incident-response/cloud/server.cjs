const http=require('node:http');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {WebSocketServer,WebSocket}=require('ws');
const store=require('./store.cjs'),rooms=require('./rooms.cjs'),source=require('./source.cjs');
const clients=new Set();
const server=http.createServer((req,res)=>{
  if(process.env.STATIC_DIR&&!req.url.startsWith('/api/live')) {
    const root=path.resolve(process.env.STATIC_DIR),pathname=new URL(req.url,'http://local').pathname;
    const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) {res.writeHead(404);return res.end();}
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg',
      '.json':'application/json','.mp4':'video/mp4','.pdf':'application/pdf','.txt':'text/plain'};
    const size=fs.statSync(file).size,range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const headers={'content-type':types[path.extname(file)]||'application/octet-stream','accept-ranges':'bytes'};
    if(range) {const start=Number(range[1]),end=Math.min(range[2]?Number(range[2]):size-1,size-1);
      if(start>end){res.writeHead(416);return res.end();}
      res.writeHead(206,{...headers,'content-range':`bytes ${start}-${end}/${size}`,'content-length':end-start+1});
      return fs.createReadStream(file,{start,end}).pipe(res);}
    res.writeHead(200,{...headers,'content-length':size});return fs.createReadStream(file).pipe(res);
  }
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
  res.end(JSON.stringify({service:'field-atlas',storage:store.configured(),mode:process.env.FLYTBASE_SOCKET_URL?'flytbase':'simulator'}));
});
const wss=new WebSocketServer({server,maxPayload:700000});
const send=(c,data)=>{if(c.ws.readyState===WebSocket.OPEN) c.ws.send(JSON.stringify(data));};
function emit(c,event,data) {send(c,{event,data});}
function sourceFor(r) {
  const s=source.snapshot();return {...s,drones:s.drones.filter(d=>r.droneIds.includes(d.id))};
}
async function api(path,method,body) {
  const u=new URL(path,'http://local'),p=u.pathname;
  if(p==='/api/source'&&method==='GET') return source.snapshot();
  if(p==='/api/rooms'&&method==='POST') {
    const r=await rooms.create(String(body.title||'Untitled incident').slice(0,80),String(body.ownerId||''));
    return rooms.view(r,body.ownerId);
  }
  const match=p.match(/^\/api\/rooms\/([\w-]+)$/);
  if(match&&method==='GET') return rooms.view(await rooms.read(match[1]),u.searchParams.get('viewer')||'',u.searchParams.has('history'));
  throw rooms.fail('Unknown endpoint',404);
}
async function handle(c,m) {
  if(m.op==='api') return api(String(m.path||''),m.method||'GET',m.body||{});
  if(m.op==='heartbeat') {if(c.roomId&&c.personId) await rooms.heartbeat(c.roomId,c.personId,c.id);return {ok:true};}
  if(m.op!=='event') throw rooms.fail('Unknown operation');
  const b=m.body||{};
  if(m.name==='room:watch') {
    const r=await rooms.read(b.roomId);
    if(c.roomId&&c.personId) await rooms.leave(c.roomId,c.personId,c.id);
    c.roomId=b.roomId;c.personId=null;c.version=-1;void syncRoom(c.roomId);
    return {room:await rooms.view(r)};
  }
  if(m.name==='room:join') {
    if(c.roomId===b.roomId&&c.personId===b.personId) return {room:await rooms.view(await rooms.read(c.roomId),c.personId)};
    if(c.roomId&&c.personId) await rooms.leave(c.roomId,c.personId,c.id);
    const room=await rooms.join(b.roomId,b,c.id);c.roomId=b.roomId;c.personId=b.personId;c.version=-1;
    void syncRoom(c.roomId);
    return {room};
  }
  if(m.name==='room:leave') {if(c.roomId) await rooms.leave(c.roomId,c.personId,c.id);c.roomId=null;return {ok:true};}
  if(m.name==='room:action') {
    if(!c.roomId) throw rooms.fail('Join the room first');
    await rooms.action(c.roomId,c.personId,b);void syncRoom(c.roomId);return {ok:true};
  }
  throw rooms.fail('Unknown event');
}
const roomCache=new Map(),syncing=new Map(),maintenance=new Map();
const roomClients=id=>[...clients].filter(c=>c.roomId===id);
async function syncRoom(id) {
  if(!roomClients(id).length) return;
  if(syncing.has(id)) {syncing.get(id).dirty=true;return;}
  const state={dirty:false};syncing.set(id,state);
  try {
    do {
      state.dirty=false;
      const r=await rooms.read(id),live=await rooms.active(id),signature=r.version+'|'+[...live].sort().join(',');
      roomCache.set(id,r);
      for(const c of roomClients(id)) {
        if(c.version!==signature) {c.version=signature;emit(c,'room',await rooms.view(r,c.personId,false,live));}
      }
    } while(state.dirty&&roomClients(id).length);
  } catch {} finally {syncing.delete(id);}
}
function updated(key) {
  const match=key.match(/^field-atlas:room:([\w-]+)$/);
  if(match) void syncRoom(match[1]);
}
function tick() {
  const feed=source.snapshot(),ids=new Set([...clients].map(c=>c.roomId).filter(Boolean));
  for(const id of ids) {
    const r=roomCache.get(id);
    if(!r) {void syncRoom(id);continue;}
    if(!r.endedAt) {
      const filtered={...feed,drones:feed.drones.filter(d=>r.droneIds.includes(d.id))};
      for(const c of roomClients(id)) emit(c,'source',filtered);
    }
    const last=maintenance.get(id)||0,now=Date.now();
    if(now-last>=(store.subscriptionReady()?10000:4000)) {maintenance.set(id,now);void syncRoom(id);}
    if(!id.startsWith('demo')&&!r.endedAt&&feed.connected&&now-(r.lastSampleAt||0)>=30000&&!syncing.has('sample:'+id)) {
      syncing.set('sample:'+id,{});
      void (r.droneIds.length?rooms.checkpoint(id,feed):rooms.initializeAssets(id,feed))
        .catch(()=>{}).finally(()=>syncing.delete('sample:'+id));
    }
  }
  for(const id of roomCache.keys()) if(!ids.has(id)) {roomCache.delete(id);maintenance.delete(id);}
}
let timer;
wss.on('connection',ws=>{
  const c={ws,id:randomUUID(),roomId:null,personId:null,version:-1};clients.add(c);
  if(!timer) {timer=setInterval(tick,1000);void store.subscribe(updated);}
  let chain=Promise.resolve();
  ws.on('message',bytes=>{chain=chain.then(async()=>{
    let m;try {m=JSON.parse(bytes.toString());} catch {return;}
    try {const result=await handle(c,m);if(m.id) send(c,{id:m.id,result,status:200});}
    catch(e) {if(m.id) send(c,{id:m.id,result:{error:e.status?e.message:'Shared service is unavailable'},status:e.status||503});}
  }).catch(()=>{});});
  ws.on('close',()=>{
    clients.delete(c);if(c.roomId) void rooms.leave(c.roomId,c.personId,c.id).catch(()=>{});
    if(!clients.size&&timer) {clearInterval(timer);timer=null;store.unsubscribe();roomCache.clear();maintenance.clear();}
  });
  ws.on('error',()=>{});
});
module.exports=server;
