import {freshness} from './geo.js';

// One shared connection carries room operations and server-originated telemetry.
window.__FIELD_PREVIEW__=true;window.__FIELD_CLOUD__=true;
// Keep reports from older checker versions from appearing current after a deployment.
const FLAGS='field-atlas.cloud.flags.v2',REPORT='field-atlas.cloud.report.v2';
const defaults={doubleJoin:false,staleLive:false,duplicateReplay:false};
let flags={...defaults,...JSON.parse(localStorage.getItem(FLAGS)||'{}')};
let rawSource=null,frozen=null,socket;
const nativeFetch=window.fetch.bind(window);
function sourceView() {
  if(!rawSource) return {connected:false,drones:[],mode:'connecting'};
  if(!flags.staleLive) return rawSource;
  if(!frozen) {
    frozen=structuredClone(rawSource);
    for(const d of frozen.drones) {
      if(Number.isFinite(d.positionAt)) d.positionAt-=9000;
      if(d.fields?.global_position) d.fields.global_position.at=d.positionAt;
    }
  }
  const now=Date.now();return {...frozen,now,drones:frozen.drones.map(d=>({...d,status:freshness(d.positionAt,now,frozen.connected)}))};
}
class Wire {
  constructor(){this.ws=null;this.opening=null;this.pending=new Map();this.retry=null;}
  ensure() {
    if(this.ws?.readyState===WebSocket.OPEN) return Promise.resolve();
    if(this.opening) return this.opening;
    this.opening=new Promise((resolve,reject)=>{
      const url=new URL('/api/live',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
      const ws=new WebSocket(url);this.ws=ws;
      const timeout=setTimeout(()=>ws.close(),10000);
      ws.onopen=()=>{clearTimeout(timeout);this.opening=null;resolve();socket?.opened();};
      ws.onmessage=e=>{
        let m;try{m=JSON.parse(e.data);}catch{return;}
        if(m.id) {const p=this.pending.get(m.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(m.id);p.resolve(m);}
        else if(m.event==='source') {rawSource=m.data;updateBadge();socket?.fire('source',sourceView());}
        else if(m.event) socket?.fire(m.event,m.data);
      };
      ws.onclose=()=>{
        clearTimeout(timeout);this.opening=null;if(this.ws===ws)this.ws=null;
        reject(new Error('Connection interrupted'));
        for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('Connection interrupted'));}this.pending.clear();
        rawSource=null;frozen=null;updateBadge();socket?.closed();
        if(socket?.wanted&&navigator.onLine) this.retry=setTimeout(()=>void socket.connect(),1800);
      };
      ws.onerror=()=>ws.close();
    });return this.opening;
  }
  async request(message,ms=8000) {
    await this.ensure();const id=crypto.randomUUID();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('Request timed out'));},ms);
      this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({...message,id}));
    });
  }
  close(){clearTimeout(this.retry);this.ws?.close();}
}
const wire=new Wire();
class CloudSocket {
  constructor(){this.connected=false;this.wanted=false;this.handlers=new Map();}
  on(n,fn){const a=this.handlers.get(n)||[];a.push(fn);this.handlers.set(n,a);return this;}
  fire(n,d){for(const fn of this.handlers.get(n)||[])fn(d);}
  opened(){if(!this.wanted||this.connected)return;this.connected=true;this.fire('connect');this.fire('lab:flags',flags);
    clearInterval(this.beat);this.beat=setInterval(()=>void wire.request({op:'heartbeat'}).catch(()=>{}),10000);}
  closed(){if(!this.connected)return;this.connected=false;clearInterval(this.beat);this.fire('disconnect');}
  async connect(){this.wanted=true;try{await wire.ensure();this.opened();}catch{if(this.wanted)wire.retry=setTimeout(()=>void this.connect(),1800);}return this;}
  disconnect(){this.wanted=false;wire.close();this.closed();return this;}
  timeout(ms){return {emit:(name,body,cb)=>this.emit(name,body,cb,ms)};}
  emit(name,body,cb=()=>{},ms=8000){
    void wire.request({op:'event',name,body},ms).then(m=>cb(null,m.result)).catch(e=>cb(e));return this;
  }
}
window.io=()=>socket=new CloudSocket();
function applyFlags() {
  frozen=null;socket?.fire('lab:flags',flags);socket?.fire('source',sourceView());
}
const json=(data,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}}));
window.fetch=async(input,init={})=>{
  const u=new URL(typeof input==='string'?input:input.url,location.href);
  if(u.origin!==location.origin||!u.pathname.startsWith('/api/'))return nativeFetch(input,init);
  const path=u.pathname+u.search,method=init.method||'GET',body=init.body?JSON.parse(init.body):{};
  if(u.pathname==='/api/lab/flags'){
    if(method==='POST'){flags={...flags,...Object.fromEntries(Object.entries(body).filter(([k,v])=>k in defaults&&typeof v==='boolean'))};
      localStorage.setItem(FLAGS,JSON.stringify(flags));applyFlags();}return json(flags);
  }
  if(u.pathname==='/api/validation/report')return json({running:false,report:JSON.parse(localStorage.getItem(REPORT)||'null')});
  if(u.pathname==='/api/validation/run'&&method==='POST'){
    setTimeout(async()=>{let report;try{report=await (await import('./preview-validate.js')).validate();}catch(e){report={error:e.message};}
      localStorage.setItem(REPORT,JSON.stringify(report));socket?.fire('validation:done',report);},250);return json({running:true},202);
  }
  try{const m=await wire.request({op:'api',path,method,body});return json(m.result,m.status);}
  catch(e){return json({error:e.message},503);}
};
window.addEventListener('storage',e=>{if(e.key===FLAGS){flags={...defaults,...JSON.parse(e.newValue||'{}')};applyFlags();}});
window.__preview={sourceView,discardRoom(){/* Validation rooms expire in shared storage. */}};
function updateBadge(){const badge=document.getElementById('source-badge');if(!badge)return;
  badge.textContent=!rawSource?'Source connecting':rawSource.mode==='flytbase'?(rawSource.connected?'FlytBase feed':'FlytBase disconnected'):'Server simulation';}
document.addEventListener('DOMContentLoaded',()=>{
  const b=document.createElement('button');b.id='source-badge';b.className='preview-badge';b.type='button';b.textContent='Source connecting';
  document.querySelector('.subtitle')?.append(b);b.onclick=()=>window.dispatchEvent(new Event('field:source-info'));
  const copy=document.querySelector('#validation-view .results-panel .panel-copy');
  if(copy) copy.textContent='The browser compares rendered values with the shared room API and the server source view. The local suite also checks the starter simulator directly.';
  const footer=document.querySelector('.shell-footer span:last-child');if(footer)footer.innerHTML='SERVER STREAM <i></i> FIELD ATLAS';updateBadge();
});
