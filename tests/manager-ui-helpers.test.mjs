import test from 'node:test';
import { customerPhoneValue, customerSearchTerm, validateCustomerEdit } from '../src/projects/manager/domain/customerEdit.ts';
import assert from 'node:assert/strict';
import {
  financePeriodRange,
  sanitizeInternationalPhone,
  clientWhatsAppLink,
  subscriptionWhatsAppLink,
  orderNeedsAction,
  summarizeExpenseShare,
} from '../src/projects/manager/domain/phase4Helpers.ts';
import { validPeriod } from '../src/projects/finance/domain/finance.ts';

test('financePeriodRange produces valid <=366d intervals for all presets', () => {
  const today = '2026-12-11';
  assert.deepEqual(financePeriodRange('month', today), { from: '2026-12-01', to: '2026-12-11' });
  assert.deepEqual(financePeriodRange('30d', today), { from: '2026-11-12', to: '2026-12-11' });
  assert.deepEqual(financePeriodRange('quarter', today), { from: '2026-09-13', to: '2026-12-11' });
  assert.deepEqual(financePeriodRange('year', today), { from: '2025-12-12', to: '2026-12-11' });

  for (const preset of ['month', '30d', 'quarter', 'year']) {
    const r = financePeriodRange(preset, today);
    assert.equal(validPeriod(r.from, r.to, today), true, `Preset ${preset} must satisfy validPeriod`);
  }

  assert.throws(() => financePeriodRange('month', '2026-02-30'));
});

test('Numéros internationaux espacés, collés ou issus du carnet de contacts', () => {
  for (const raw of ['+22670000000', ' +226 70 00 00 00 ', '+226\u00a070  00\u202f00\u200900', '00 226 70 00 00 00']) {
    assert.equal(customerPhoneValue(raw, true), '+22670000000');
    assert.equal(customerPhoneValue(raw), '+22670000000');
    assert.equal(customerSearchTerm(raw), '+22670000000');
    assert.deepEqual(validateCustomerEdit('Awa Test', raw), {ok:true, name:'Awa Test', phone:'+22670000000'});
    assert.equal(clientWhatsAppLink(customerPhoneValue(raw)), 'https://wa.me/22670000000');
  }
  assert.equal(customerSearchTerm('70 00 00 00'), '70000000');
  assert.equal(customerSearchTerm('Awa Test'), 'Awa Test');
  assert.equal(customerSearchTerm('Netflix 3 mois'), 'Netflix 3 mois');
  assert.equal(customerPhoneValue('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(customerPhoneValue('+1 23 45 67 89 01 23 45'), '+123456789012345');
});

test('Téléphone vide selon le formulaire et rejet des valeurs invalides sans troncature', () => {
  assert.equal(customerPhoneValue('   '), '');
  assert.equal(customerPhoneValue('   ',true), null);
  for (const raw of ['++226 70 00 00 00','+0 12 34 56 78','+226 70','+226 70 xx 00 00','+123 45 67 89 01 23 45 6','---']) {
    assert.equal(customerPhoneValue(raw), null);
    assert.equal(validateCustomerEdit('Awa Test', raw).ok, false);
  }
});

test('WhatsApp links enforce E.164 international phone numbers and omit secrets', () => {
  assert.equal(sanitizeInternationalPhone('+226 70 00 00 16'), '+22670000016');
  assert.equal(sanitizeInternationalPhone('70000016'), null);
  assert.equal(sanitizeInternationalPhone('+0123456789'), null);
  assert.equal(clientWhatsAppLink('+226 70 00 00 16'), 'https://wa.me/22670000016');
  assert.equal(clientWhatsAppLink('invalid'), null);

  const link = subscriptionWhatsAppLink('+22670000016', 'Aminata', 'Netflix 1 Mois', '2026-12-15');
  assert.ok(link);
  const url = new URL(link);
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/22670000016');
  assert.match(url.searchParams.get('text') ?? '', /Aminata/);
  assert.match(url.searchParams.get('text') ?? '', /Netflix 1 Mois/);
  assert.match(url.searchParams.get('text') ?? '', /2026-12-15/);
});

test('orderNeedsAction flags only pending and confirmed orders', () => {
  assert.equal(orderNeedsAction('pending'), true);
  assert.equal(orderNeedsAction('confirmed'), true);
  assert.equal(orderNeedsAction('fulfilled'), false);
  assert.equal(orderNeedsAction('cancelled'), false);
});

test('summarizeExpenseShare returns bounded percentage or null on zero total', () => {
  assert.equal(summarizeExpenseShare(25000, 100000), 25);
  assert.equal(summarizeExpenseShare(0, 100000), 0);
  assert.equal(summarizeExpenseShare(5000, 0), null);
  assert.equal(summarizeExpenseShare(-100, 1000), null);
});

test('WhatsApp distingue une fin de validité passée ou à venir', () => {
  const text = (end) => new URL(subscriptionWhatsAppLink(
    '+22670000016', 'Aminata', 'Netflix', end, '2026-12-21'
  )).searchParams.get('text');
  assert.match(text('2026-12-20'), /a expiré le 2026-12-20/);
  assert.match(text('2026-12-21'), /a expiré le 2026-12-21/);
  assert.match(text('2026-12-22'), /arrive à échéance le 2026-12-22/);
});
