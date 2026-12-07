import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const path = new URL('../package-lock.json', import.meta.url);
const lock = JSON.parse(readFileSync(path,'utf8'));
const entry = lock.packages['node_modules/simple-icons'];
const version = '16.36.0';
const expectedTar = `https://registry.npmjs.org/simple-icons/-/simple-icons-${version}.tgz`;
if (entry?.version !== version || entry.resolved !== expectedTar) throw new Error('Entrée simple-icons inattendue.');
if (!entry.integrity) {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error('Exécutez npm run lock:complete.');
  const meta = JSON.parse(execFileSync(process.execPath, [cli, 'view', `simple-icons@${version}`, 'version', 'dist', 'dependencies', 'optionalDependencies', 'peerDependencies', '--json', '--registry=https://registry.npmjs.org/'], {encoding:'utf8',timeout:90000}));
  if (meta.version !== version || meta.dist?.tarball !== expectedTar || !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(meta.dist?.integrity ?? '')) throw new Error('Métadonnées npm inattendues.');
  if (['dependencies','optionalDependencies','peerDependencies'].some(key => Object.keys(meta[key] ?? {}).length)) throw new Error('Dépendances supplémentaires détectées.');
  entry.integrity = meta.dist.integrity;
  writeFileSync(path, JSON.stringify(lock,null,2)+'\n');
}
console.log('simple-icons integrity: ' + entry.integrity);
