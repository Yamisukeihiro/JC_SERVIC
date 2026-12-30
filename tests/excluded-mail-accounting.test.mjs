import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearExcludedMailKeys,
  formatMonthlyStatsSummary,
  isMailAccountExcluded,
  mailAccountingKey,
  readExcludedMailKeys,
  sliceChartWindow,
  toggleExcludedMailKey,
  writeExcludedMailKeys,
} from '../src/projects/subscriptions/domain/excludedMailAccounting.ts';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test('mailAccountingKey normalizes email case, whitespace, accents, and formula duration suffixes', () => {
  const accountKey = mailAccountingKey('  Netflix.Famille1@Gmail.com ', 'Netflix 4K Ultra HD');
  const subKey = mailAccountingKey('netflix.famille1@gmail.com', 'Netflix 4K Ultra HD — 3 mois');
  assert.equal(accountKey, subKey);
  assert.equal(accountKey, 'netflix.famille1@gmail.com::netflix 4k ultra hd');

  // Same email on a different service stays isolated
  const otherServiceKey = mailAccountingKey('netflix.famille1@gmail.com', 'Spotify Premium — 1 mois');
  assert.notEqual(accountKey, otherServiceKey);

  // Empty email produces empty key
  assert.equal(mailAccountingKey('   ', 'Netflix 4K'), '');
});

test('read/write/toggle/clear excluded mail keys handle storage safely', () => {
  const storage = makeMemoryStorage();
  assert.equal(readExcludedMailKeys(storage).size, 0);

  const keyA = mailAccountingKey('a@jc.ci', 'Netflix 4K');
  const keyB = mailAccountingKey('b@jc.ci', 'Canva Pro');

  const afterAddA = toggleExcludedMailKey(keyA, storage);
  assert.equal(afterAddA.has(keyA), true);
  assert.equal(isMailAccountExcluded('A@JC.CI', 'Netflix 4K — 1 mois', afterAddA), true);
  assert.equal(isMailAccountExcluded('b@jc.ci', 'Canva Pro', afterAddA), false);

  const afterAddB = toggleExcludedMailKey(keyB, storage);
  assert.equal(afterAddB.size, 2);

  // Toggling keyA again removes it
  const afterRemoveA = toggleExcludedMailKey(keyA, storage);
  assert.equal(afterRemoveA.has(keyA), false);
  assert.equal(afterRemoveA.has(keyB), true);

  // Clear removes all
  const afterClear = clearExcludedMailKeys(storage);
  assert.equal(afterClear.size, 0);

  // Corrupted JSON falls back cleanly
  storage.setItem('jc.manager.excluded_mail_accounting.v1', '{broken json');
  assert.equal(readExcludedMailKeys(storage).size, 0);

  // Throwing storage does not crash
  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(readExcludedMailKeys(throwingStorage).size, 0);
  const written = writeExcludedMailKeys([keyA], throwingStorage);
  assert.equal(written.has(keyA), true);
});

test('sliceChartWindow anchors 6-month window cleanly around selectedId and preserves 12-month series', () => {
  const items = Array.from({ length: 12 }, (_, idx) => ({
    month: `2026-${String(idx + 1).padStart(2, '0')}`,
    value: idx + 1,
  }));

  // 12m returns full year
  assert.equal(sliceChartWindow(items, '2026-12', 12).length, 12);

  // Selected December -> Jul..Dec
  const decWindow = sliceChartWindow(items, '2026-12', 6);
  assert.deepEqual(
    decWindow.map((i) => i.month),
    ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  );

  // Selected August -> Mar..Aug
  const augWindow = sliceChartWindow(items, '2026-08', 6);
  assert.deepEqual(
    augWindow.map((i) => i.month),
    ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']
  );

  // Selected February (earlier than 6th month) -> Jan..Jun
  const febWindow = sliceChartWindow(items, '2026-02', 6);
  assert.deepEqual(
    febWindow.map((i) => i.month),
    ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']
  );
});

test('formatMonthlyStatsSummary generates clean WhatsApp-ready French summary', () => {
  const text = formatMonthlyStatsSummary({
    monthLabel: 'décembre',
    year: 2026,
    serviceFilter: 'Netflix 4K Ultra HD',
    salesXof: 45000,
    startedCount: 9,
    supplierCostXof: 12000,
    hasSupplierCost: true,
    netMarginXof: 33000,
    marginPercent: 73.3,
    customers: 18,
    newCustomers: 5,
    renewedCustomers: 13,
    renewalRate: 72.2,
    topService: {
      service: 'Netflix 4K Ultra HD',
      activeCount: 15,
      monthlyProfitXof: 28000,
    },
    excludedMailCount: 2,
  });

  assert.match(text, /Bilan Décembre 2026 · Netflix 4K Ultra HD/);
  assert.match(text, /Ventes : 45 000 FCFA \(9 ab\. démarrés\)/);
  assert.match(text, /Coût fournisseurs \/ mois : 12 000 FCFA/);
  assert.match(text, /Bénéfice net : \+33 000 FCFA \(73 % de marge\)/);
  assert.match(text, /Clients : 18 \(5 nouv\., 13 renouv\. · 72 % renouv\.\)/);
  assert.match(text, /Top service : Netflix 4K Ultra HD \(15 actifs · \+28 000 FCFA\/mois\)/);
  assert.match(text, /2 mails exclus des calculs/);
});

test('computeAccountProfitability excludes both revenue and supplier cost of excluded mail accounts', async () => {
  const { computeAccountProfitability } = await import(
    '../src/projects/subscriptions/domain/accountProfitability.ts'
  );

  const accounts = [
    {
      key: 'netflix::a@jc.ci',
      email: 'a@jc.ci',
      serviceFamily: 'Netflix 4K Ultra HD',
      status: 'active',
      committedCount: 2,
      occupiedCount: 2,
      reservedCount: 0,
      capacity: 5,
      occupancyPercent: 40,
      monthlyCostXof: 5000,
      isReserveEmpty: false,
      members: [
        {
          id: 's1',
          displayed_formula_label: 'Netflix 4K Ultra HD — 1 mois',
          catalogue_price: 3000,
        },
        {
          id: 's2',
          displayed_formula_label: 'Netflix 4K Ultra HD — 1 mois',
          catalogue_price: 3000,
        },
      ],
    },
    {
      key: 'canva::b@jc.ci',
      email: 'b@jc.ci',
      serviceFamily: 'Canva Pro',
      status: 'active',
      committedCount: 1,
      occupiedCount: 1,
      reservedCount: 0,
      capacity: 5,
      occupancyPercent: 20,
      monthlyCostXof: 2000,
      isReserveEmpty: false,
      members: [
        {
          id: 's3',
          displayed_formula_label: 'Canva Pro — 1 mois',
          catalogue_price: 4000,
        },
      ],
    },
  ];

  const full = computeAccountProfitability(accounts, [], null);
  assert.equal(full.totalMonthlyRevenueXof, 10000);
  assert.equal(full.totalMonthlyCostXof, 7000);
  assert.equal(full.totalNetMarginXof, 3000);
  assert.equal(full.excludedAccountCount, 0);

  const excludedKeys = new Set([mailAccountingKey('A@JC.CI', 'Netflix 4K Ultra HD')]);
  const filtered = computeAccountProfitability(accounts, [], null, excludedKeys);
  assert.equal(filtered.totalMonthlyRevenueXof, 4000);
  assert.equal(filtered.totalMonthlyCostXof, 2000);
  assert.equal(filtered.totalNetMarginXof, 2000);
  assert.equal(filtered.excludedAccountCount, 1);
  assert.equal(filtered.byService.length, 1);
  assert.equal(filtered.byService[0].serviceFamily, 'Canva Pro');
  assert.equal(filtered.byAccount.get('netflix::a@jc.ci')?.excludedFromAccounting, true);
  assert.equal(filtered.byAccount.get('canva::b@jc.ci')?.excludedFromAccounting, false);
});

