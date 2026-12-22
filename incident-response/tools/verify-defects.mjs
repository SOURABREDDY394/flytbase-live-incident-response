// Demonstrate the remaining replay defect, then restore a healthy baseline.
// Only this experiment controller sets switches. The browser runner is unchanged.
import fs from 'node:fs';
const base='http://localhost:4173';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function post(path,data={}) {
  const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok) throw new Error(path+' returned '+r.status); return r.json();
}
async function run(name) {
  await post('/api/validation/run');
  for(let i=0;i<300;i++) {
    await sleep(1000);
    const state=await (await fetch(base+'/api/validation/report')).json();
    if(!state.running&&state.report) {
      fs.writeFileSync('artifacts/'+name,JSON.stringify(state.report,null,2));
      console.log(name,state.report.summary,state.report.checks?.filter(c=>!c.pass).map(c=>c.name));
      return state.report;
    }
  }
  throw new Error('Validation timed out');
}
try {
  await post('/api/lab/flags',{doubleJoin:false,staleLive:false,duplicateReplay:true});
  const broken=await run('duplicate-replay-report.json');
  if(!broken.checks.some(c=>!c.pass&&c.name==='Reconnect preserves one copy of each event'))
    throw new Error('Replay defect was not detected');
  await post('/api/lab/flags',{doubleJoin:false,staleLive:false,duplicateReplay:false});
  const clean=await run('baseline-report.json');
  if(clean.checks.some(c=>!c.pass)) throw new Error('Baseline has failed checks');
} finally {
  await post('/api/lab/flags',{doubleJoin:false,staleLive:false,duplicateReplay:false});
}
