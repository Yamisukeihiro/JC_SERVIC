import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_PURGE_CONFIRMATION,
  customerRemovalError,
  customerRemovalPrompt,
} from '../src/projects/manager/domain/customerRemovals.ts';

test('customerRemovalPrompt distinguishes archive, trash, restore, and permanent purge', () => {
  const archive = customerRemovalPrompt('archive', 'Salif Diallo');
  assert.equal(archive.title, 'Archiver ce client');
  assert.equal(archive.tone, 'primary');
  assert.equal(archive.confirmationWord, undefined);
  assert.match(archive.message, /archives/i);

  const trash = customerRemovalPrompt('trash', 'Salif Diallo');
  assert.equal(trash.title, 'Mettre ce client à la corbeille');
  assert.equal(trash.tone, 'danger');
  assert.equal(trash.confirmationWord, undefined);
  assert.match(trash.message, /corbeille/i);

  const restoreArchived = customerRemovalPrompt('restore', 'Salif Diallo', 'archived');
  assert.equal(restoreArchived.tone, 'primary');
  assert.match(restoreArchived.message, /clients archivés/i);

  const restoreActive = customerRemovalPrompt('restore', 'Salif Diallo', 'active');
  assert.match(restoreActive.message, /clients courants/i);

  const purge = customerRemovalPrompt('purge', 'Salif Diallo');
  assert.equal(purge.title, 'Supprimer définitivement ce client');
  assert.equal(purge.tone, 'danger');
  assert.equal(purge.confirmationWord, CUSTOMER_PURGE_CONFIRMATION);
  assert.equal(purge.confirmationWord, 'SUPPRIMER');
  assert.match(purge.message, /irréversible/i);
});

test('customerRemovalError maps subscription, store, trash-state, and confirmation errors cleanly', () => {
  assert.match(customerRemovalError('JC001', 'Archive subscriptions first'), /abonnements/i);
  assert.match(customerRemovalError('JC001', 'Store history prevents customer removal'), /Store/i);
  assert.match(customerRemovalError('JC001', 'Customer must be in trash before purge'), /corbeille/i);
  assert.match(customerRemovalError('22023', 'Invalid confirmation'), /SUPPRIMER/);
  assert.match(customerRemovalError('23503'), /abonnements ou commandes/i);
  assert.match(customerRemovalError('P0002'), /introuvable/i);
  assert.match(customerRemovalError('40001'), /changé ailleurs/i);
  assert.match(customerRemovalError(), /non confirmée/i);
});
