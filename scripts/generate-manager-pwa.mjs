import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
const base='dist/manager/local/';
const manifest=JSON.parse(readFileSync('dist/.vite/manifest.json','utf8'));
const root='manager/local/index.html';if(!manifest[root])throw Error('Local PWA entry missing');
const paths=new Set(['/manager/local/','/manager/local/manifest.webmanifest','/manager/local/icon.svg','/manager/local/icon-192.png','/manager/local/icon-512.png']);const seen=new Set();
function collect(k){if(seen.has(k))return;seen.add(k);const m=manifest[k];if(!m)throw Error('Missing asset '+k);paths.add('/'+m.file);for(const p of [...(m.css||[]),...(m.assets||[])])paths.add('/'+p);for(const p of [...(m.imports||[]),...(m.dynamicImports||[])])collect(p)}
collect(root);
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
const hash=createHash('sha256');for(const p of [...paths].sort())hash.update(readFileSync('dist'+(p==='/manager/local/'?p+'index.html':p)));
const cache='jc-local-static-'+hash.digest('hex').slice(0,16);
writeFileSync(base+'sw.js',[
 'const CACHE='+JSON.stringify(cache)+';',
 'const FILES='+JSON.stringify([...paths])+';',
 "self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));",
 "self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('jc-local-static-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));",
 "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;if(e.request.mode==='navigate'&&u.pathname==='/manager/local/'&&!u.search){e.respondWith(caches.open(CACHE).then(c=>c.match('/manager/local/')).then(r=>r||fetch(e.request)));return}if(e.request.mode!=='navigate'&&!u.search&&FILES.includes(u.pathname)&&u.pathname!=='/manager/local/')e.respondWith(caches.open(CACHE).then(c=>c.match(u.pathname)).then(r=>r||fetch(e.request)))});"
].join('\n'));
console.log('JC Manager PWA : '+paths.size+' fichiers statiques hors ligne.');
