import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('JC Manager conserve son identité et actualise uniquement les URL des icônes modifiées', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'jc-manager-pwa-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'dist/manager');
  cpSync('Public/manager', dir, { recursive: true });
  const readManifest = () => JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8'));
  const generate = () => {
    execFileSync(process.execPath, [resolve('scripts/generate-manager-pwa.mjs')], { cwd });
    return readManifest();
  };

  const source = readManifest();
  const first = generate();
  assert.equal(first.id, '/manager/');
  assert.equal(first.start_url, '/manager/');
  assert.equal(first.scope, '/manager/');
  const unversioned = structuredClone(first);
  for (const icon of unversioned.icons) {
    assert.match(icon.src, /\?v=[0-9a-f]{16}$/);
    icon.src = icon.src.split('?')[0];
    const bytes = readFileSync(join(cwd, 'dist', icon.src));
    if (icon.type === 'image/png') {
      assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
      assert.equal(bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20), icon.sizes);
    }
  }
  assert.deepEqual(unversioned, source);
  assert.deepEqual(generate(), first);

  appendFileSync(join(dir, 'icon.svg'), '\n<!-- nouvelle révision -->\n');
  const next = generate();
  const changed = next.icons.filter((icon, i) => icon.src !== first.icons[i].src);
  assert.deepEqual(changed.map(icon => icon.type), ['image/svg+xml']);
});
