import test from 'node:test';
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
