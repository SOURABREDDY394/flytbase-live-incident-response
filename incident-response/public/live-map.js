import {MAP,world} from './geo.js';
let centered=false;
export function configureLiveMap(source) {
  const viewport=document.getElementById('map-viewport');if(!viewport)return;
  viewport.classList.add('coordinate-view');
  const p=source.drones.find(d=>Number.isFinite(d.position?.position?.latitude)&&Number.isFinite(d.position?.position?.longitude))?.position.position;
  if(!p)return;
  const [x,y]=world(p.latitude,p.longitude);
  if(!centered||x<MAP.left+MAP.width*.25||x>MAP.left+MAP.width*.75||y<MAP.top+MAP.height*.25||y>MAP.top+MAP.height*.75) {
    MAP.left=Math.floor(x-MAP.width/2);MAP.top=Math.floor(y-MAP.height/2);centered=true;
    window.__fieldMapMeta={...MAP};
    const label=document.querySelector('.map-corner small');
    if(label)label.textContent=`${p.latitude.toFixed(4)}° · ${p.longitude.toFixed(4)}°`;
  }
}
