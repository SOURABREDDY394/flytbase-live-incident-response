import { MAP, project, unproject, freshness } from './geo.js';
import { playFeed } from './whep.js';
import { configureLiveMap } from './live-map.js';

const $ = id => document.getElementById(id);
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials = name => String(name || '?').split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase();
const clock = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const age = at => !Number.isFinite(at) ? 'No data' : Math.max(0, Math.round((Date.now() - at) / 1000)) + 's old';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const queryRoom = new URLSearchParams(location.search).get('room');
const cloud = Boolean(window.__FIELD_CLOUD__);
// Keep identity through reloads while giving separate tabs their own identity.
const embedded = window.self !== window.top;
const memory = new Map();
const identityStore = embedded ? {
  getItem:key => memory.get(key) ?? null, setItem:(key,value) => memory.set(key,String(value)),
  removeItem:key => memory.delete(key), key:i => [...memory.keys()][i] ?? null,
  get length() { return memory.size; }
} : sessionStorage;
const migrating = cloud && Array.from({length:identityStore.length},(_,i) => identityStore.key(i))
  .some(key => key?.startsWith('incident.joined.'));
const legacyId = migrating ? localStorage.getItem('incident.person.v2') : null;
let tabId = identityStore.getItem('incident.person.v2') || legacyId || crypto.randomUUID();
const tabInstance = crypto.randomUUID();
let identityChannel, probing = true;
function openIdentityChannel() {
  if (embedded || !('BroadcastChannel' in window)) return;
  identityChannel = new BroadcastChannel('incident.tab-identity.v1');
  identityChannel.onmessage = ({data}) => {
    if (data.type === 'probe' && data.personId === tabId && data.instance !== tabInstance) {
      identityChannel.postMessage({type:'occupied', instance:data.instance});
    } else if (probing && data.type === 'occupied' && data.instance === tabInstance) {
      tabId = crypto.randomUUID();
      identityStore.setItem('incident.person.v2',tabId);
      identityStore.removeItem('incident.name.v2');
      identityStore.removeItem('incident.outbox');
      for (const key of Array.from({length:identityStore.length},(_,i) => identityStore.key(i))) {
        if (key.startsWith('incident.joined.')) identityStore.removeItem(key);
      }
    }
  };
}
openIdentityChannel();
// A duplicated tab can inherit sessionStorage from its opener.
if (identityChannel && identityStore.getItem('incident.person.v2')) {
  identityChannel.postMessage({type:'probe',personId:tabId,instance:tabInstance});
  await new Promise(resolve => setTimeout(resolve,250));
}
probing = false;
const personId = tabId;
identityStore.setItem('incident.person.v2',personId);
window.addEventListener('pagehide',() => identityChannel?.close());
window.addEventListener('pageshow',e => { if (e.persisted) openIdentityChannel(); });
let name = identityStore.getItem('incident.name.v2') || (legacyId && legacyId === personId ? localStorage.getItem('incident.name.v2') : '') || (cloud || queryRoom ? '' : 'Site operator');
let roomId = queryRoom || (cloud ? 'demo-v2' : 'demo'), room = null, source = { drones: [], connected: false };
let flags = { doubleJoin: false, staleLive: false, duplicateReplay: false };
let joined = false, joinRequested = !!identityStore.getItem('incident.joined.' + roomId) || (!cloud && !queryRoom), connectedOnce = false, pending = 0, attempts = 0;
let extraJoin = false, replayId = null, selected = null, view = 'live', commTab = 'chat';
let mediaKey = '', stopFeed = null, mediaState = 'unavailable', lastFrame = 0, lastProgress = 0;
let frameGeneration = 0;
const defaultZoom = () => innerWidth <= 680 ? 1.2 : 2.1;
let zoom = defaultZoom(), pan = {x:0,y:0}, placement = null, points = [], context = null, dragging = null;
let worldSize = {width:0,height:0};
const altitudeSamples = new Map();
let toastTimer, report = null, validating = false, sendDraftAfterJoin = false;
let historyLimit = 100;
const mapLayers = {drone:true,person:true,marker:true};
let following = false, currentSection = 'map', navigationUntil = 0;
let locationWatch = null, lastLocationSend = 0;
let outbox = JSON.parse(identityStore.getItem('incident.outbox') || '[]'), flushing = false;
const socket = io({ autoConnect: false, reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 5000 });

async function api(url, data) {
  const res = await fetch(url, data === undefined ? {} : { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(data) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Request failed');
  return json;
}
function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 3200);
}
function dialog(title, html, kicker = 'WORKSPACE') {
  $('dialog-title').textContent = title; $('dialog-kicker').textContent = kicker; $('dialog-body').innerHTML = html;
  if (!$('dialog').open) $('dialog').showModal();
}
function closeDialog() { sendDraftAfterJoin = false; if ($('dialog').open) $('dialog').close(); }
$('dialog-close').onclick = closeDialog;
function action(payload) {
  return new Promise((resolve, reject) => {
    if (!socket.connected || !joined) return reject(new Error('Join the live room first'));
    socket.timeout(5000).emit('room:action', payload, (err, result) => {
      if (err || result?.error) reject(new Error(result?.error || 'Connection interrupted'));
      else resolve(result);
    });
  });
}
async function safely(fn) { try { await fn(); } catch (e) { toast(e.message); } }
function uniqueEvents(events) {
  const byId = new Map();
  for (const e of events || []) byId.set(e.id,e);
  return [...byId.values()].sort((a,b) => Number(a.id.split(':').at(-1))-Number(b.id.split(':').at(-1)));
}
function applyRoom(data, archive = false) {
  if (!data || data.id !== roomId) return;
  const same = room?.id === data.id;
  const older = same && Number.isFinite(room.version) && Number.isFinite(data.version) && data.version < room.version;
  const prior = same ? room.events : [];
  const events = archive ? uniqueEvents([...data.events,...prior]) : view === 'history' ? uniqueEvents([...prior,...data.events]) : uniqueEvents(data.events);
  if (older) { if (archive) room.events = events; return; }
  room = {...data,events};
}
function watchRoom() {
  if (!cloud || !socket.connected) return;
  const target = roomId;
  socket.timeout(8000).emit('room:watch',{roomId:target},(err,result) => {
    if (err || result?.error || target !== roomId || joinRequested || joined) return;
    applyRoom(result.room); renderRoom(); renderSource();
  });
}
function updateJoinState() {
  $('connection').dataset.roomJoined = String(joined);
  $('connection').dataset.joinPending = String(pending);
  $('join-incident').hidden = !cloud || joined || !!room?.endedAt;
}
async function joinRoom() {
  if (!name.trim()) return toast('Enter your name to join');
  if (pending && !flags.doubleJoin) return;
  const attempt = ++attempts, target = roomId;
  pending++; updateJoinState();
  if ($('join-submit') && !flags.doubleJoin) $('join-submit').disabled = true;
  await delay(180);
  if (!socket.connected) { pending--; updateJoinState(); toast('Waiting for the room connection'); return; }
  socket.timeout(cloud ? 20000 : 5000).emit('room:join', { roomId, personId, name, role:'Participant' }, (err, result) => {
    pending--; updateJoinState();
    if (target !== roomId) return;
    if (err || result?.error) {
      if ($('join-submit')) $('join-submit').disabled = false;
      if (result?.error) void api('/api/rooms/' + roomId + '?viewer=' + encodeURIComponent(personId)).then(r => {
        if (r.endedAt && r.id === roomId) { room = r; joined = false; joinRequested = false; closeDialog(); renderRoom(); void setView('history'); }
      }).catch(() => {});
      toast(result?.error || 'Unable to join'); return;
    }
    if (flags.doubleJoin && attempt > 1 && pending > 0) extraJoin = true;
    // A second in-flight join may arrive after the first acknowledgement.
    if (flags.doubleJoin && attempt > 1 && joinRequested) extraJoin = true;
    joined = true; joinRequested = true;
    identityStore.setItem('incident.name.v2', name);
    identityStore.setItem('incident.joined.' + roomId, '1');
    const sendDraft = sendDraftAfterJoin;
    sendDraftAfterJoin = false;
    applyRoom(result.room); updateJoinState(); closeDialog(); renderRoom(); renderSource(); void flushOutbox();
    if (sendDraft && $('chat-input').value.trim()) $('chat-form').requestSubmit();
  });
}
function joinDialog(sendDraft = false) {
  sendDraftAfterJoin = sendDraft === true;
  attempts = 0;
  dialog('Join incident', '<p>Enter a display name to join this incident room.</p><label class="dialog-field">Display name<input id="join-name" maxlength="40" placeholder="Your name" value="' + esc(name) + '"></label><button class="button primary" id="join-submit">Join room</button>', 'INCIDENT ACCESS');
  const submit = () => {
    name = $('join-name').value.trim();
    void joinRoom();
  };
  $('join-submit').onclick = submit;
  $('join-name').onkeydown = e => { if (e.key === 'Enter') submit(); };
}
$('join-incident').onclick = () => joinDialog();
$('chat-join').onclick = () => joinDialog();
socket.on('connect', () => {
  const reconnect = connectedOnce; connectedOnce = true;
  $('connection').classList.remove('off'); $('connection').querySelector('span').textContent = 'Connected';
  if (reconnect && flags.duplicateReplay && room?.events?.length) replayId = (room.events.findLast(e => e.type === 'message') || room.events.at(-1)).id;
  updateJoinState();
  if (joinRequested) { attempts = 0; void joinRoom(); } else watchRoom();
});
socket.on('disconnect', () => {
  joined = false;
  updateJoinState();
  $('connection').classList.add('off'); $('connection').querySelector('span').textContent = 'Reconnecting';
  renderSource();
});
window.addEventListener('offline', () => socket.disconnect());
window.addEventListener('online', () => socket.connect());
socket.on('room', data => {
  if (data.id !== roomId) return;
  applyRoom(data); renderRoom();
});
socket.on('source', data => {
  source = data;
  if (data.mode === 'flytbase') configureLiveMap(data);
  renderSource();
});
socket.on('lab:flags', data => {
  flags = data;
  if (!flags.doubleJoin) extraJoin = false;
  if (!flags.duplicateReplay) replayId = null;
  renderFaults(); renderRoom(); renderSource();
});
socket.on('validation:done', data => { report = data; validating = false; renderResults(); });

function renderRoom() {
  if (!room) return;
  renderOverview();
  $('room-title').textContent = room.title;
  $('room-id').textContent = room.id.startsWith('demo') ? 'DEMO' : room.id.slice(0,8).toUpperCase();
  $('room-state').className = 'state-pill' + (room.endedAt ? ' closed' : '');
  $('room-state').innerHTML = '<i></i>' + (room.endedAt ? 'Closed' : 'Active');
  $('invite').disabled = !!room.endedAt;
  updateJoinState();
  $('chat-form').hidden = !!room.endedAt;
  const readOnly = !!room.endedAt || (cloud && !joinRequested);
  $('mark-start').disabled = readOnly;
  $('share-location').disabled = readOnly;
  $('device-location').disabled = readOnly;
  $('chat-input').disabled = !!room.endedAt;
  $('chat-join-notice').hidden = !cloud || joined || !!room.endedAt;
  $('chat-send').disabled = !!room.endedAt || !$('chat-input').value.trim();
  $('photo-input').disabled = readOnly;
  $('photo-input').closest('form')?.querySelector('.attach-label')?.classList.toggle('disabled',readOnly);
  if (room.endedAt) stopLocationWatch();
  renderMap(); renderComms(); renderHistory(); updateElapsed();
}
function roomDrones() {
  if (!room) return [];
  const snapshot = room.endedAt && room.closedSource ? room.closedSource : source;
  return snapshot.drones.filter(d => room.droneIds.includes(d.id)).map(d => room.endedAt ? {...d,status:'Disconnected',video:{enabled:false}} : d);
}
function renderOverview() {
  const drones = roomDrones();
  const put = (id,value) => { if ($(id).textContent !== value) $(id).textContent = value; };
  put('overview-drone-count',room ? String(drones.length).padStart(2,'0') + ' tracked' : '—');
  put('overview-people-count',room ? String(room.participants.length).padStart(2,'0') + ' in room' : '—');
  const live = drones.filter(d => freshness(d.positionAt,Date.now(),source.connected && socket.connected && !room?.endedAt) === 'Live').length;
  const state = room?.endedAt ? 'Archived' : !room ? 'Connecting' : !source.connected || !socket.connected ? 'Disconnected' : live ? `${live} of ${drones.length} live` : 'Awaiting fresh data';
  put('overview-feed-state',state);
  $('overview-feed-dot').className = live && !room?.endedAt ? 'is-live' : '';
  const sourceOnline = source.connected && socket.connected;
  put('sidebar-source',!sourceOnline ? 'Disconnected' : source.mode === 'flytbase' ? 'FlytBase feed' : cloud ? 'Server simulation' : 'Cockpit feed');
  $('source-details').classList.toggle('source-offline',!sourceOnline);
}
function revealOverviewPanel(selector,focus) {
  const target = document.querySelector(selector);
  target?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
  document.querySelector(focus)?.focus({preventScroll:true});
}
$('overview-aircraft').onclick = () => revealOverviewPanel('.drone-panel','#drone-select');
$('overview-people').onclick = () => { setComms('people'); revealOverviewPanel('.comms-panel','#people-tab'); };
function visibleState(status) {
  return flags.staleLive && status === 'Stale' ? 'Live' : status;
}
function mapButton(kind, id, lat, lon, symbol, label, extra = '') {
  const [x,y] = project(lat,lon);
  if (x < -2 || x > 102 || y < -2 || y > 102) return '';
  const width = $('map-viewport').clientWidth || 600;
  const screenX = 50 + ((x-50)*zoom + pan.x) * (worldSize.width || width) / width;
  const labelWidth = Math.min(150,innerWidth*.32,(label?.length || 0)*6.4+14);
  const flip = label && screenX + (labelWidth+38)/width*100 > 98 ? ' label-left' : '';
  return '<button class="map-point ' + kind + ' ' + extra + flip + '" data-kind="' + kind + '" data-id="' + esc(id) +
    '" style="left:' + x.toFixed(4) + '%;top:' + y.toFixed(4) + '%" aria-label="' + esc(label || id) + '">' +
    '<span class="point-symbol">' + symbol + '</span>' + (label ? '<span class="point-label">' + esc(label) + '</span>' : '') + '</button>';
}
function shapePoints(marker) {
  if (marker.type !== 'area' || marker.points.length < 2) return [];
  const [[a,b],[c,d]] = marker.points;
  return [[a,b],[a,d],[c,d],[c,b]].map(([lat,lon]) => project(lat,lon).join(',')).join(' ');
}
function renderMap() {
  if (!room) return;
  const drones = roomDrones(), people = room.participants.filter(p =>
    p.demo || p.state !== 'disconnected' || Date.now() - (p.disconnectedAt || p.locationAt) < 15000);
  let html = '', shapes = '';
  for (const d of drones) {
    const p = d.position?.position;
    if (!p) continue;
    const n = d.id.replace('drone-','');
    html += mapButton('drone',d.id,p.latitude,p.longitude,icon('drone'),d.id === selected ? d.name : 'D' + n,d.id === selected ? 'selected' : '');
    if (d.id === selected) {
      const [x,y] = project(p.latitude,p.longitude);
      shapes += '<ellipse cx="' + x + '" cy="' + y + '" rx="2.1" ry="4.2" fill="#e5be7f" fill-opacity=".12" stroke="#e5be7f" stroke-width=".18"/>';
    }
  }
  const list = extraJoin ? [...people, ...people.filter(p => p.id === personId)] : people;
  for (const p of list) {
    const state = p.state === 'connected' && (p.demo || Date.now() - p.locationAt <= 6000) ? 'connected' : p.state === 'disconnected' ? 'disconnected' : 'stale';
    html += mapButton('person',p.id,p.latitude,p.longitude,esc(initials(p.name)),p.id === personId ? 'You' : p.name.split(' ')[0],state);
  }
  for (const m of room.markers.filter(m => !m.replacedAt)) {
    const shape = shapePoints(m);
    if (shape) shapes += '<polygon points="' + shape + '" fill="#d1a46e" fill-opacity=".15" stroke="#e6b77d" stroke-width=".35" stroke-dasharray="1 .6"/>';
    if (m.points[0]) html += mapButton('marker',m.id,m.points[0][0],m.points[0][1],icon(m.type === 'area' ? 'layers' : 'pin'),m.label);
  }
  if ($('map-shapes').dataset.signature !== shapes) {
    $('map-shapes').innerHTML = shapes; $('map-shapes').dataset.signature = shapes;
  }
  if ($('map-points').dataset.signature !== html) {
    const focused = document.activeElement?.closest('[data-kind]');
    const focusKey = focused && {kind:focused.dataset.kind,id:focused.dataset.id};
    $('map-points').innerHTML = html; $('map-points').dataset.signature = html;
    if (focusKey) [...$('map-points').querySelectorAll('[data-kind]')]
      .find(b => b.dataset.kind === focusKey.kind && b.dataset.id === focusKey.id)?.focus({preventScroll:true});
  }
  const count = (mapLayers.drone ? drones.length : 0) + (mapLayers.person ? list.length : 0) +
    (mapLayers.marker ? room.markers.filter(m => !m.replacedAt).length : 0);
  $('map-count').textContent = count + ' objects';
}
$('map-points').onclick = e => {
  const b = e.target.closest('[data-kind]'); if (!b || placement) return;
  e.stopPropagation();
  if (b.dataset.kind === 'drone') { selected = b.dataset.id; renderSource(); renderMap(); return; }
  if (b.dataset.kind === 'person') {
    const p = room.participants.find(p => p.id === b.dataset.id); if (!p) return;
    dialog(p.name, '<p>' + esc(p.role) + ' · ' + esc(p.state) + '</p><p>Location last reported ' + age(p.locationAt) + '.</p><button class="button primary" id="message-person">Message participant</button>', 'PARTICIPANT');
    $('message-person').onclick = () => { closeDialog(); setView('live'); setComms('chat'); $('recipient').value = p.id; $('chat-input').focus(); $('chat-form').scrollIntoView({behavior:'smooth',block:'center'}); };
  } else {
    const m = room.markers.find(m => m.id === b.dataset.id); if (!m) return;
    dialog(m.label, '<p>' + esc(m.type === 'area' ? 'Area' : 'Point') + ' marked by ' + esc(m.actor) + ' at ' + clock(m.at) + '.</p><div class="dialog-actions"><button class="button secondary" id="update-marker">Update marker</button><button class="button primary" id="context-marker">Discuss marker</button></div>', 'MAP CONTEXT');
    $('update-marker').disabled = !!room.endedAt;
    $('update-marker').onclick = () => { closeDialog(); startPlacement('marker', m); };
    $('context-marker').onclick = () => { context = { markerId:m.id, label:m.label }; closeDialog(); setComms('chat'); setView('live'); updateContext(); $('chat-input').focus(); $('chat-form').scrollIntoView({behavior:'smooth',block:'center'}); };
  }
};
function panLimits() {
  const viewport = $('map-viewport');
  return {x:Math.max(0,(worldSize.width*zoom - viewport.clientWidth)/2/(worldSize.width||1)*100),
    y:Math.max(0,(worldSize.height*zoom - viewport.clientHeight)/2/(worldSize.height||1)*100)};
}
function clampPan() {
  const max = panLimits();
  pan.x = Math.max(-max.x,Math.min(max.x,pan.x)); pan.y = Math.max(-max.y,Math.min(max.y,pan.y));
}
function updateTransform() {
  const viewport = $('map-viewport'), width = viewport.clientWidth, height = viewport.clientHeight;
  if (width && height) {
    // Keep the raster and projected coordinates at their native aspect ratio.
    const ratio = MAP.width / MAP.height;
    worldSize = {width:Math.max(width,height*ratio),height:Math.max(height,width/ratio)};
    Object.assign($('map-world').style,{width:worldSize.width+'px',height:worldSize.height+'px',
      left:(width-worldSize.width)/2+'px',top:(height-worldSize.height)/2+'px'});
  }
  if (following) {
    const position = roomDrones().find(d => d.id === selected)?.position?.position;
    if (position) {
      const [x,y] = project(position.latitude,position.longitude);
      pan.x = (50-x)*zoom; pan.y = (50-y)*zoom;
    }
  }
  if (width && height) clampPan();
  $('map-world').style.setProperty('--map-zoom',zoom);
  $('map-world').style.transform = 'translate(' + pan.x + '%, ' + pan.y + '%) scale(' + zoom + ')';
  const latitude = unproject(50,50)[0];
  const metersPerPixel = 156543.03392 * Math.cos(latitude*Math.PI/180) / 2**MAP.zoom * MAP.width / (worldSize.width||900) / zoom;
  const target = 70*metersPerPixel, magnitude = 10**Math.floor(Math.log10(target));
  const meters = [1,2,5,10].map(n=>n*magnitude).filter(n=>n<=target).at(-1) || 1;
  document.querySelector('.map-scale span').style.width = meters/metersPerPixel+'px';
  $('scale-label').textContent = meters >= 1000 ? meters/1000+' km' : meters+' m';
  renderMap();
}
function setZoom(v) {
  zoom = Math.max(1,Math.min(3,v));
  updateTransform();
}
$('zoom-in').onclick = () => setZoom(zoom + .5);
$('zoom-out').onclick = () => setZoom(zoom - .5);
function setFollowing(enabled) {
  following = enabled;
  $('map-follow').setAttribute('aria-pressed',String(enabled));
  $('map-follow-status').hidden = !enabled;
  if (enabled) {
    const drone = roomDrones().find(d => d.id === selected);
    $('map-follow-status').textContent = drone?.name ? 'Following ' + drone.name : 'Waiting for aircraft';
    const input = document.querySelector('[data-layer="drone"]');
    if (!input.checked) { input.checked = true; input.dispatchEvent(new Event('change')); }
    if (zoom < 1.5) zoom = 2.1;
  }
  updateTransform();
}
$('map-follow').onclick = () => setFollowing(!following);
$('map-reset').onclick = () => { setFollowing(false); pan = {x:0,y:0}; setZoom(defaultZoom()); };
document.querySelectorAll('[data-layer]').forEach(input => input.addEventListener('change', () => {
  const layer = input.dataset.layer;
  if (layer === 'drone' && !input.checked && following) setFollowing(false);
  mapLayers[layer] = input.checked;
  $('map-viewport').classList.toggle('hide-' + layer,!input.checked);
  renderMap();
}));
const mapPanel = document.querySelector('.map-panel');
const mapHome = document.createComment('Map panel position');
mapPanel.before(mapHome);
$('map-focus').onclick = () => {
  const dialog = $('map-dialog');
  if (dialog.open) return dialog.close();
  dialog.append(mapPanel); dialog.showModal();
  $('map-focus').setAttribute('aria-pressed','true');
  $('map-focus').setAttribute('aria-label','Close expanded map');
  $('map-focus').querySelector('span').textContent = 'Close';
  requestAnimationFrame(updateTransform);
};
$('map-dialog').addEventListener('close', () => {
  mapHome.after(mapPanel);
  $('map-focus').setAttribute('aria-pressed','false');
  $('map-focus').setAttribute('aria-label','Expand map');
  $('map-focus').querySelector('span').textContent = 'Expand';
  requestAnimationFrame(() => { updateTransform(); $('map-focus').focus({preventScroll:true}); });
});
document.addEventListener('click', e => {
  const menu = document.querySelector('.layer-menu');
  if (menu.open && !menu.contains(e.target)) menu.open = false;
});
$('source-details').onclick = () => window.dispatchEvent(new Event('field:source-info'));
updateTransform();
window.addEventListener('resize', updateTransform);
const map = $('map-viewport');
if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(updateTransform)).observe(map);
map.addEventListener('pointerdown', e => {
  if (placement || e.target.closest('button')) return;
  if (following) setFollowing(false);
  dragging = {x:e.clientX,y:e.clientY,px:pan.x,py:pan.y}; map.setPointerCapture(e.pointerId); map.classList.add('dragging');
});
map.addEventListener('pointermove', e => {
  if (!dragging) return;
  pan.x = dragging.px + (e.clientX-dragging.x)/(worldSize.width||1)*100;
  pan.y = dragging.py + (e.clientY-dragging.y)/(worldSize.height||1)*100; updateTransform();
});
map.addEventListener('pointerup', () => { dragging = null; map.classList.remove('dragging'); });
map.addEventListener('pointercancel', () => { dragging = null; map.classList.remove('dragging'); });
map.addEventListener('keydown', e => {
  if (e.target !== map) return;
  const directions = {ArrowLeft:[5,0],ArrowRight:[-5,0],ArrowUp:[0,5],ArrowDown:[0,-5]};
  if (directions[e.key]) {
    e.preventDefault(); if (following) setFollowing(false);
    const [x,y] = directions[e.key];
    pan.x += x; pan.y += y; updateTransform();
  } else if (['+','=','-'].includes(e.key)) { e.preventDefault(); setZoom(zoom + (e.key === '-' ? -.5 : .5)); }
  else if (e.key === 'Escape' && placement) cancelPlacement();
});
function startPlacement(type, old = null) {
  placement = { type, old, shape:old?.type || 'point', label:old?.label || '' }; points = [];
  if (type === 'marker' && !old) {
    dialog('Place a map marker', '<p>Choose a point or an area, then select its location on the map.</p><label class="dialog-field">Marker label<input id="marker-label" maxlength="80" placeholder="e.g. Staging point"></label><label class="dialog-field">Shape<select id="marker-shape"><option value="point">Point</option><option value="area">Area</option></select></label><button class="button primary" id="choose-location">Choose location</button>', 'MAP ANNOTATION');
    $('choose-location').onclick = () => {
      placement.label = $('marker-label').value.trim() || 'Map note'; placement.shape = $('marker-shape').value;
      closeDialog(); placementHint();
    };
  } else placementHint();
}
function placementHint() {
  map.classList.add('placing'); $('map-hint').hidden = false;
  $('map-hint').innerHTML = (placement.type === 'location' ? 'Select your location' : placement.shape === 'area' ? 'Select corner ' + (points.length+1) + ' of 2' : 'Select a point') + ' · <button class="text-button" id="cancel-place">Cancel</button>';
  $('cancel-place').onclick = cancelPlacement;
}
function cancelPlacement() { placement = null; points = []; map.classList.remove('placing'); $('map-hint').hidden = true; }
$('mark-start').onclick = () => startPlacement('marker');
$('share-location').onclick = () => { setView('live'); startPlacement('location'); map.scrollIntoView({behavior:'smooth',block:'center'}); };
function stopLocationWatch() {
  if (locationWatch !== null) navigator.geolocation?.clearWatch(locationWatch);
  locationWatch = null; $('device-location').textContent = 'Use device location';
}
$('device-location').onclick = () => {
  if (locationWatch !== null) { stopLocationWatch(); return toast('Device location sharing stopped'); }
  if (!navigator.geolocation) return toast('Location is unavailable on this device');
  locationWatch = navigator.geolocation.watchPosition(pos => {
    if (!joined || Date.now() - lastLocationSend < 5000) return;
    lastLocationSend = Date.now();
    void safely(() => action({type:'location',latitude:pos.coords.latitude,longitude:pos.coords.longitude}));
  }, () => { stopLocationWatch(); toast('Location could not be shared'); }, {enableHighAccuracy:false,maximumAge:2000});
  $('device-location').textContent = 'Stop location sharing';
};
map.addEventListener('click', e => {
  if (!placement || e.target.closest('.map-tools,.map-hint')) return;
  const r = $('map-world').getBoundingClientRect();
  const [latitude,longitude] = unproject((e.clientX-r.left)/r.width*100,(e.clientY-r.top)/r.height*100);
  points.push([latitude,longitude]);
  if (placement.shape === 'area' && points.length < 2) { placementHint(); return; }
  const current = placement, chosen = [...points]; cancelPlacement();
  void safely(async () => {
    if (current.type === 'location') await action({type:'location',latitude,longitude});
    else await action({type:'marker',shape:current.shape,label:current.label,points:chosen,replaceId:current.old?.id});
    toast(current.type === 'location' ? 'Location shared' : 'Marker shared with the room');
  });
});

function setVideo(d) {
  const video = $('drone-video'), v = d?.video;
  const key = d?.id + '|' + (v?.enabled ? v.url : 'off');
  if (key === mediaKey) return;
  mediaKey = key;
  const generation = ++frameGeneration;
  if (stopFeed) { stopFeed(); stopFeed = null; }
  video.pause(); video.removeAttribute('src'); video.srcObject = null; video.load();
  lastFrame = 0; lastProgress = 0; mediaState = 'unavailable';
  if ('requestVideoFrameCallback' in video) {
    const frame = () => {
      if (generation !== frameGeneration) return;
      lastProgress = Date.now();
      video.requestVideoFrameCallback(frame);
    };
    video.requestVideoFrameCallback(frame);
  }
  if (v?.enabled && v.url) {
    mediaState = 'connecting';
    stopFeed = playFeed(v.url, video, state => {
      if (generation !== frameGeneration) return;
      mediaState = state; updateVideoState();
    });
  }
  $('video-caption').textContent = d ? d.name.toUpperCase() + ' / CAMERA 01' : 'NO CAMERA SOURCE';
}
function updateVideoState() {
  const video = $('drone-video'), now = Date.now();
  if (!('requestVideoFrameCallback' in video) && video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime; lastProgress = now;
  }
  const connected = source.connected && socket.connected && !room?.endedAt && (cloud || joined);
  let s = mediaState === 'playing' ? freshness(lastProgress || NaN, now, connected) : mediaState === 'unavailable' ? 'Unavailable' : mediaState === 'connecting' ? 'Connecting' : 'Disconnected';
  $('video-state').textContent = s; $('video-state').className = 'feed-state ' + s.toLowerCase();
  const telemetry = $('telemetry-state').textContent.split(' · ')[0];
  const different = telemetry !== 'Unavailable' && s !== telemetry;
  $('channel-health').hidden = !different;
  $('channel-health').textContent = different ? `Camera ${s.toLowerCase()} · telemetry ${telemetry.toLowerCase()}` : '';
}
function renderFreshness(d) {
  const connected = source.connected && socket.connected && !room?.endedAt && (cloud || joined);
  const status = visibleState(freshness(d?.positionAt,Date.now(),connected));
  for (const [id,at] of [['battery-age',d?.fields?.battery?.at],['altitude-age',d?.positionAt],['speed-age',d?.positionAt]]) {
    const label = visibleState(freshness(at,Date.now(),connected));
    $(id).textContent = label; $(id).classList.toggle('old',label !== 'Live');
  }
  $('telemetry-state').textContent = status + (d?.positionAt ? ' · ' + age(d.positionAt) : '');
  $('telemetry-state').className = 'status-text ' + status.toLowerCase();
}
function renderSource() {
  const drones = roomDrones();
  renderOverview();
  if (!drones.some(d => d.id === selected)) selected = drones[0]?.id || null;
  const select = $('drone-select'), options = drones.map(d => '<option value="' + esc(d.id) + '">' + esc(d.name) + '</option>').join('');
  if (select.dataset.options !== options) {
    select.innerHTML = options || '<option>Waiting for drones</option>'; select.dataset.options = options;
  }
  if (selected) select.value = selected;
  $('asset-count').textContent = String(drones.length).padStart(2,'0');
  const d = drones.find(d => d.id === selected), p = d?.position;
  const alt = p?.position?.height, speed = p?.speed?.horizontal, battery = d?.fields?.battery?.value?.percent;
  const shownAlt = flags.staleLive && d?.status === 'Stale' && Number.isFinite(alt) ? alt + 12 : alt;
  $('metric-battery').textContent = Number.isFinite(battery) ? Math.round(battery) + '%' : '—';
  const batteryTrack = $('battery-track');
  batteryTrack.hidden = !Number.isFinite(battery);
  if (Number.isFinite(battery)) {
    const charge = Math.max(0,Math.min(100,Math.round(battery)));
    batteryTrack.setAttribute('aria-valuenow',String(charge));
    batteryTrack.firstElementChild.style.width = charge + '%';
  } else batteryTrack.removeAttribute('aria-valuenow');
  $('metric-altitude').textContent = Number.isFinite(shownAlt) ? Math.round(shownAlt) + ' m' : '—';
  $('metric-speed').textContent = Number.isFinite(speed) ? Math.round(speed) + ' m/s' : '—';
  $('flight-state').textContent = (d?.fields?.flight_status?.value?.flight_status || '—').replaceAll('_',' ');
  $('drone-position').textContent = p?.position ? p.position.latitude.toFixed(5) + ', ' + p.position.longitude.toFixed(5) : '—';
  renderFreshness(d);
  renderAltitudeTrend(d);
  setVideo(d); updateVideoState();
  if (following) {
    $('map-follow-status').textContent = d?.name ? 'Following ' + d.name : 'Waiting for aircraft';
    updateTransform();
  } else renderMap();
  if (!$('all-fields').hidden) renderFields(d);
}
function renderAltitudeTrend(drone) {
  const at = drone?.positionAt, height = drone?.position?.position?.height;
  let samples = altitudeSamples.get(drone?.id) || [];
  if (drone && source.connected && socket.connected && !room?.endedAt && Number.isFinite(at) && Number.isFinite(height)) {
    if (!samples.length || at > samples.at(-1).at) samples.push({at,height});
    samples = samples.filter(s => s.at >= at-60000).slice(-120);
    altitudeSamples.set(drone.id,samples);
  }
  const chart = $('altitude-chart'), line = $('trend-line'), area = $('trend-area'), dot = $('trend-dot');
  if (!samples.length) {
    line.setAttribute('points',''); area.setAttribute('d',''); dot.setAttribute('hidden','');
    $('trend-window').textContent = 'No samples'; chart.setAttribute('aria-label','No altitude samples'); return;
  }
  const low = Math.min(...samples.map(s=>s.height)), high = Math.max(...samples.map(s=>s.height));
  const range = Math.max(4,high-low), start = samples[0].at, end = samples.at(-1).at;
  const points = samples.map(s => [4 + (s.at-start)/Math.max(1,end-start)*292,
    52 - (s.height-low+((range-(high-low))/2))/range*40]);
  const coords = points.map(([x,y])=>x.toFixed(1)+','+y.toFixed(1));
  line.setAttribute('points',coords.join(' '));
  area.setAttribute('d',points.length>1 ? 'M'+points[0][0]+',60 L'+coords.join(' L')+' L'+points.at(-1)[0]+',60 Z' : '');
  dot.setAttribute('cx',points.at(-1)[0]); dot.setAttribute('cy',points.at(-1)[1]); dot.removeAttribute('hidden');
  const seconds = Math.round((end-start)/1000);
  $('trend-window').textContent = samples.length === 1 ? '1 sample' : seconds + 's observed';
  chart.setAttribute('aria-label',`Altitude ${low === high ? Math.round(low)+' metres' : Math.round(low)+' to '+Math.round(high)+' metres'}, ${samples.length} samples`);
}
function renderFields(d) {
  if (!d) { $('all-fields').textContent = 'No telemetry available'; return; }
  const rows = [];
  function flatten(label, value) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k,v] of Object.entries(value)) flatten(label + '.' + k,v);
    } else if (Number.isFinite(value) && /(?:timestamp|(?:at|time)stamp|At)$/i.test(label.split('.').at(-1)) && value > 100000000000) {
      rows.push([label,new Date(value).toLocaleString()]);
    } else rows.push([label, typeof value === 'object' ? JSON.stringify(value) : String(value)]);
  }
  for (const [field, sample] of Object.entries(d.fields || {})) {
    if (field === 'video') continue;
    rows.push([field, visibleState(freshness(sample.at,Date.now(),source.connected && socket.connected && !room?.endedAt))]);
    flatten(field,sample.value);
  }
  $('all-fields').innerHTML = '<div class="field-row"><b>Flight state</b><span>' + esc(d.fields?.flight_status?.value?.flight_status || 'Unavailable') + '</span></div>' +
    rows.map(([k,v]) => '<div class="field-row"><span>' + esc(k) + '</span><span>' + esc(v) + '</span></div>').join('');
}
$('drone-select').onchange = e => { selected = e.target.value; renderSource(); };
$('fields-toggle').onclick = () => {
  const open = $('all-fields').hidden; $('all-fields').hidden = !open;
  $('fields-toggle').setAttribute('aria-expanded',String(open));
  if (open) renderFields(roomDrones().find(d => d.id === selected));
};
$('expand-video').onclick = () => {
  dialog('Camera feed', '<p>' + esc(roomDrones().find(d => d.id === selected)?.name || 'Drone') + ' · Live preview</p><div id="expanded-feed"></div>', 'DRONE DETAIL');
  // Move the existing player to preserve the current stream.
  const video = $('drone-video'), holder = $('expanded-feed'); holder.append(video); video.classList.add('dialog-video');
  $('dialog').addEventListener('close', () => {
    $('video-frame').prepend(video); video.classList.remove('dialog-video');
  }, {once:true});
};

function setComms(tab) {
  commTab = tab;
  $('chat-pane').hidden = tab !== 'chat'; $('people-pane').hidden = tab !== 'people';
  for (const t of ['chat','people']) {
    $(t+'-tab').classList.toggle('selected', t === tab);
    $(t+'-tab').setAttribute('aria-selected',String(t === tab));
  }
  if (tab === 'chat') markReceipts();
}
$('chat-tab').onclick = () => setComms('chat');
$('people-tab').onclick = () => setComms('people');
function displayedEvents() {
  const events = uniqueEvents(room?.events);
  if (replayId) { const e = events.find(e => e.id === replayId); if (e) events.push(e); }
  return events;
}
function renderComms() {
  if (!room) return;
  const people = extraJoin ? [...room.participants,...room.participants.filter(p => p.id === personId)] : room.participants;
  $('people-count').textContent = people.length;
  const rec = $('recipient'), previous = rec.value;
  rec.innerHTML = '<option value="all">Everyone</option>' + room.participants.filter(p => p.id !== personId).map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + (p.demo ? ' (simulated)' : '') + '</option>').join('');
  if ([...rec.options].some(o => o.value === previous)) rec.value = previous;
  updateRecipientHint();
  $('people-list').innerHTML = people.map(p => {
    const state = p.state === 'connected' && !p.demo && Date.now()-p.locationAt > 6000 ? 'Location stale' : p.state;
    return '<div class="person-row" data-person-id="' + esc(p.id) + '"><span class="avatar">' + esc(initials(p.name)) + '</span><div><b>' + esc(p.name) + (p.id === personId ? ' (you)' : '') + '</b><small>' + esc(p.role) + ' · ' + esc(state) + (p.demo ? ' · Simulated' : '') + '</small></div></div>';
  }).join('');
  const messages = displayedEvents().filter(e => e.type === 'message' || e.type === 'share').slice(-60);
  const pane = $('messages'), atBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 35;
  const signature = JSON.stringify(messages.map(m => [m.id,m.receipts]));
  if (pane.dataset.signature !== signature) {
    pane.dataset.signature = signature;
    pane.innerHTML = messages.map(m => '<div class="message" data-message-id="' + esc(m.id) + '"><span class="avatar">' + esc(initials(m.actor)) + '</span><div class="message-content"><div class="message-meta"><b>' + esc(m.actor) + '</b><span>' + clock(m.at) + '</span>' + (m.to && m.to !== 'all' ? '<span>Direct</span>' : '') + '</div><p>' + esc(m.text) + '</p>' +
      (m.context?.label ? '<small class="quiet">↳ ' + esc(m.context.label) + '</small>' : '') +
      (m.image ? '<img class="share-image" alt="Shared site photo" src="' + esc(m.image) + '">' : '') +
      (m.actorId === personId ? '<small class="quiet">Read by ' + (m.receipts?.length || 0) + '</small>' : '') + '</div></div>').join('') || '<div class="empty-state">No messages yet.</div>';
    if (atBottom || messages.length < 3) pane.scrollTop = pane.scrollHeight;
  }
  if (commTab === 'chat') markReceipts();
  renderOutbox();
}
function updateRecipientHint() {
  const recipient = room?.participants.find(p => p.id === $('recipient').value);
  const hint = $('chat-recipient-hint');
  hint.hidden = !recipient?.demo;
  hint.textContent = recipient?.demo ? recipient.name + ' is a simulated participant. No reply is generated.' : '';
}
$('recipient').addEventListener('change', updateRecipientHint);
function renderOutbox() {
  const count = outbox.filter(m => m.roomId === roomId).length;
  $('pending-messages').hidden = !count;
  $('pending-messages').textContent = count + (count === 1 ? ' message waiting to send' : ' messages waiting to send');
}
function saveOutbox() {
  identityStore.setItem('incident.outbox', JSON.stringify(outbox)); renderOutbox();
}
async function flushOutbox() {
  if (flushing || !joined || !socket.connected || room?.endedAt) return;
  flushing = true;
  try {
    for (const item of [...outbox].filter(m => m.roomId === roomId)) {
      await action(item.payload);
      outbox = outbox.filter(m => m.id !== item.id); saveOutbox();
      toast('Message sent');
    }
  } catch { /* Retain the message for the next connection. */ }
  finally {
    flushing = false;
    if (joined && socket.connected && outbox.some(m => m.roomId === roomId)) setTimeout(() => void flushOutbox(),2000);
  }
}
const acknowledged = new Set();
function markReceipts() {
  if (!joined || room?.endedAt || !socket.connected) return;
  for (const e of room?.events || []) {
    if (e.type !== 'message' || e.actorId === personId || !e.actorId || acknowledged.has(e.id)) continue;
    acknowledged.add(e.id); socket.emit('room:action', {type:'receipt',eventId:e.id});
  }
}
function updateContext() {
  $('chat-input').placeholder = context ? 'Message about ' + context.label + '…' : 'Message the room…';
}
$('chat-input').addEventListener('input', () => { $('chat-send').disabled = !!room?.endedAt || !$('chat-input').value.trim(); });
$('chat-form').onsubmit = e => {
  e.preventDefault();
  const text = $('chat-input').value.trim(); if (!text || room?.endedAt) return;
  if (cloud && !joined && !joinRequested) { joinDialog(true); return; }
  const id = crypto.randomUUID();
  outbox.push({id,roomId,payload:{type:'message',text,to:$('recipient').value,context,clientId:id}});
  saveOutbox(); $('chat-input').value = ''; $('chat-send').disabled = true; context = null; updateContext(); void flushOutbox();
};
$('photo-input').onchange = e => {
  const file = e.target.files[0]; if (!file) return;
  if (file.size > 2_500_000) { toast('Choose an image under 2.5 MB'); return; }
  const reader = new FileReader();
  reader.onload = () => void safely(async () => {
    await action({type:'share',image:reader.result,caption:file.name,context}); toast('Photo shared'); e.target.value = '';
  });
  reader.readAsDataURL(file);
};
function eventHtml(e) {
  return '<div class="event-row" data-event-id="' + esc(e.id) + '"><b>' + esc(e.text) + '</b><p>' + esc(e.actor) + '</p><small>' + clock(e.at) + ' · ' + esc(e.type.toUpperCase()) + '</small>' + (e.image ? '<img class="share-image" alt="Shared site photo" src="' + esc(e.image) + '">' : '') + '</div>';
}
function renderHistory() {
  if (!room) return;
  const events = displayedEvents();
  $('recent-events').innerHTML = events.filter(e => e.type !== 'telemetry').slice(-4).reverse().map(eventHtml).join('');
  const q = $('history-search').value.toLowerCase();
  const type = $('history-type').value;
  const checkpoints = events.filter(e => e.type === 'telemetry').length;
  const matching = events.filter(e => ($('history-telemetry').checked || e.type !== 'telemetry') &&
    (type === 'all' || e.type === type) && (e.actor + ' ' + e.text + ' ' + e.type).toLowerCase().includes(q));
  $('history-summary').textContent = matching.length + ' matching events · ' + checkpoints + ' telemetry checkpoints · ' + (room.endedAt ? 'Closed at ' + clock(room.endedAt) + ' · Read-only' : 'Started ' + clock(room.startedAt));
  $('history-events').innerHTML = matching.slice(-historyLimit).map(eventHtml).join('') || '<div class="empty-state">No matching events.</div>';
  $('history-more').hidden = matching.length <= historyLimit;
}
$('history-search').oninput = $('history-telemetry').onchange = () => { historyLimit = 100; renderHistory(); };
$('history-type').onchange = () => { historyLimit = 100; renderHistory(); };
$('history-latest').onclick = () => {
  const list = $('history-events');
  list.scrollTop = list.scrollHeight;
  list.focus({preventScroll:true});
};
$('history-more').onclick = () => { historyLimit += 100; renderHistory(); };
async function setView(next, scroll = true) {
  view = next;
  document.body.dataset.view = next;
  for (const v of ['live','history','validation']) $(v+'-view').hidden = v !== next;
  document.querySelectorAll('.nav-item').forEach(b => {
    const active = b.dataset.view === next;
    b.classList.toggle('active',active);
    if (active) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  $('current-view-label').textContent = {live:'Live room',history:'History',validation:'Validation'}[next];
  if (next === 'history' && room) {
    const target = roomId;
    try { const result = await api('/api/rooms/' + target + '?viewer=' + encodeURIComponent(personId) + '&history=1'); applyRoom(result,true); renderRoom(); } catch (e) { toast(e.message); }
  }
  if (next === 'validation') { renderFaults(); renderResults(); }
  if (scroll) window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}
const sectionTargets = {map:'.map-panel',drone:'.drone-panel',comms:'.comms-panel',activity:'.recent-panel'};
function markSection(section) {
  currentSection = section;
  document.querySelectorAll('[data-section]').forEach(b => {
    const active = b.dataset.section === section;
    b.classList.toggle('selected',active);
    if (active) b.setAttribute('aria-current','location'); else b.removeAttribute('aria-current');
  });
}
async function goToSection(section) {
  if (!sectionTargets[section]) return;
  if (view !== 'live') await setView('live',false);
  navigationUntil = Date.now() + 1200;
  markSection(section);
  const target = document.querySelector(sectionTargets[section]);
  target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
}
document.querySelectorAll('[data-section]').forEach(b => b.onclick = () => void goToSection(b.dataset.section));
let scrollFrame = 0;
window.addEventListener('scroll', () => {
  if (scrollFrame || view !== 'live' || $('map-dialog').open || Date.now() < navigationUntil) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    const tops = Object.entries(sectionTargets).map(([key,selector]) => [key,document.querySelector(selector).getBoundingClientRect().top]);
    const passed = tops.filter(([,top]) => top <= 100);
    if (!passed.length) return;
    const nearest = Math.max(...passed.map(([,top]) => top));
    const candidates = passed.filter(([,top]) => Math.abs(top-nearest)<3).map(([key]) => key);
    if (!candidates.includes(currentSection)) markSection(candidates[0]);
  });
}, {passive:true});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-view]'); if (b) void setView(b.dataset.view);
});
function updateElapsed() {
  if (!room) return;
  const seconds = Math.max(0,Math.floor(((room.endedAt || Date.now())-room.startedAt)/1000));
  $('elapsed').textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v => String(v).padStart(2,'0')).join(':');
}
$('invite').onclick = () => {
  const link = location.origin + '/?room=' + encodeURIComponent(roomId);
  dialog('Invite a participant', '<p>' + (window.__FIELD_CLOUD__ ? 'Share this room link with another participant. Changes appear across connected browsers.' : window.__FIELD_PREVIEW__ ? 'This hosted preview shares rooms between tabs in the same browser.' : 'Share this incident link with someone who needs to join.') + '</p><label class="dialog-field">Room link<input id="invite-link" readonly value="' + esc(link) + '"></label><button class="button primary" id="copy-invite">Copy link</button>', 'ROOM INVITATION');
  $('copy-invite').onclick = () => void safely(async () => { await navigator.clipboard.writeText(link); toast('Invite link copied'); });
};
$('room-manage').onclick = () => {
  const owner = room?.ownerId === personId;
  dialog('Room options', '<p>' + esc(room?.title || 'Incident') + ' · ' + (room?.endedAt ? 'Closed' : 'Live room') + '</p>' +
    '<label class="dialog-field">New incident name<input id="new-title" maxlength="80" placeholder="Incident name"></label>' +
    (cloud && !name ? '<label class="dialog-field">Your display name<input id="new-name" maxlength="40" placeholder="Your name"></label>' : '') +
    '<button class="button primary" id="new-room">Start incident</button>' +
    '<button class="button secondary" id="reconnect-room">Reconnect room</button><button class="button secondary" id="leave-room">Leave room</button>' +
    (owner && !room?.endedAt ? '<button class="button secondary" id="edit-drones">Choose room drones</button><button class="button secondary" id="end-room">End incident</button>' : ''), 'INCIDENT CONTROLS');
  $('new-room').onclick = () => void safely(async () => {
    const title = $('new-title').value.trim(); if (!title) throw new Error('Enter an incident name');
    if ($('new-name')) { name = $('new-name').value.trim(); if (!name) throw new Error('Enter your display name'); }
    const next = await api('/api/rooms',{title,ownerId:personId});
    socket.emit('room:leave'); roomId = next.id; room = next; joined = false; extraJoin = false; replayId = null;
    name ||= 'Site operator'; joinRequested = true; attempts = 0; history.replaceState(null,'','/?room=' + roomId);
    $('new-room').disabled = true; setView('live'); await joinRoom();
  });
  $('reconnect-room').onclick = () => { closeDialog(); reconnectRoom(); };
  $('leave-room').onclick = () => {
    stopLocationWatch(); socket.emit('room:leave'); joined = false; joinRequested = false;
    identityStore.removeItem('incident.joined.' + roomId); updateJoinState(); renderRoom(); renderSource(); closeDialog();
    if (cloud) watchRoom(); else joinDialog();
  };
  if ($('edit-drones')) $('edit-drones').onclick = () => void safely(async () => {
    const available = (await api('/api/source')).drones;
    dialog('Choose room drones', '<p>Select the aircraft feeds to include in this incident.</p>' +
      available.map(d => '<label class="check-row"><input type="checkbox" value="' + esc(d.id) + '" ' +
        (room.droneIds.includes(d.id) ? 'checked' : '') + '>' + esc(d.name) + '</label>').join('') +
      '<button class="button primary" id="save-drones">Save drone list</button>', 'INCIDENT ASSETS');
    $('save-drones').onclick = () => void safely(async () => {
      const ids = [...$('dialog-body').querySelectorAll('input:checked')].map(e => e.value);
      await action({type:'drones',ids}); closeDialog(); toast('Room drones updated');
    });
  });
  if ($('end-room')) $('end-room').onclick = () => {
    dialog('End this incident?', '<p>Live collaboration will stop. The incident record remains available for review.</p><button class="button primary" id="confirm-end">End incident</button>', 'CLOSE ROOM');
    $('confirm-end').onclick = () => void safely(async () => { await action({type:'close'}); closeDialog(); toast('Incident closed'); });
  };
};
function reconnectRoom() {
  socket.disconnect(); setTimeout(() => socket.connect(),700);
}

const faultDefinitions = [
  ['doubleJoin','Double join','A rapid second join appears twice in the room.'],
  ['staleLive','Stale data shown as live','Old telemetry receives a live label and an altered altitude.'],
  ['duplicateReplay','Duplicate after reconnect','A replayed event appears twice in the record.'],
];
function renderFaults() {
  $('fault-controls').innerHTML = faultDefinitions.map(([key,title,desc]) =>
    '<div class="fault-row"><div><b>' + title + '</b><small>' + desc + '</small></div><button class="switch" role="switch" aria-label="' + title + '" aria-checked="' + !!flags[key] + '" data-fault="' + key + '"></button></div>').join('');
}
$('fault-controls').onclick = e => {
  const b = e.target.closest('[data-fault]'); if (!b) return;
  void safely(async () => { flags = await api('/api/lab/flags',{[b.dataset.fault]:!flags[b.dataset.fault]}); renderFaults(); });
};
$('clear-faults').onclick = () => void safely(async () => {
  flags = await api('/api/lab/flags',{doubleJoin:false,staleLive:false,duplicateReplay:false}); renderFaults(); toast('Injected bugs cleared');
});
function renderResults() {
  $('run-validation').disabled = validating;
  $('run-validation').innerHTML = icon('check') + (validating ? 'Checking…' : 'Run checks');
  const el = $('validation-results');
  if (validating) { el.innerHTML = '<div class="empty-state">Browser checks are running. Evidence is being collected.</div>'; return; }
  if (!report) { el.innerHTML = '<div class="empty-state">Run checks to collect a reproducible report.</div>'; return; }
  if (report.error) { el.innerHTML = '<div class="empty-state">' + esc(report.error) + '</div>'; return; }
  const ordered = [...report.checks].sort((a,b) => Number(a.pass) - Number(b.pass));
  el.innerHTML = '<div class="history-summary">' + esc(report.summary) + '</div>' + ordered.map(c =>
    '<div class="result-row"><div><b>' + esc(c.name) + '</b><small>' + esc(c.detail) + '</small></div><span class="result-status ' + (c.pass ? '' : 'fail') + '">' + (c.pass ? 'PASS' : 'FAIL') + '</span>' +
    (c.evidence ? '<a href="/artifacts/evidence/' + esc(c.evidence) + '" target="_blank" rel="noreferrer">View evidence ↗</a>' : '') + '</div>').join('') +
    (window.__FIELD_PREVIEW__ ? '<button class="text-button" id="download-preview-report">Download report</button>' : '<a class="text-button" href="/artifacts/report.json" download>Download report</a>');
  if (window.__FIELD_PREVIEW__) $('download-preview-report').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
    const a = document.createElement('a'); a.href=url; a.download='field-preview-report.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  };
}
$('run-validation').onclick = () => void safely(async () => {
  await api('/api/validation/run',{}); validating = true; renderResults();
});
$('submit-open').onclick = () => {
  dialog('Submission package', '<p>The portal accepts public links to your design PDF and a walkthrough in your own voice. Review both before submitting.</p>' +
    '<a class="dialog-link" href="/artifacts/FlytBase-Design.pdf" download>Design document <span>Download PDF ↓</span></a>' +
    '<a class="dialog-link" href="/artifacts/Loom-Walkthrough.txt" download>Speaking guide <span>Download script ↓</span></a>' +
    '<a class="dialog-link" href="/artifacts/FlytBase-Walkthrough-Draft.mp4" download>Silent visual preview <span>Download MP4 ↓</span></a>' +
    '<a class="dialog-link" href="/record.html" target="_blank" rel="noreferrer">Record your voice <span>Open recorder ↗</span></a>' +
    '<a class="button primary" href="https://eval.lifeatflytbase.com/assignment/c10b3255-10a5-437d-a675-4ab0e1db8481" target="_blank" rel="noreferrer">Open FlytBase portal ↗</a>', 'REVIEW AND SUBMIT');
};

window.addEventListener('field:source-info', () => {
  const live = source.mode === 'flytbase';
  dialog('Data source', '<p>' + (live ? 'This room is connected to a configured FlytBase-compatible telemetry stream.' : 'This room is receiving a server-generated simulation. All connected participants see the same incident state and telemetry timeline.') + '</p>' +
    '<div class="asset-meta"><div><span>Mode</span><b>' + (live ? 'FlytBase' : 'Server simulation') + '</b></div><div><span>Source status</span><b>' + (source.connected ? 'Connected' : 'Disconnected') + '</b></div></div>' +
    '<p>Live aircraft require an approved FlytBase feed. The hosted demonstration uses name-only joining.</p>', 'SOURCE DETAILS');
});

setInterval(() => {
  updateElapsed(); renderFreshness(roomDrones().find(d => d.id === selected)); updateVideoState();
}, 500);
void (async () => {
  try { flags = await api('/api/lab/flags'); } catch {}
  try {
    const initial = await api('/api/rooms/' + roomId + '?viewer=' + encodeURIComponent(personId));
    room = initial; renderRoom();
    if (room.endedAt) { joinRequested = false; await setView('history'); }
    else if (queryRoom && !joinRequested) joinDialog();
  } catch (e) { joinRequested = false; dialog('Room unavailable','<p>' + esc(e.message) + '</p>'); }
  renderFaults(); socket.connect();
  try { const r = await api('/api/validation/report'); report = r.report; validating = r.running; renderResults(); } catch {}
})();
