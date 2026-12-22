// Web Mercator coordinates for the locally cached map image.
export const MAP = { zoom: 17, left: 23644710, top: 15015330, width: 3072, height: 1536 };
export function world(lat, lon, zoom = MAP.zoom) {
  const size = 256 * 2 ** zoom;
  const r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  return [(lon + 180) / 360 * size, (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * size];
}
export function fromWorld(x, y, zoom = MAP.zoom) {
  const size = 256 * 2 ** zoom;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, x / size * 360 - 180];
}
export function project(lat, lon) {
  const [x, y] = world(lat, lon);
  return [(x - MAP.left) / MAP.width * 100, (y - MAP.top) / MAP.height * 100];
}
export function unproject(x, y) {
  return fromWorld(MAP.left + x / 100 * MAP.width, MAP.top + y / 100 * MAP.height);
}
export function distance(a, b) {
  const rad = Math.PI / 180, p = (b.latitude - a.latitude) * rad, q = (b.longitude - a.longitude) * rad;
  const h = Math.sin(p / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(q / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function freshness(at, now, connected = true) {
  if (!Number.isFinite(at)) return 'Unavailable';
  if (!connected) return 'Disconnected';
  const age = Math.max(0, now - at);
  return age <= 2500 ? 'Live' : age <= 6000 ? 'Delayed' : 'Stale';
}
