import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FOLLOWUP_TEMPLATES,
  buildDailyFollowUpQueue,
  buildFollowUpWhatsAppLink,
  renderFollowUpMessage,
  resolveTemplateKeyForItem,
  sanitizeFollowUpPhone,
} from '../src/projects/subscriptions/domain/dailyFollowUps.ts';

test('dailyFollowUps — classe et trie la file par urgence et compte les prioritaires sans numéro', () => {
  const rows = [
    {
      id: 'sub-active',
      customer_id: 'c1',
      customer_name: 'Kofi Mensah',
      phone: '+22670112233',
      historical_label: 'Spotify Individuel — 1 mois',
      status: 'active',
      ends_on: '2026-05-20',
    },
    {
      id: 'sub-expired-old',
      customer_id: 'c2',
      customer_name: 'Amina Sawadogo',
      phone: '',
      historical_label: 'Netflix 4K — 1 mois',
      status: 'expired',
      ends_on: '2026-04-01',
    },
    {
      id: 'sub-due-today',
      customer_id: 'c3',
      customer_name: 'Jean Zeba',
      phone: '+226 70 00 11 22',
      historical_label: 'Disney+ — 1 mois',
      status: 'due_soon',
      ends_on: '2026-04-10',
    },
    {
      id: 'sub-due-3d',
      customer_id: 'c4',
      customer_name: 'Fatou Diallo',
      phone: null,
      historical_label: 'Canva Pro — 3 mois',
      status: 'due_soon',
      ends_on: '2026-04-13',
    },
    {
      id: 'sub-expired-yesterday',
      customer_id: 'c5',
      customer_name: 'Moussa Traore',
      phone: '0022676554433',
      historical_label: 'YouTube Premium — 1 mois',
      status: 'expired',
      ends_on: '2026-04-09',
    },
    {
      id: 'sub-cancelled',
      customer_id: 'c6',
      customer_name: 'Client Annulé',
      phone: '+22670000000',
      historical_label: 'Netflix — 1 mois',
      status: 'cancelled',
      ends_on: '2026-04-08',
    },
  ];

  const queue = buildDailyFollowUpQueue(rows, '2026-04-10');
  assert.equal(queue.dueSoonCount, 2);
  assert.equal(queue.expiredCount, 2);
  assert.equal(queue.priorityCount, 4);
  assert.equal(queue.activeCount, 1);
  assert.equal(queue.missingPhonePriorityCount, 2);

  // Order: due today -> due in 3d -> expired yesterday -> expired 9 days ago -> active
  assert.deepEqual(
    queue.items.map((item) => item.id),
    ['sub-due-today', 'sub-due-3d', 'sub-expired-yesterday', 'sub-expired-old', 'sub-active']
  );

  assert.equal(queue.items[0].urgencyLabel, 'Expire aujourd’hui');
  assert.equal(queue.items[0].hasDirectPhone, true);
  assert.equal(queue.items[1].hasDirectPhone, false);
  assert.equal(queue.items[2].cleanPhone, '+22676554433');
  assert.equal(queue.items[2].urgencyLabel, 'Expiré hier');
});

test('dailyFollowUps — génère un lien direct si le numéro est valide, et un lien sélecteur WhatsApp sinon', () => {
  const direct = buildFollowUpWhatsAppLink('+226 70 11 22 33', 'Bonjour Jean');
  assert.equal(direct.mode, 'direct');
  assert.equal(direct.cleanPhone, '+22670112233');
  assert.equal(direct.url, 'https://wa.me/22670112233?text=Bonjour%20Jean');

  const pickerMissing = buildFollowUpWhatsAppLink('', 'Bonjour Fatou');
  assert.equal(pickerMissing.mode, 'picker');
  assert.equal(pickerMissing.cleanPhone, null);
  assert.equal(pickerMissing.url, 'https://wa.me/?text=Bonjour%20Fatou');

  const pickerInvalid = buildFollowUpWhatsAppLink('70112233', 'Bonjour Amina');
  assert.equal(pickerInvalid.mode, 'picker');
  assert.equal(pickerInvalid.url, 'https://wa.me/?text=Bonjour%20Amina');

  assert.equal(sanitizeFollowUpPhone('002250701020304'), '+2250701020304');
});

test('dailyFollowUps — interpole les variables de modèle et choisit automatiquement le bon modèle', () => {
  assert.equal(resolveTemplateKeyForItem('auto', 'due_soon'), 'due_soon');
  assert.equal(resolveTemplateKeyForItem('auto', 'expired'), 'expired');
  assert.equal(resolveTemplateKeyForItem('auto', 'pending_activation'), 'pending_activation');
  assert.equal(resolveTemplateKeyForItem('auto', 'active'), 'promo');
  assert.equal(resolveTemplateKeyForItem('promo', 'due_soon'), 'promo');

  const rendered = renderFollowUpMessage(DEFAULT_FOLLOWUP_TEMPLATES.due_soon, {
    customerName: 'Fatou Diallo',
    firstName: 'Fatou',
    serviceLabel: 'Canva Pro — 3 mois',
    endsOn: '2026-04-13',
    daysUntilEnd: 3,
    category: 'due_soon',
  });

  assert.ok(rendered.includes('Bonjour Fatou'));
  assert.ok(rendered.includes('Canva Pro — 3 mois'));
  assert.ok(rendered.includes('dans 3 jours (13 avr. 2026)'));
});
