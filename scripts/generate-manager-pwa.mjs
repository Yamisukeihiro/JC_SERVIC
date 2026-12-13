import {writeFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
const base='dist/manager/';
function crc(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(t,b){const type=Buffer.from(t),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(b.length);c.writeUInt32BE(crc(Buffer.concat([type,b])));return Buffer.concat([n,type,b,c])}
for(const size of [192,512]){
 const b=Buffer.alloc(size*(size*3+1));for(let y=0;y<size;y++)for(let x=0;x<size;x++){
 const xx=x*512/size,yy=y*512/size;
 const j=(xx>=140&&xx<=177&&yy>=145&&yy<=310)||(yy>=310&&yy<=356&&xx>=104&&xx<=177)||(xx>=104&&xx<=141&&yy>=280&&yy<=340);
 const c= Math.hypot(xx-315,yy-256)>=78&&Math.hypot(xx-315,yy-256)<=118&&!(xx>315&&Math.abs(yy-256)<(xx-315)*0.85);
 const dot=Math.hypot(xx-410,yy-344)<=22;
 const i=y*(size*3+1)+1+x*3;const col=dot?[212,157,67]:(j||c?[247,246,241]:[19,38,30]);b[i]=col[0];b[i+1]=col[1];b[i+2]=col[2];
 }
 const h=Buffer.alloc(13);h.writeUInt32BE(size);h.writeUInt32BE(size,4);h[8]=8;h[9]=2;
 writeFileSync(base+'icon-'+size+'.png',Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(b)),chunk('IEND',Buffer.alloc(0))]));
}
console.log('JC Manager : icônes du manifeste unifié.');
