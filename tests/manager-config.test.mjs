import test from 'node:test';
import assert from 'node:assert/strict';
import {managerConfig} from '../src/manager/config.ts';

test('Manager fermé par défaut, origine exacte et clés publiques uniquement', () => {
  assert.equal(managerConfig(),null);
  const origin = 'https://example.supabase.co';
  const key = 'sb_publishable_test';
  assert.deepEqual(managerConfig(origin+'/',key),{url:origin,key});
  for (const url of [origin+'/auth',origin+'?q=1','http://example.org','https://user@example.org']) {
    assert.throws(()=>managerConfig(url,key));
  }
  assert.throws(()=>managerConfig(origin,'sb_secret_test'));
  assert.throws(()=>managerConfig(origin));
});
