import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSharedAccountsSummary } from '../src/projects/subscriptions/domain/sharedAccounts.ts';
import {
  buildAccountMigrationPlan,
  buildMigrationBulkDigest,
  buildMigrationClientMessage,
  buildMigrationWhatsAppLink,
  emailRegistryError,
  findMigrationTargets,
  mergeRegistryWithSharedGroups,
  toSuggestibleAccountGroups,
  validateManagedEmailInput,
} from '../src/projects/subscriptions/domain/emailRegistry.ts';

const TODAY = '2026-12-29';

const SAMPLE_ROWS = [
  {
    id: 'sub-1',
    customer_id: 'c-1',
    customer_name: 'Aminata Ouédraogo',
    phone: '+226 70 12 45 89',
    historical_label: 'ChatGPT Plus',
    status: 'active',
    starts_on: '2026-12-20',
    ends_on: '2027-01-20',
    assigned_email: 'chatgpt.old@jcservices.bf',
    capacity: 4,
    supplier_expires_on: '2027-01-02',
  },
  {
    id: 'sub-2',
    customer_id: 'c-2',
    customer_name: 'Fatimata Sawadogo',
    phone: '+226 78 21 63 50',
    historical_label: 'ChatGPT Plus',
    status: 'due_soon',
    starts_on: '2026-11-30',
    ends_on: '2026-12-30',
    assigned_email: 'chatgpt.old@jcservices.bf',
    capacity: 4,
    supplier_expires_on: '2027-01-02',
  },
];

const SAMPLE_REGISTRY = [
  {
    id: 'mail-1',
    email: 'chatgpt.old@jcservices.bf',
    service_family: 'ChatGPT Plus',
    capacity: 4,
    supplier_expires_on: '2027-01-02',
    monthly_cost_xof: 12000,
    status: 'replace',
    notes: 'Expire dans 4 jours',
  },
  {
    id: 'mail-2',
    email: 'chatgpt.reserve@jcservices.bf',
    service_family: 'ChatGPT Plus',
    capacity: 5,
    supplier_expires_on: '2027-03-01',
    monthly_cost_xof: 12000,
    status: 'reserve',
    notes: 'Compte neuf prêt en stock',
  },
  {
    id: 'mail-3',
    email: 'netflix.retired@jcservices.bf',
    service_family: 'Netflix 4K Ultra HD',
    capacity: 5,
    supplier_expires_on: '2026-11-01',
    monthly_cost_xof: 8000,
    status: 'retired',
    notes: 'Ancien compte clôturé',
  },
];

test('validateManagedEmailInput validates email, capacity, cost and normalizes values', () => {
  const valid = validateManagedEmailInput({
    email: '  Netflix.Stock@JCServices.bf ',
    service_family: ' Netflix 4K Ultra HD ',
    capacity: 5,
    supplier_expires_on: '2027-03-15',
    monthly_cost_xof: 9500,
    status: 'reserve',
    notes: 'Prêt pour nouveaux clients',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.email, 'netflix.stock@jcservices.bf');
    assert.equal(valid.value.service_family, 'Netflix 4K Ultra HD');
    assert.equal(valid.value.monthly_cost_xof, 9500);
  }

  const badEmail = validateManagedEmailInput({
    email: 'pas-un-mail',
    service_family: 'Netflix',
    capacity: 5,
    supplier_expires_on: null,
    monthly_cost_xof: null,
    status: 'active',
    notes: '',
  });
  assert.equal(badEmail.ok, false);

  const badCap = validateManagedEmailInput({
    email: 'ok@jc.bf',
    service_family: 'Netflix',
    capacity: 0,
    supplier_expires_on: null,
    monthly_cost_xof: null,
    status: 'active',
    notes: '',
  });
  assert.equal(badCap.ok, false);
});

test('mergeRegistryWithSharedGroups merges live seats and exposes empty reserve accounts', () => {
  const summary = buildSharedAccountsSummary(SAMPLE_ROWS, {}, TODAY);
  const inventory = mergeRegistryWithSharedGroups(summary, SAMPLE_REGISTRY, TODAY);

  assert.equal(inventory.totalAccounts, 2);
  assert.equal(inventory.retiredAccounts, 1);
  assert.equal(inventory.reserveAccounts, 1);
  assert.equal(inventory.replaceAccounts, 1);
  assert.equal(inventory.totalMonthlyCostXof, 24000);

  const reserve = inventory.accounts.find((a) => a.email === 'chatgpt.reserve@jcservices.bf');
  assert.ok(reserve);
  assert.equal(reserve.committedCount, 0);
  assert.equal(reserve.availableSeats, 5);
  assert.equal(reserve.isReserveEmpty, true);

  const suggestible = toSuggestibleAccountGroups(inventory.accounts);
  assert.equal(suggestible.length, 1);
  assert.equal(suggestible[0].email, 'chatgpt.reserve@jcservices.bf');
});

test('findMigrationTargets and buildAccountMigrationPlan prepare 1-click migration and client messages', () => {
  const summary = buildSharedAccountsSummary(SAMPLE_ROWS, {}, TODAY);
  const inventory = mergeRegistryWithSharedGroups(summary, SAMPLE_REGISTRY, TODAY);
  const source = inventory.accounts.find((a) => a.email === 'chatgpt.old@jcservices.bf');
  assert.ok(source);

  const targets = findMigrationTargets(source, inventory.accounts);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].email, 'chatgpt.reserve@jcservices.bf');

  const plan = buildAccountMigrationPlan(source, targets[0].email, {
    markOldStatus: 'retired',
    targetAccount: targets[0],
  });
  assert.ok(plan);
  assert.equal(plan.affectedCount, 2);
  assert.equal(plan.willExceedCapacity, false);
  assert.deepEqual([...plan.subscriptionIds].sort(), ['sub-1', 'sub-2']);
  assert.match(plan.message, /chatgpt\.reserve@jcservices\.bf/);

  const aminata = source.members.find((m) => m.id === 'sub-1');
  assert.ok(aminata);
  const msg = buildMigrationClientMessage(aminata, targets[0].email);
  assert.match(msg, /Aminata Ouédraogo/);
  assert.match(msg, /chatgpt\.reserve@jcservices\.bf/);

  const wa = buildMigrationWhatsAppLink(
    aminata.phone,
    aminata.customer_name,
    aminata.historical_label,
    targets[0].email
  );
  assert.ok(wa?.startsWith('https://wa.me/22670124589?text='));

  const digest = buildMigrationBulkDigest(source.members, targets[0].email);
  assert.match(digest, /Aminata Ouédraogo/);
  assert.match(digest, /Fatimata Sawadogo/);
});

test('emailRegistryError maps undeployed SQL and in-use account constraints cleanly', () => {
  assert.match(emailRegistryError('JC001'), /Migrez-les/i);
  assert.match(emailRegistryError('42883'), /manager-v2-email-registry\.candidate\.sql/);
});

test('one address can serve different products without sharing status, seats or costs', () => {
  const netflix = { ...SAMPLE_ROWS[0], id: 'netflix', historical_label: 'Netflix', capacity: 3 };
  const summary = buildSharedAccountsSummary([...SAMPLE_ROWS, netflix], {}, TODAY);
  for (const account_key of [undefined, SAMPLE_REGISTRY[0].email + '::chatgpt plus']) {
    const inventory = mergeRegistryWithSharedGroups(summary, [{ ...SAMPLE_REGISTRY[0], account_key }], TODAY);
    assert.equal(inventory.totalMonthlyCostXof, 12000);
    const other = inventory.accounts.find((a) => a.serviceFamily === 'Netflix');
    assert.equal(other.registryId, null);
    assert.equal(other.availableSeats, 2);
    assert.equal(other.status, 'active');
    assert.equal(inventory.totalAvailableSeats, 2);
  }
});

test('interrupted, expired and retired accounts cannot receive a transfer', () => {
  const summary = buildSharedAccountsSummary(SAMPLE_ROWS, {}, TODAY);
  for (const state of [{ interrupted: true }, { supplier_expires_on: TODAY }, { status: 'retired' }]) {
    const inventory = mergeRegistryWithSharedGroups(summary, [SAMPLE_REGISTRY[0], { ...SAMPLE_REGISTRY[1], ...state }], TODAY);
    const source = inventory.accounts.find((a) => a.committedCount > 0);
    assert.equal(inventory.totalAvailableSeats, 0);
    assert.equal(inventory.reserveAccounts, 0);
    assert.deepEqual(findMigrationTargets(source, inventory.accounts), []);
    assert.deepEqual(toSuggestibleAccountGroups(inventory.accounts), []);
  }
  const inventory = mergeRegistryWithSharedGroups(summary, [SAMPLE_REGISTRY[0], { ...SAMPLE_REGISTRY[1], capacity: 1 }], TODAY);
  const source = inventory.accounts.find((a) => a.committedCount > 0);
  const targetAccount = inventory.accounts.find((a) => a.committedCount === 0);
  assert.equal(buildAccountMigrationPlan(source, targetAccount.email, { targetAccount }).willExceedCapacity, true);
  assert.match(emailRegistryError('JC005'), /places/);
});
