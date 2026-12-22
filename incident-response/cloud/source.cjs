const {io}=require('socket.io-client');
const ORG=process.env.FLYTBASE_ORG_ID || 'flytbase';
const endpoint=process.env.FLYTBASE_SOCKET_URL;
const attrs=['global_position','battery','flight_status','heartbeat','attitude','video','alerts'];
const cache={connected:false,devices:[],data:{},revision:0};
let upstream;
function start() {
  if(!endpoint||upstream) return;
  let auth={'org-id':ORG};
  if(process.env.FLYTBASE_SOCKET_AUTH_JSON) {
    try {auth=JSON.parse(process.env.FLYTBASE_SOCKET_AUTH_JSON);} catch {throw new Error('Invalid FlytBase socket configuration');}
  }
  upstream=io(endpoint,{auth,transports:['websocket'],reconnection:true,reconnectionDelay:1000,reconnectionDelayMax:10000});
  upstream.on('connect',()=>{cache.connected=true;upstream.emit('Subscribe',{topic:'devices'});});
  upstream.on('disconnect',()=>{cache.connected=false;});
  upstream.on('connect_error',()=>{cache.connected=false;});
  upstream.on('devices',list=>{
    if(!Array.isArray(list)) return;
    cache.devices=list.filter(d=>d.type==='drone');
    for(const d of cache.devices) for(const attr of attrs)
      upstream.emit('Subscribe',{topic:`${ORG}/${d.id}/telemetry/${attr}`});
  });
  upstream.onAny((topic,value)=>{
    const p=topic.split('/'); if(p.length!==4||p[0]!==ORG||p[2]!=='telemetry'||!attrs.includes(p[3])) return;
    const d=cache.data[p[1]]??={}, attr=p[3];
    if(attr==='alerts') {d.alerts={value:[...(d.alerts?.value||[]),value].slice(-20),at:Date.now()};return;}
    const at=attr==='global_position'&&Number.isFinite(value?.timestamp)?value.timestamp:Date.now();
    if(!d[attr]||at>=d[attr].at) d[attr]={value,at};
  });
}
function freshness(at,now,connected) {
  if(!Number.isFinite(at)) return 'Unavailable';
  if(!connected) return 'Disconnected';
  return now-at<=2500?'Live':now-at<=6000?'Delayed':'Stale';
}
const devices=[1,2,3,4].map((n,i)=>({id:`drone-${n}`,name:`Drone ${n}`,type:'drone',
  lat:18.5613+(n-2)*.00028,lon:73.6957+(n-2)*.00075,height:[42,38,51,34][i],speed:[3.2,2.8,4.1,2.1][i],battery:[86,74,92,68][i]}));
function snapshot() {
  const now=Date.now();
  if(endpoint) {
    start();
    return {mode:'flytbase',connected:cache.connected,now,revision:Math.floor(now/1000),drones:cache.devices.map(d=>{
      const f=cache.data[d.id]||{}, p=f.global_position;
      return {...d,position:p?.value||null,positionAt:p?.at||null,status:freshness(p?.at,now,cache.connected),fields:f,video:f.video?.value||null};
    })};
  }
  return {mode:'simulator',connected:true,now,revision:Math.floor(now/1000),drones:devices.map((d,i)=>{
    const phase=now/8000+i*1.3;
    const position={position:{latitude:d.lat+Math.sin(phase)*.00006,longitude:d.lon+Math.cos(phase)*.00006,
      height:d.height,elevation:d.height,gps_satellites:16},speed:{horizontal:d.speed,vertical:0},timestamp:now};
    const video={enabled:true,url:`/media/sample-${i+1}.mp4`};
    return {id:d.id,name:d.name,type:d.type,position,positionAt:now,status:'Live',video,
      fields:{global_position:{value:position,at:now},battery:{value:{percent:d.battery},at:now},
        flight_status:{value:{flight_status:'in_flight'},at:now},video:{value:video,at:now}}};
  })};
}
module.exports={snapshot,start};
