import {writeFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
const base='dist/manager/local/';
function crc(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(t,b){const type=Buffer.from(t),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(b.length);c.writeUInt32BE(crc(Buffer.concat([type,b])));return Buffer.concat([n,type,b,c])}
for(const size of [192,512]){
 const b=Buffer.alloc(size*(size*3+1));for(let y=0;y<size;y++)for(let x=0;x<size;x++){
 const xx=x*512/size,yy=y*512/size;
 const j=(xx>=140&&xx<=177&&yy>=145&&yy<=310)||(yy>=310&&yy<=356&&xx>=104&&xx<=177)||(xx>=104&&xx<=141&&yy>=280&&yy<=340);
 const c= Math.hypot(xx-315,yy-256)>=78&&Math.hypot(xx-315,yy-256)<=118&&!(xx>315&&Math.abs(yy-256)<(xx-315)*0.85);
 const i=y*(size*3+1)+1+x*3;const col=j||c?[228,193,124]:[16,19,49];b[i]=col[0];b[i+1]=col[1];b[i+2]=col[2];
 }
 const h=Buffer.alloc(13);h.writeUInt32BE(size);h.writeUInt32BE(size,4);h[8]=8;h[9]=2;
 writeFileSync(base+'icon-'+size+'.png',Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(b)),chunk('IEND',Buffer.alloc(0))]));
}
// Only an offline notice is served by the worker; no private response is cached.
const offline='<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JC Manager — connexion requise</title><main><h1>Connexion Internet requise</h1><p>JC Manager est un système unique synchronisé. Reconnectez-vous pour consulter ou modifier vos données.</p><a href="/manager/">Réessayer</a></main></html>';
const worker=[
 "self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));",
 "self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('jc-local-static-'))await caches.delete(k);await self.clients.claim()})()));",
 "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||e.request.mode!=='navigate'||u.origin!==self.location.origin||!/^\\/manager(?:\\/|$)/.test(u.pathname))return;e.respondWith(fetch(e.request).catch(()=>new Response("+JSON.stringify(offline)+",{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})))});"
].join('\n');
writeFileSync('dist/manager/sw.js',worker);
writeFileSync(base+'sw.js',worker);
console.log('JC Manager PWA unique : icônes et workers sans cache de données privées.');
