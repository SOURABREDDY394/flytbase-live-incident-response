// A small Redis adapter. Production uses the Upstash REST endpoint. Local tests
// can use a dedicated Redis instance through REDIS_URL.
let tcp;
const restUrl=process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const restToken=process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const tcpUrl=process.env.KV_URL||process.env.REDIS_URL;
function configured() { return Boolean((restUrl&&restToken)||tcpUrl); }
async function command(...args) {
  if(restUrl&&restToken) {
    const response=await fetch(restUrl,{method:'POST',headers:{authorization:`Bearer ${restToken}`,
      'content-type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(6000)});
    if(!response.ok) throw new Error('Shared store is unavailable');
    const data=await response.json(); if(data.error) throw new Error('Shared store command failed');
    return data.result;
  }
  if(!tcpUrl) throw new Error('Shared storage is not configured');
  if(!tcp) {
    const {createClient}=require('redis');
    const client=createClient({url:tcpUrl}); client.on('error',()=>{});
    tcp=client.connect().then(()=>client).catch(e=>{tcp=null;throw e;});
  }
  return (await tcp).sendCommand(args.map(String));
}
const compareAndSet=`local old=redis.call('GET',KEYS[1])
if (old or '')~=ARGV[1] then return 0 end
if ARGV[3]=='0' then redis.call('SET',KEYS[1],ARGV[2])
else redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) end
local events=cjson.decode(ARGV[4])
for _,e in ipairs(events) do redis.call('XADD',KEYS[2],'MAXLEN','~','10000','*','data',cjson.encode(e)) end
if ARGV[3]~='0' then redis.call('EXPIRE',KEYS[2],ARGV[3]) end
redis.call('PUBLISH','field-atlas:updates',KEYS[1])
return 1`;
async function swap(key,previous,next,ttl,eventKey,events=[]) {
  return Number(await command('EVAL',compareAndSet,'2',key,eventKey,previous||'',next,String(ttl),JSON.stringify(events)))===1;
}
let subscriber,subscribed=false;
async function subscribe(listener) {
  const url=tcpUrl;
  if(!url||subscriber) return;
  const {createClient}=require('redis');
  const client=createClient({url,socket:{connectTimeout:5000,reconnectStrategy:retries=>Math.min(1000*(retries+1),10000)}});
  subscriber=client;client.on('error',()=>{});client.on('reconnecting',()=>{subscribed=false;});
  client.on('ready',()=>{if(subscribed) return;void client.subscribe('field-atlas:updates',listener).then(()=>{subscribed=true;}).catch(()=>{});});
  try {await client.connect();} catch {if(subscriber===client) subscriber=null;}
}
function subscriptionReady() {return Boolean(subscriber?.isReady&&subscribed);}
function unsubscribe() {const client=subscriber;subscriber=null;subscribed=false;if(client?.isOpen) client.destroy();}
async function notify(key) {await command('PUBLISH','field-atlas:updates',key);}
module.exports={command,swap,configured,subscribe,subscriptionReady,unsubscribe,notify};
