import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerMergePlan,
  customerMergeError,
  pickRecommendedPrimaryCustomer,
} from '../src/projects/manager/domain/customerMerge.ts';

const MEMBERS = [
  {
    id: 'cust-a',
    name: 'Aminata Ouédraogo',
    phone: '+226 70 12 45 89',
    createdAt: '2026-08-01T09:00:00Z',
    activeSubscriptions: 2,
    totalCurrentSubscriptions: 2,
  },
  {
    id: 'cust-b',
    name: 'Aminata Ouedraogo',
    phone: '+226 70 12 45 89',
    createdAt: '2026-11-10T12:00:00Z',
    activeSubscriptions: 1,
    totalCurrentSubscriptions: 1,
  },
];

test('pickRecommendedPrimaryCustomer favors more active subscriptions then valid phone', () => {
  const recommended = pickRecommendedPrimaryCustomer([MEMBERS[1], MEMBERS[0]]);
  assert.equal(recommended?.id, 'cust-a');

  const phoneTie = pickRecommendedPrimaryCustomer([
    { id: 'c1', name: 'Test A', phone: '', createdAt: '2026-01-01T00:00:00Z', activeSubscriptions: 0, totalCurrentSubscriptions: 0 },
    { id: 'c2', name: 'Test B', phone: '+22670112233', createdAt: '2026-02-01T00:00:00Z', activeSubscriptions: 0, totalCurrentSubscriptions: 0 },
  ]);
  assert.equal(phoneTie?.id, 'c2');
});

test('buildCustomerMergePlan counts transferred subscriptions and inherits missing phone', () => {
  const plan = buildCustomerMergePlan(MEMBERS[0], MEMBERS);
  assert.ok(plan);
  assert.deepEqual(plan.duplicateIds, ['cust-b']);
  assert.equal(plan.subscriptionsToMove, 1);
  assert.equal(plan.phoneInherited, false);
  assert.equal(plan.resolvedPhone, '+226 70 12 45 89');

  const inheritPlan = buildCustomerMergePlan(
    { ...MEMBERS[0], phone: '' },
    [{ ...MEMBERS[0], phone: '' }, MEMBERS[1]]
  );
  assert.ok(inheritPlan);
  assert.equal(inheritPlan.phoneInherited, true);
  assert.equal(inheritPlan.resolvedPhone, '+226 70 12 45 89');
  assert.match(inheritPlan.message, /repris/);
});

test('customerMergeError returns explicit guidance for undeployed SQL RPC and permission errors', () => {
  assert.match(customerMergeError('42501'), /propriétaire/i);
  assert.match(customerMergeError('42883'), /manager-v2-customer-merge\.candidate\.sql/);
});

test('a merge requires compatible phones and explains the archive and transfer', () => {
  const other = { ...MEMBERS[1], phone: '+22674000000' };
  assert.equal(buildCustomerMergePlan(MEMBERS[0], [MEMBERS[0], other]), null);
  assert.match(customerMergeError('JC002'), /numéros/);
  assert.match(customerMergeError('23503'), /historique protégé/);
  const plan = buildCustomerMergePlan(MEMBERS[0], [MEMBERS[0], { ...MEMBERS[1], phone: '+22670124589' }]);
  assert.match(plan.message, /archiver/);
  assert.match(plan.message, /commandes/);
});
