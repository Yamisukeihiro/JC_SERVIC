import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readClientListPrefs,
  readMailListPrefs,
  readSubscriptionListPrefs,
  writeClientListPrefs,
  writeMailListPrefs,
  writeSubscriptionListPrefs,
} from '../src/projects/manager/domain/managerPreferences.ts';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

test('managerPreferences falls back safely on empty, corrupted, or throwing storage', () => {
  const empty = memoryStorage();
  assert.deepEqual(readSubscriptionListPrefs(empty), {
    sortKey: 'start_desc',
    status: 'all',
    serviceFilter: '',
    viewMode: 'list',
  });
  assert.deepEqual(readMailListPrefs(empty), {
    sortKey: 'recent',
    filter: 'all',
  });
  assert.deepEqual(readClientListPrefs(empty), {
    clientSort: 'recent',
    searchField: 'name',
    clientSegment: 'all',
  });

  const broken = {
    getItem: () => '{not-valid-json',
    setItem: () => {
      throw new Error('QuotaExceeded');
    },
  };
  assert.equal(readSubscriptionListPrefs(broken).sortKey, 'start_desc');
  assert.doesNotThrow(() => writeSubscriptionListPrefs({ sortKey: 'name_asc' }, broken));
});

test('managerPreferences persists and validates Abonnements, Mails, and Clients filters and sorts', () => {
  const store = memoryStorage();

  writeSubscriptionListPrefs(
    {
      sortKey: 'name_asc',
      status: 'active',
      serviceFilter: '  Netflix  ',
      viewMode: 'calendar',
    },
    store
  );
  assert.deepEqual(readSubscriptionListPrefs(store), {
    sortKey: 'name_asc',
    status: 'active',
    serviceFilter: 'Netflix',
    viewMode: 'calendar',
  });

  // Never persist trash or archived as the saved landing status
  writeSubscriptionListPrefs({ status: 'trash' }, store);
  assert.equal(readSubscriptionListPrefs(store).status, 'active');

  writeMailListPrefs({ sortKey: 'seats_desc', filter: 'available' }, store);
  assert.deepEqual(readMailListPrefs(store), {
    sortKey: 'seats_desc',
    filter: 'available',
  });

  // Never persist retired as the saved landing filter
  writeMailListPrefs({ filter: 'retired' }, store);
  assert.equal(readMailListPrefs(store).filter, 'available');

  writeClientListPrefs(
    { clientSort: 'name_desc', searchField: 'phone', clientSegment: 'with_active' },
    store
  );
  assert.deepEqual(readClientListPrefs(store), {
    clientSort: 'name_desc',
    searchField: 'phone',
    clientSegment: 'with_active',
  });
});
