import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMonthlyRenewalsCalendar,
  shiftYearMonth,
} from '../src/projects/subscriptions/domain/renewalsCalendar.ts';
import {
  auditCustomers,
  isValidInternationalPhone,
  normalizeAuditNameTokens,
  normalizeAuditPhone,
} from '../src/projects/manager/domain/customerAudit.ts';
import {
  normalizeCustomerPhoneInput,
  validateCustomerEdit,
} from '../src/projects/manager/domain/customerEdit.ts';

test('renewalsCalendar shifts months across year boundaries cleanly', () => {
  assert.deepEqual(shiftYearMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftYearMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftYearMonth(2026, 5, 1), { year: 2026, month: 6 });
});

test('renewalsCalendar groups monthly renewals, computes peak day and next 7 days, and ignores archived/cancelled', () => {
  const products = [{ id: 'netflix', name: 'Netflix' }];
  const prices = [{ product_id: 'netflix', duration: '1 mois', unit_price: 2500, months: 1 }];
  const subs = [
    {
      id: 'sub-1',
      customer_id: 'c1',
      customer_name: 'Aminata',
      phone: '+22670000001',
      status: 'due_soon',
      state: 'active',
      ends_on: '2026-05-12',
      latest_ends_on: '2026-05-12',
      product_id: 'netflix',
      formula_label: '1 mois',
      displayed_formula_label: 'Netflix — 1 mois',
      historical_label: 'Netflix — 1 mois',
      catalogue_price: 2500,
      latest_catalogue_price: 2500,
    },
    {
      id: 'sub-2',
      customer_id: 'c2',
      customer_name: 'Moussa',
      phone: '+22670000002',
      status: 'active',
      state: 'active',
      ends_on: '2026-05-12',
      latest_ends_on: '2026-05-12',
      product_id: 'netflix',
      formula_label: '1 mois',
      displayed_formula_label: 'Netflix — 1 mois',
      historical_label: 'Netflix — 1 mois',
      catalogue_price: null,
      latest_catalogue_price: null,
    },
    {
      id: 'sub-3',
      customer_id: 'c1',
      customer_name: 'Aminata',
      phone: '+22670000001',
      status: 'active',
      state: 'active',
      ends_on: '2026-05-25',
      latest_ends_on: '2026-05-25',
      product_id: 'netflix',
      formula_label: '1 mois',
      displayed_formula_label: 'Netflix — 1 mois',
      historical_label: 'Netflix — 1 mois',
      catalogue_price: 2500,
      latest_catalogue_price: 2500,
    },
    {
      id: 'sub-archived',
      customer_id: 'c3',
      customer_name: 'Ancien',
      phone: '+22670000003',
      status: 'archived',
      state: 'archived',
      ends_on: '2026-05-12',
      latest_ends_on: '2026-05-12',
      product_id: 'netflix',
      formula_label: '1 mois',
      displayed_formula_label: 'Netflix — 1 mois',
      historical_label: 'Netflix — 1 mois',
      catalogue_price: 2500,
      latest_catalogue_price: 2500,
    },
  ];

  const cal = buildMonthlyRenewalsCalendar(subs, 2026, 5, products, prices, '2026-05-10');
  assert.ok(cal.cells.length === 35 || cal.cells.length === 42);
  assert.equal(cal.monthCount, 3);
  assert.equal(cal.monthUniqueCustomers, 2);
  assert.equal(cal.monthRenewalValueXof, 7500);
  assert.equal(cal.peakDay?.iso, '2026-05-12');
  assert.equal(cal.peakDay?.count, 2);
  assert.equal(cal.peakDay?.totalValueXof, 5000);
  assert.equal(cal.next7DaysCount, 2);
  assert.equal(cal.next7DaysValueXof, 5000);
});

test('customerAudit normalizes phone/name and flags duplicate phones, reordered names, missing phones, and duplicate active offers', () => {
  assert.equal(normalizeAuditPhone('+226 70 11 22 33'), '+22670112233');
  assert.equal(isValidInternationalPhone('+226 70 11 22 33'), true);
  assert.equal(isValidInternationalPhone('70112233'), false);
  assert.equal(
    normalizeAuditNameTokens('Ouédraogo  Aminata'),
    normalizeAuditNameTokens('Aminata Ouedraogo')
  );

  const customers = [
    { id: 'c1', name: 'Ouédraogo Aminata', phone: '+226 70 11 22 33', archived_at: null },
    { id: 'c2', name: 'Aminata Ouedraogo', phone: '+22670112233', archived_at: null },
    { id: 'c3', name: 'Kaboré Issa', phone: '', archived_at: null },
    { id: 'c4', name: 'Traoré Paul', phone: '+22670998877', archived_at: null },
    { id: 'c5', name: 'Archivé Client', phone: '+22670112233', archived_at: '2026-01-01T00:00:00Z' },
  ];

  const subs = [
    {
      id: 's1',
      customer_id: 'c1',
      customer_name: 'Ouédraogo Aminata',
      status: 'active',
      state: 'active',
      historical_label: 'Netflix — 1 mois',
    },
    {
      id: 's2',
      customer_id: 'c4',
      customer_name: 'Traoré Paul',
      status: 'active',
      state: 'active',
      historical_label: 'Canva Pro — 1 mois',
    },
    {
      id: 's3',
      customer_id: 'c4',
      customer_name: 'Traoré Paul',
      status: 'due_soon',
      state: 'active',
      historical_label: 'Canva Pro — 1 mois',
    },
    {
      id: 's4-archived',
      customer_id: 'c1',
      customer_name: 'Ouédraogo Aminata',
      status: 'archived',
      state: 'archived',
      historical_label: 'Netflix — 1 mois',
    },
  ];

  const report = auditCustomers(customers, subs);
  assert.equal(report.totalActiveCustomers, 4);
  assert.equal(report.duplicateGroups.length, 1);
  assert.equal(report.duplicateGroups[0].reason, 'same_phone');
  assert.equal(report.duplicateGroups[0].customers.length, 2);
  assert.equal(report.duplicateGroups[0].customers[0].activeSubscriptions, 1);
  assert.equal(report.missingPhoneCustomers.length, 1);
  assert.equal(report.missingPhoneCustomers[0].id, 'c3');
  assert.equal(report.duplicateClientOffers.length, 1);
  assert.equal(report.duplicateClientOffers[0].customerId, 'c4');
  assert.equal(report.duplicateClientOffers[0].count, 2);
});

test('customerEdit normalizes international phones and validates name and phone cleanly', () => {
  assert.equal(normalizeCustomerPhoneInput(' +226 70-12-34-56 '), '+22670123456');
  assert.equal(normalizeCustomerPhoneInput('00226 70 12 34 56'), '+22670123456');
  assert.equal(normalizeCustomerPhoneInput('   '), '');

  assert.deepEqual(validateCustomerEdit('  Ouédraogo   Aminata ', '+226 70 12 34 56'), {
    ok: true,
    name: 'Ouédraogo Aminata',
    phone: '+22670123456',
  });
  assert.deepEqual(validateCustomerEdit('Kaboré Issa', ''), {
    ok: true,
    name: 'Kaboré Issa',
    phone: '',
  });
  assert.equal(validateCustomerEdit('   ', '+22670123456').ok, false);
  assert.equal(validateCustomerEdit('Kaboré\x00Issa', '+22670123456').ok, false);
  assert.equal(validateCustomerEdit('Kaboré\x1bIssa', '+22670123456').ok, false);
  assert.equal(validateCustomerEdit('Kaboré Issa', '70123456').ok, false);
});
