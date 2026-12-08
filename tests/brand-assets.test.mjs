import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {brandAssetPaths} from '../src/config/brandAssets.ts';
const hashes={
  "moov": "81cf6661ff35f999d6247007cffb765fd8de698b88585161167135089057349d",
  "orange": "788d2b7c7cc984ccc8f0f164d0f1ff6268102d2f2fcfaa064b5904b0e2ac5032",
  "wave": "a8e64cf4c02d03442e8f87d5b3c0742122186e9d8226b4f2e62745f4edebdccc",
  "mtn": "ae25328c64336e24b0016597cf44d48d21265551464fa777fbfdd4ce79f00572"
};
test('dix images de marques locales référencées et PNG intacts',()=>{
 assert.equal(Object.keys(brandAssetPaths).length,10);
 for(const [key,path] of Object.entries(brandAssetPaths)){
  assert.ok(path.startsWith('/brands/'));
  const data=readFileSync(new URL('../Public'+path,import.meta.url));
  if(hashes[key])assert.equal(createHash('sha256').update(data).digest('hex'),hashes[key]);
  else assert.match(data.toString('utf8'),/<svg\b/);
 }
});
