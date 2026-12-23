import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientsCsv,
  buildLegacySubscriptionsCsv,
  buildRegisterSubscriptionsCsv,
  buildSubscriptionsV2Csv,
  csvExportFilename,
  escapeCsvCell,
} from '../src/projects/manager/domain/managerCsvExport.ts';
import {
  filterNavigationShortcuts,
  normalizeSearchText,
  searchCatalogOffers,
} from '../src/projects/manager/domain/globalSearch.ts';

test('escapeCsvCell neutralizes spreadsheet formula injection and quotes delimiters', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+22670123456'), "'+22670123456");
  assert.equal(escapeCsvCell(" =CMD|' /C calc'!A0"), "' =CMD|' /C calc'!A0");
  assert.equal(escapeCsvCell('\uFEFF=HYPERLINK("https://example.test")'), '"\'\uFEFF=HYPERLINK(""https://example.test"")"');
  assert.equal(escapeCsvCell('\n=1+1'), '"\'\n=1+1"');
  assert.equal(escapeCsvCell('Client\x00Test'), 'Client Test');
  assert.equal(escapeCsvCell('Netflix; 4K'), '"Netflix; 4K"');
  assert.equal(escapeCsvCell('Texte "cité"'), '"Texte ""cité"""');
  assert.equal(escapeCsvCell(null), '');
});

test('CSV builders output UTF-8 BOM French Excel CSV for clients and subscriptions', () => {
  const clientsCsv = buildClientsCsv([
    { id: 'c1', name: 'Ouédraogo Aminata', phone: '+22670112233', archived_at: null },
    { id: 'c2', name: 'Kaboré Paul', phone: '+22670998877', archived_at: '2026-04-01T10:00:00Z' },
  ]);
  assert.ok(clientsCsv.startsWith('\uFEFF'));
  assert.match(clientsCsv, /Identifiant;Nom;Téléphone;Statut;Archivé le/);
  assert.match(clientsCsv, /c1;Ouédraogo Aminata;'\+22670112233;Actif;/);
  assert.match(clientsCsv, /c2;Kaboré Paul;'\+22670998877;Archivé;2026-04-01/);

  const v2Csv = buildSubscriptionsV2Csv([
    {
      id: 's1',
      customer_name: 'Traoré Moussa',
      phone: '+22676543210',
      historical_label: 'Netflix — 1 mois',
      displayed_formula_label: 'Netflix 4K — 1 mois',
      status: 'due_soon',
      starts_on: '2026-03-20',
      ends_on: '2026-04-20',
      activation_state: 'activated',
      latest_catalogue_price: 2500,
      source: 'manual',
    },
  ]);
  assert.ok(v2Csv.startsWith('\uFEFF'));
  assert.match(v2Csv, /Netflix 4K — 1 mois;Échéance sous 7 jours;2026-03-20;2026-04-20;Activé;2500;Manuel/);

  const legacyCsv = buildLegacySubscriptionsCsv([
    {
      id: 'l1',
      customer_name: 'Sawadogo',
      phone: '+22670000001',
      product_name: 'Spotify',
      duration: '3 mois',
      status: 'Actif',
      starts_on: '2026-01-01',
      expires_on: '2026-04-01',
    },
  ]);
  assert.match(legacyCsv, /l1;Sawadogo;'\+22670000001;Spotify;3 mois;Actif;2026-01-01;2026-04-01/);

  const regCsv = buildRegisterSubscriptionsCsv([
    {
      id: 'r1',
      last_name: 'Zongo',
      first_name: 'Awa',
      phone: '+22670000002',
      assigned_email: 'awa@example.com',
      service: 'Canva Pro',
      starts_on: '2026-02-01',
      months: 6,
      expires_on: '2026-08-01',
      status: 'Actif',
      note: 'Compte vérifié',
    },
  ]);
  assert.match(regCsv, /r1;Zongo;Awa;'\+22670000002;awa@example\.com;Canva Pro;2026-02-01;6;2026-08-01;Actif;Compte vérifié/);

  assert.match(csvExportFilename('abonnements', 'due_soon'), /^jc-abonnements-due_soon-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('global search normalizes accents and filters shortcuts and catalog offers accurately', () => {
  assert.equal(normalizeSearchText('  Échéances & Ouédraogo  '), 'echeances & ouedraogo');

  const shortcuts = [
    {
      id: 'mod-overview',
      label: 'Échéances',
      subtitle: 'Suivez les renouvellements',
      keywords: ['overview', 'pilotage'],
      view: 'overview',
    },
    {
      id: 'mod-stats',
      label: 'Statistiques',
      subtitle: 'Évolution mensuelle',
      keywords: ['statistics', 'graphique'],
      view: 'statistics',
    },
  ];

  const byAccentFree = filterNavigationShortcuts(shortcuts, 'echeances');
  assert.equal(byAccentFree.length, 1);
  assert.equal(byAccentFree[0].id, 'mod-overview');

  const catalogHits = searchCatalogOffers('netflix', 5);
  assert.ok(catalogHits.length >= 1);
  assert.match(catalogHits[0].name.toLowerCase(), /netflix/);

  assert.deepEqual(searchCatalogOffers(''), []);
});
