import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { freshness } from './public/geo.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const dataDir = path.join(root, 'data');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });
const dbFile = path.join(dataDir, 'rooms.json');
let rooms = fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : {};
const save = () => {
  const temp = dbFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(rooms));
  fs.renameSync(temp, dbFile);
};
const flags = { doubleJoin: false, staleLive: false, duplicateReplay: false };
const source = { connected: false, devices: [], data: {}, revision: 0 };
const upstream = connect(process.env.COCKPIT_URL || 'http://localhost:4000', {
  auth: { 'org-id': 'flytbase' }, reconnection: true, reconnectionDelay: 1000,
});
const attrs = ['global_position', 'battery', 'flight_status', 'heartbeat', 'attitude', 'video', 'alerts'];
const topics = new Set();
const subscribe = topic => {
  if (topics.has(topic)) return;
  topics.add(topic);
  upstream.emit('Subscribe', { topic });
};
upstream.on('connect', () => {
  source.connected = true;
  upstream.emit('Subscribe', { topic: 'devices' });
  for (const topic of topics) upstream.emit('Subscribe', { topic });
});
upstream.on('disconnect', reason => {
  source.connected = false;
  if (reason === 'io server disconnect') setTimeout(() => upstream.connect(), 1000);
});
upstream.on('devices', devices => {
  if (!Array.isArray(devices)) return;
  source.devices = devices.filter(d => d.type === 'drone');
  if (rooms.demo && !rooms.demo.droneIds.length && source.devices.length) {
    rooms.demo.droneIds = source.devices.map(d => d.id); save();
  }
  for (const d of source.devices) {
    source.data[d.id] ??= {};
    for (const a of attrs) subscribe('flytbase/' + d.id + '/telemetry/' + a);
  }
});
upstream.onAny((topic, value) => {
  const m = /^flytbase\/(drone-\d+)\/telemetry\/(.+)$/.exec(topic);
  if (!m) return;
  const [, id, attr] = m;
  const d = source.data[id] ??= {};
  if (attr === 'alerts') {
    const list = d.alerts?.value ?? [];
    d.alerts = { value: [...list, value].slice(-20), at: Date.now() };
    return;
  }
  const at = attr === 'global_position' && Number.isFinite(value?.timestamp) ? value.timestamp : Date.now();
  if (d[attr] && at < d[attr].at) return;
  d[attr] = { value, at };
});
function sourceView() {
  const now = Date.now();
  return {
    connected: source.connected, revision: source.revision, now,
    drones: source.devices.map(d => {
      const v = source.data[d.id] ?? {};
      const position = v.global_position;
      const status = freshness(position?.at, now, source.connected);
      return { ...d, position: position?.value ?? null, positionAt: position?.at ?? null, status,
        fields: v, video: v.video?.value ?? null };
    }),
  };
}
function event(room, type, actor, text, extra = {}) {
  const e = { id: room.id + ':' + (++room.seq), type, actor, text, at: Date.now(), ...extra };
  room.events.push(e);
  return e;
}
function newRoom(title, ownerId, demo = false) {
  const now = Date.now(), id = demo ? 'demo' : randomUUID();
  const room = { id, title, ownerId, startedAt: now, endedAt: null, seq: 0,
    droneIds: source.devices.map(d => d.id), participants: {}, markers: [], events: [] };
  rooms[id] = room;
  event(room, 'system', 'System', 'Incident opened');
  if (demo) {
    room.startedAt = now - 18 * 60000 - 42000;
    room.events[0].at = room.startedAt;
    const seeds = [
      ['p-maya', 'Maya Chen', 'Field lead', 18.5631, 73.6952, 'connected'],
      ['p-jordan', 'Jordan Lee', 'Site operator', 18.5595, 73.6976, 'connected'],
      ['p-sam', 'Sam Rivera', 'Utility crew', 18.5629, 73.6990, 'stale'],
    ];
    for (const [pid, name, role, latitude, longitude, state] of seeds) {
      room.participants[pid] = { id: pid, name, role, latitude, longitude, state, demo: true,
        joinedAt: now - 12 * 60000, locationAt: now - (state === 'stale' ? 140000 : 1200) };
      event(room, 'presence', name, 'Joined the incident');
    }
    const m = { id: 'm-east', type: 'point', label: 'East access point', actor: 'Maya Chen',
      points: [[18.5599, 73.6990]], at: now - 90000 };
    room.markers.push(m);
    event(room, 'marker', m.actor, 'Marked East access point', { markerId: m.id });
    const area = { id: 'm-perimeter', type: 'area', label: 'Incident perimeter', actor: 'Maya Chen',
      points: [[18.5626, 73.6949], [18.5598, 73.6980]], at: now - 80000 };
    room.markers.push(area);
    event(room, 'marker', area.actor, 'Marked Incident perimeter', { markerId: area.id });
    event(room, 'message', 'Maya Chen', 'East access point is clear. Staging at the gate.', { to: 'all' });
    event(room, 'message', 'Jordan Lee', 'Copy. Drone 1 is showing the east side.', { to: 'all' });
  }
  save();
  return room;
}
if (!rooms.demo) newRoom('West Industrial Park', null, true);
// Upgrade only the bundled demonstration fixtures.
if (!rooms.demo.fixtureVersion) {
  const positions = { 'p-maya':[18.5623,73.6952], 'p-jordan':[18.5603,73.6976], 'p-sam':[18.5621,73.6981] };
  for (const [id, pos] of Object.entries(positions)) {
    if (rooms.demo.participants[id]?.demo) [rooms.demo.participants[id].latitude, rooms.demo.participants[id].longitude] = pos;
  }
  if (!rooms.demo.markers.some(m => m.id === 'm-perimeter')) {
    rooms.demo.markers.push({ id:'m-perimeter', type:'area', label:'Incident perimeter', actor:'Maya Chen',
      points:[[18.5618,73.6953],[18.5607,73.6971]], at:Date.now() });
    event(rooms.demo,'marker','Maya Chen','Marked Incident perimeter',{markerId:'m-perimeter'});
  }
  rooms.demo.fixtureVersion = 1; save();
}
if (rooms.demo.fixtureVersion < 2) {
  const positions = { 'p-maya':[18.5631,73.6952], 'p-jordan':[18.5595,73.6976], 'p-sam':[18.5629,73.6990] };
  for (const [id,pos] of Object.entries(positions)) {
    if (rooms.demo.participants[id]?.demo) [rooms.demo.participants[id].latitude,rooms.demo.participants[id].longitude] = pos;
  }
  const point = rooms.demo.markers.find(m => m.id === 'm-east');
  if (point) point.points = [[18.5599,73.6990]];
  rooms.demo.fixtureVersion = 2; save();
}
if (rooms.demo.fixtureVersion < 3) {
  const area = rooms.demo.markers.find(m => m.id === 'm-perimeter');
  if (area) area.points = [[18.5626,73.6949],[18.5598,73.6980]];
  rooms.demo.fixtureVersion = 3; save();
}
const liveSockets = new Map();
function publicRoom(room, viewer = '') {
  return { id: room.id, title: room.title, ownerId: room.ownerId, startedAt: room.startedAt,
    endedAt: room.endedAt, closedSource: room.closedSource || null, seq: room.seq, droneIds: room.droneIds,
    participants: Object.values(room.participants), markers: room.markers,
    events: room.events.filter(e => !e.to || e.to === 'all' || e.actorId === viewer || e.to === viewer) };
}
function emitRoom(room) {
  for (const [sid, info] of liveSockets) {
    if (info.roomId === room.id) io.to(sid).emit('room', publicRoom(room, info.personId));
  }
}
function send(res, code, value) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function body(req) {
  let value = '';
  for await (const chunk of req) {
    value += chunk;
    if (value.length > 4_000_000) throw new Error('File is too large');
  }
  return value ? JSON.parse(value) : {};
}
function streamFile(req, res, file, type) {
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  const size = fs.statSync(file).size;
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range) {
    const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end || start >= size) { res.writeHead(416); return res.end(); }
    res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes',
      'content-range': 'bytes ' + start + '-' + end + '/' + size, 'content-length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
}
let running = null, report = null;
try {
  report = JSON.parse(fs.readFileSync(path.join(artifacts, 'report.json'), 'utf8'));
} catch {
  // A new workspace has no validation report yet.
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/api/source' && req.method === 'GET') return send(res, 200, sourceView());
    if (p === '/api/rooms' && req.method === 'POST') {
      const b = await body(req);
      const room = newRoom(String(b.title || 'Untitled incident').slice(0, 80), String(b.ownerId || ''));
      return send(res, 201, publicRoom(room, b.ownerId));
    }
    const roomMatch = p.match(/^\/api\/rooms\/([\w-]+)$/);
    if (roomMatch && req.method === 'GET') {
      const room = rooms[roomMatch[1]];
      return room ? send(res, 200, publicRoom(room, url.searchParams.get('viewer') || '')) : send(res, 404, { error: 'Room not found' });
    }
    if (p === '/api/lab/flags' && req.method === 'GET') return send(res, 200, flags);
    if (p === '/api/lab/flags' && req.method === 'POST') {
      const b = await body(req);
      for (const key of Object.keys(flags)) if (typeof b[key] === 'boolean') flags[key] = b[key];
      io.emit('lab:flags', flags);
      return send(res, 200, flags);
    }
    if (p === '/api/validation/report' && req.method === 'GET') return send(res, 200, { running: !!running, report });
    if (p === '/api/validation/run' && req.method === 'POST') {
      if (running) return send(res, 409, { error: 'A validation run is already active' });
      running = spawn(process.execPath, [path.join(root, 'tests', 'runner.mjs')], { cwd: root, windowsHide: true });
      let output = '', errors = '';
      running.stdout.on('data', d => { output += d; });
      running.stderr.on('data', d => { errors += d; });
      running.on('exit', code => {
        try { report = JSON.parse(fs.readFileSync(path.join(artifacts, 'report.json'), 'utf8')); }
        catch { report = { error: errors || output || 'Runner did not produce a report', code }; }
        running = null;
        io.emit('validation:done', report);
      });
      running.on('error', e => { report = { error: e.message }; running = null; io.emit('validation:done', report); });
      return send(res, 202, { running: true });
    }
    const media = p.match(/^\/media\/sample-([1-4])\.mp4$/);
    if (media) return streamFile(req, res, path.join(root, '..', 'video', 'samples', 'sample-' + media[1] + '.mp4'), 'video/mp4');
    const artifact = p.match(/^\/artifacts\/([\w.-]+)$/);
    const evidence = p.match(/^\/artifacts\/evidence\/([\w.-]+)$/);
    if (artifact || evidence) {
      const file = path.join(artifacts, ...(evidence ? ['evidence', evidence[1]] : [artifact[1]]));
      return streamFile(req, res, file, types[path.extname(file)] || 'application/octet-stream');
    }
    const name = p === '/' ? 'index.html' : p.slice(1);
    if (!/^[\w.-]+$/.test(name)) { res.writeHead(404); return res.end('Not found'); }
    return streamFile(req, res, path.join(publicDir, name), types[path.extname(name)] || 'application/octet-stream');
  } catch (e) { return send(res, 400, { error: e.message }); }
});
const io = new Server(server, { maxHttpBufferSize: 4_000_000 });
io.on('connection', socket => {
  const leave = () => {
    const info = liveSockets.get(socket.id);
    if (!info) return;
    liveSockets.delete(socket.id);
    const room = rooms[info.roomId], person = room?.participants[info.personId];
    if (room && person && !room.endedAt && ![...liveSockets.values()].some(s => s.roomId === room.id && s.personId === person.id)) {
      person.state = 'disconnected';
      person.disconnectedAt = Date.now();
      event(room, 'presence', person.name, 'Disconnected');
      save(); emitRoom(room);
    }
    socket.leave(info.roomId);
  };
  socket.on('room:join', (b, ack = () => {}) => {
    const room = rooms[b?.roomId];
    if (!room || room.endedAt) return ack({ error: 'This incident is closed or unavailable' });
    if (!b.personId || !String(b.name || '').trim()) return ack({ error: 'A name is required' });
    const previous = liveSockets.get(socket.id);
    if (previous && previous.roomId !== room.id) leave();
    const old = room.participants[b.personId], now = Date.now();
    const person = old ?? { id: String(b.personId), name: String(b.name).trim().slice(0, 40),
      role: String(b.role || 'Participant').slice(0, 40), joinedAt: now, latitude: 18.5598,
      longitude: 73.6928, locationAt: now };
    person.state = 'connected'; person.disconnectedAt = null; person.name = String(b.name).trim().slice(0, 40);
    room.participants[person.id] = person;
    liveSockets.set(socket.id, { roomId: room.id, personId: person.id });
    socket.join(room.id);
    if (!previous || previous.roomId !== room.id) event(room, 'presence', person.name, old ? 'Reconnected' : 'Joined the incident');
    if (room.id === 'demo' && (!room.ownerId || room.participants[room.ownerId]?.state === 'disconnected')) room.ownerId = person.id;
    save(); ack({ room: publicRoom(room, person.id) }); emitRoom(room);
  });
  socket.on('room:leave', leave);
  socket.on('disconnect', leave);
  socket.on('room:action', (b, ack = () => {}) => {
    const info = liveSockets.get(socket.id), room = rooms[info?.roomId], person = room?.participants[info?.personId];
    if (!room || !person || room.endedAt) return ack({ error: 'Incident is not live' });
    const actor = person.name;
    if (b.type === 'message') {
      const text = String(b.text || '').trim().slice(0, 1500);
      if (!text) return ack({ error: 'Message is empty' });
      if (b.clientId && room.events.some(e => e.type === 'message' && e.actorId === person.id && e.clientId === b.clientId))
        return ack({ ok: true });
      const to = b.to && room.participants[b.to] ? b.to : 'all';
      event(room, 'message', actor, text, { to, actorId: person.id, context: b.context || null, clientId: b.clientId || null });
    } else if (b.type === 'marker') {
      if (!Array.isArray(b.points) || !b.points.length) return ack({ error: 'Choose a map location' });
      const old = room.markers.find(m => m.id === b.replaceId);
      if (old) old.replacedAt = Date.now();
      const m = { id: randomUUID(), type: b.shape === 'area' ? 'area' : 'point',
        label: String(b.label || 'Map note').slice(0, 80), points: b.points.slice(0, 2), actor, at: Date.now() };
      room.markers.push(m); event(room, 'marker', actor, (old ? 'Updated ' : 'Marked ') + m.label, { markerId: m.id });
    } else if (b.type === 'location') {
      if (!Number.isFinite(b.latitude) || !Number.isFinite(b.longitude)) return ack({ error: 'Invalid location' });
      person.latitude = b.latitude; person.longitude = b.longitude; person.locationAt = Date.now();
      event(room, 'location', actor, 'Updated shared location', { latitude: person.latitude, longitude: person.longitude });
    } else if (b.type === 'share') {
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(b.image || '')) return ack({ error: 'Choose a supported image' });
      event(room, 'share', actor, String(b.caption || 'Site photo').slice(0, 200), { image: b.image, context: b.context || null });
    } else if (b.type === 'drones') {
      if (room.ownerId !== person.id) return ack({ error: 'Only the incident owner can change room drones' });
      const selected = Array.isArray(b.ids) ? b.ids.filter(id => source.devices.some(d => d.id === id)) : [];
      if (!selected.length) return ack({ error: 'Select at least one drone' });
      room.droneIds = [...new Set(selected)];
      event(room, 'system', actor, 'Updated the incident drone list', { droneIds:room.droneIds });
    } else if (b.type === 'receipt') {
      const msg = room.events.find(e => e.id === b.eventId && e.type === 'message');
      if (msg && msg.actorId !== person.id && (msg.to === 'all' || msg.to === person.id)) {
        msg.receipts ??= [];
        if (!msg.receipts.includes(person.id)) { msg.receipts.push(person.id); save(); emitRoom(room); }
      }
      return ack({ ok: true });
    } else if (b.type === 'close') {
      if (room.ownerId !== person.id) return ack({ error: 'Only the incident owner can close this room' });
      room.endedAt = Date.now();
      room.closedSource = { ...sourceView(), drones:sourceView().drones.filter(d => room.droneIds.includes(d.id)) };
      event(room, 'system', actor, 'Incident closed');
    } else return ack({ error: 'Unknown action' });
    save(); ack({ ok: true }); emitRoom(room);
  });
});
setInterval(() => {
  source.revision++;
  const view = sourceView();
  for (const [sid, info] of liveSockets) {
    const room = rooms[info.roomId];
    if (room && !room.endedAt) io.to(sid).emit('source', { ...view, drones:view.drones.filter(d => room.droneIds.includes(d.id)) });
  }
  let changed = false;
  for (const room of Object.values(rooms)) {
    if (room.endedAt) continue;
    for (const p of Object.values(room.participants)) if (p.demo && p.state === 'connected') p.locationAt = Date.now();
    if (source.connected && (!room.lastSampleAt || Date.now() - room.lastSampleAt > 30000)) {
      room.lastSampleAt = Date.now();
      for (const d of view.drones.filter(d => room.droneIds.includes(d.id) && d.position)) {
        event(room, 'telemetry', d.name, 'Telemetry checkpoint', { droneId: d.id, position: d.position.position,
          sourceAt: d.positionAt, freshness: d.status });
      }
      changed = true;
    }
  }
  if (changed) save();
}, 1000);
server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => console.log('Incident room: http://localhost:' + (process.env.PORT || 4173)));
