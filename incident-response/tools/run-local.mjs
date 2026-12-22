import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const exec = promisify(execFile);
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const kit = path.dirname(app);
const children = [];
const healthy = async url => { try { return (await fetch(url,{signal:AbortSignal.timeout(1500)})).ok; } catch { return false; } };
const wait = ms => new Promise(r=>setTimeout(r,ms));
function start(args,cwd) {
  const child=spawn(process.execPath,args,{cwd,stdio:'inherit',windowsHide:true});
  children.push(child);
  child.on('exit',code=>{ if(code && !stopping) console.error('A local service exited with code',code); });
  return child;
}
let stopping=false;
function stop() {
  stopping=true;
  for(const child of children) child.kill();
  process.exit(0);
}
process.on('SIGINT',stop); process.on('SIGTERM',stop);
if (await healthy('http://localhost:4173/api/source')) {
  console.log('Incident workspace already running at http://localhost:4173'); process.exit(0);
}
try {
  await exec('docker',['compose','up','-d','video'],{cwd:kit,windowsHide:true,maxBuffer:4_000_000});
} catch(e) {
  console.error('Start Docker Desktop and run this command again. Video service could not start.');
  console.error(e.stderr || e.message); process.exit(1);
}
const tsx=path.join(kit,'node_modules','tsx','dist','cli.mjs');
if (!await healthy('http://localhost:4000/api/health')) start([tsx,'backend/src/index.ts'],kit);
if (!await healthy('http://localhost:4100/health')) start([tsx,'simulator/src/index.ts'],kit);
for(let i=0;i<40;i++) { if(await healthy('http://localhost:4000/api/health')) break; await wait(1000); }
start(['server.mjs'],app);
console.log('Open http://localhost:4173  |  Ctrl+C stops the services started here.');
