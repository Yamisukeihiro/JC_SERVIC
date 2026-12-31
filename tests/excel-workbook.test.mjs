import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  buildExcelWorkbookBytes,
  columnIndexToLetters,
  csvToExcelSheet,
  parseSemicolonCsv,
  sanitizeExcelSheetName,
  toExcelFilename,
} from '../src/projects/manager/domain/excelWorkbook.ts';

test('columnIndexToLetters and sanitizeExcelSheetName follow Excel rules', () => {
  assert.equal(columnIndexToLetters(0), 'A');
  assert.equal(columnIndexToLetters(25), 'Z');
  assert.equal(columnIndexToLetters(26), 'AA');
  assert.equal(columnIndexToLetters(27), 'AB');

  const used = new Set();
  assert.equal(
    sanitizeExcelSheetName('Évolution: mensuelle / 2026 [FCFA]*?', used),
    'Évolution mensuelle 2026 FCFA'
  );
  // Deduplicates case-insensitively and enforces <= 31 chars
  const longName = 'Performance détaillée par service annuel 2026';
  const s1 = sanitizeExcelSheetName(longName, used);
  const s2 = sanitizeExcelSheetName(longName, used);
  assert.ok(s1.length <= 31);
  assert.ok(s2.length <= 31);
  assert.notEqual(s1.toLowerCase(), s2.toLowerCase());
  assert.equal(toExcelFilename('jc-stats-2026.csv'), 'jc-stats-2026.xlsx');
});

test('parseSemicolonCsv and csvToExcelSheet separate columns cleanly and preserve numeric types', () => {
  const csv =
    '\uFEFFClient;Téléphone;Service;Montant (FCFA);Taux (%)\r\n' +
    '"Ouédraogo; Awa";\'+22670112233;Netflix 4K;3500;72.5\r\n' +
    'Total;;;3500;72.5\r\n';

  const parsed = parseSemicolonCsv(csv);
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], ['Client', 'Téléphone', 'Service', 'Montant (FCFA)', 'Taux (%)']);
  assert.equal(parsed[1][0], 'Ouédraogo; Awa');

  const sheet = csvToExcelSheet(csv, 'Clients');
  assert.equal(sheet.rows.length, 3);
  assert.equal(sheet.rows[0].kind, 'header');
  assert.equal(sheet.rows[1].kind, 'data');
  assert.equal(sheet.rows[2].kind, 'total');
  // Phone stays clean text without leading CSV apostrophe
  assert.deepEqual(sheet.rows[1].cells[1], { value: '+22670112233', format: 'text' });
  // Amount becomes real numeric FCFA cell
  assert.deepEqual(sheet.rows[1].cells[3], { value: 3500, format: 'fcfa' });
  assert.deepEqual(sheet.rows[1].cells[4], { value: 72.5, format: 'percent' });
});

test('buildExcelWorkbookBytes produces a valid multi-sheet .xlsx ZIP archive with valid XML', () => {
  const bytes = buildExcelWorkbookBytes([
    {
      name: 'Synthèse',
      rows: [
        { kind: 'title', cells: ['Bilan mensuel · Décembre 2026'] },
        { kind: 'header', cells: ['Indicateur', 'Valeur'] },
        { kind: 'data', cells: ['Ventes du mois', { value: 33000, format: 'fcfa' }] },
        { kind: 'data', cells: ['Taux de renouvellement', { value: 55.6, format: 'percent' }] },
        { kind: 'spacer', cells: [] },
        { kind: 'total', cells: ['Bénéfice net', { value: 18500, format: 'fcfa' }] },
      ],
    },
    {
      name: 'Performance services',
      freezeRow: 1,
      autoFilter: true,
      rows: [
        { kind: 'header', cells: ['Service', 'Actifs', 'Revenu / mois (FCFA)'] },
        { kind: 'data', cells: ['Netflix 4K Ultra HD', 12, { value: 36000, format: 'fcfa' }] },
        { kind: 'total', cells: ['Total', 12, { value: 36000, format: 'fcfa' }] },
      ],
    },
  ]);

  // Starts with PKZIP local file header signature
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  // Validate ZIP integrity (CRC32 + central directory) and XML well-formedness via python3
  const b64 = Buffer.from(bytes).toString('base64');
  const pyOut = execFileSync(
    'python3',
    [
      '-c',
      [
        'import base64, io, json, zipfile, xml.etree.ElementTree as ET',
        'raw = base64.b64decode(input())',
        'zf = zipfile.ZipFile(io.BytesIO(raw))',
        'bad = zf.testzip()',
        'assert bad is None, f"corrupt zip entry: {bad}"',
        'names = zf.namelist()',
        'for n in names:',
        '    ET.fromstring(zf.read(n))',
        'wb = ET.fromstring(zf.read("xl/workbook.xml"))',
        'ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}',
        'sheets = [s.attrib["name"] for s in wb.findall(".//m:sheet", ns)]',
        's2 = ET.fromstring(zf.read("xl/worksheets/sheet2.xml"))',
        'cells = [c.attrib["r"] for c in s2.findall(".//m:c", ns)]',
        'print(json.dumps({"names": names, "sheets": sheets, "s2Cells": cells}))',
      ].join('\n'),
    ],
    { input: b64, encoding: 'utf8' }
  );

  const parsed = JSON.parse(pyOut);
  assert.deepEqual(parsed.sheets, ['Synthèse', 'Performance services']);
  assert.ok(parsed.names.includes('xl/styles.xml'));
  assert.ok(parsed.names.includes('xl/worksheets/sheet1.xml'));
  assert.ok(parsed.names.includes('xl/worksheets/sheet2.xml'));
  // Distinct columns A, B, C on sheet 2 (NOT crammed into column A!)
  assert.deepEqual(parsed.s2Cells, ['A1', 'B1', 'C1', 'A2', 'B2', 'C2', 'A3', 'B3', 'C3']);
});

test('buildStatisticsExcelSheets and buildPeriodClientsExcelSheets generate valid multi-sheet Excel workbooks', async () => {
  const { buildPeriodClientsExcelSheets, buildStatisticsExcelSheets } = await import(
    '../src/projects/manager/domain/statisticsExcelExport.ts'
  );

  const months = [
    { month: '2026-11', customers: 8, new_customers: 3, renewed: 5, covered: 10 },
    { month: '2026-12', customers: 10, new_customers: 4, renewed: 6, covered: 12 },
  ];
  const pricingByMonth = new Map([
    [
      '2026-11',
      {
        month: '2026-11',
        startedValue: 28000,
        startedCount: 8,
        normalizedCoveredValue: 26000,
        coveredCount: 10,
        supplierCost: 11000,
        hasSupplierCost: true,
        netMargin: 15000,
        marginPercent: 57.7,
      },
    ],
    [
      '2026-12',
      {
        month: '2026-12',
        startedValue: 35000,
        startedCount: 10,
        normalizedCoveredValue: 32000,
        coveredCount: 12,
        supplierCost: 12000,
        hasSupplierCost: true,
        netMargin: 20000,
        marginPercent: 62.5,
      },
    ],
  ]);

  const statsSheets = buildStatisticsExcelSheets({
    year: 2026,
    selectedId: '2026-12',
    selectedMonthLabel: 'décembre',
    serviceFilter: null,
    excludedMailCount: 1,
    analysis: {
      month: months[1],
      renewalRate: 60,
      newShare: 40,
      deltaCustomers: 2,
      deltaPercent: 25,
      previousMonth: months[0],
    },
    annual: {
      totalCustomerMonths: 18,
      totalNewCustomers: 7,
      totalRenewed: 11,
      avgRenewalRate: 61.1,
      bestMonth: months[1],
    },
    yoy: {
      previousYear: 2025,
      ytdCurrentCustomers: 18,
      ytdPreviousCustomers: 15,
      ytdPercent: 20,
    },
    months,
    pricingReady: true,
    pricingByMonth,
    selectedPricing: {
      month: pricingByMonth.get('2026-12'),
      previousMonth: pricingByMonth.get('2026-11'),
      deltaStartedValue: 7000,
      deltaStartedPercent: 25,
    },
    annualPricing: {
      totalStartedValue: 63000,
      totalNormalizedCoveredValue: 58000,
      totalSupplierCost: 23000,
      totalNetMargin: 35000,
      avgMarginPercent: 60.3,
    },
    supplierCostSummary: {
      totalMonthlyCostXof: 12000,
      costedAccountCount: 2,
      uncostedAccountCount: 0,
    },
    serviceTable: {
      rows: [
        {
          service: 'Netflix 4K Ultra HD',
          activeCount: 7,
          totalCapacity: 10,
          freeSeats: 3,
          yearSalesXof: 42000,
          monthlyRevenueXof: 21000,
          monthlyCostXof: 8000,
          costedAccounts: 1,
          monthlyProfitXof: 13000,
          marginPercent: 61.9,
          alertTone: 'ok',
          alertLabel: 'Rentable',
        },
      ],
      totals: {
        activeCount: 7,
        totalCapacity: 10,
        yearSalesXof: 42000,
        monthlyRevenueXof: 21000,
        monthlyCostXof: 8000,
        costedAccounts: 1,
        monthlyProfitXof: 13000,
        marginPercent: 61.9,
      },
      totalFreeSeats: 3,
    },
    topCustomers: [
      {
        customerKey: 'c1',
        name: 'Awa Ouédraogo',
        phone: '+22670112233',
        services: ['Netflix 4K Ultra HD', 'Spotify'],
        activeCount: 2,
        totalCount: 5,
        totalValueXof: 17500,
      },
    ],
  });

  const statsBytes = buildExcelWorkbookBytes(statsSheets);
  const periodSheets = buildPeriodClientsExcelSheets(
    [
      {
        id: 's1',
        customerKey: 'c1',
        name: 'Awa Ouédraogo',
        phone: '+22670112233',
        service: 'Netflix 4K Ultra HD',
        formula: '1 mois',
        status: 'active',
        startsOn: '2026-12-01',
        endsOn: '2027-01-01',
        amountXof: 3500,
        saleXof: 3500,
      },
    ],
    'Décembre 2026'
  );
  const periodBytes = buildExcelWorkbookBytes(periodSheets);

  const inspectXlsx = (bytes, sheetNum = 2) =>
    JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          [
            'import base64, io, json, sys, zipfile, xml.etree.ElementTree as ET',
            'raw = base64.b64decode(input())',
            'sheet_num = int(sys.argv[1])',
            'zf = zipfile.ZipFile(io.BytesIO(raw))',
            'assert zf.testzip() is None',
            'for n in zf.namelist(): ET.fromstring(zf.read(n))',
            'ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}',
            'wb = ET.fromstring(zf.read("xl/workbook.xml"))',
            'sheets = [s.attrib["name"] for s in wb.findall(".//m:sheet", ns)]',
            'target = f"xl/worksheets/sheet{sheet_num}.xml"',
            'ws = ET.fromstring(zf.read(target)) if target in zf.namelist() else ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))',
            'row1 = [c.attrib["r"] for c in ws.findall(".//m:row[@r=\'1\']/m:c", ns)]',
            'print(json.dumps({"sheets": sheets, "row1": row1}))',
          ].join('\n'),
          String(sheetNum),
        ],
        { input: Buffer.from(bytes).toString('base64'), encoding: 'utf8' }
      )
    );

  const statsInfo = inspectXlsx(statsBytes, 2);
  assert.deepEqual(statsInfo.sheets, [
    'Synthèse',
    'Évolution mensuelle',
    'Performance services',
    'Coûts fournisseurs',
    'Meilleurs clients',
  ]);
  // 13 distinct columns A1..M1 on Évolution mensuelle (including Panier moyen & Marge nette %)
  assert.equal(statsInfo.row1.length, 13);
  assert.equal(statsInfo.row1[0], 'A1');
  assert.equal(statsInfo.row1[12], 'M1');

  const periodInfo = inspectXlsx(periodBytes, 1);
  assert.deepEqual(periodInfo.sheets, ['Clients période', 'Synthèse période']);
  // 10 distinct columns A1..J1 on Clients période
  assert.equal(periodInfo.row1.length, 10);
  assert.equal(periodInfo.row1[0], 'A1');
  assert.equal(periodInfo.row1[9], 'J1');
});

test('excelWorkbook supports native formulas, French date serials, merged titles, semantic tones, and landscape print setup', async () => {
  const { isoDateToExcelSerial } = await import(
    '../src/projects/manager/domain/excelWorkbook.ts'
  );

  // 2026-12-31 -> 46387 days since 1899-12-30
  assert.equal(isoDateToExcelSerial('2026-12-31'), 46387);
  assert.equal(isoDateToExcelSerial('2026-02-30'), null);
  assert.equal(isoDateToExcelSerial('not-a-date'), null);

  const bytes = buildExcelWorkbookBytes([
    {
      name: 'Bilan',
      freezeRow: 2,
      autoFilter: true,
      rows: [
        { kind: 'title', cells: ['Rapport mensuel · Décembre 2026'] },
        { kind: 'header', cells: ['Date', 'Libellé', 'Montant (FCFA)'] },
        {
          kind: 'data',
          cells: [
            { value: '2026-12-01', format: 'date' },
            'Vente Netflix',
            { value: 3500, format: 'fcfa', tone: 'ok' },
          ],
        },
        {
          kind: 'data',
          cells: [
            { value: '2026-12-10', format: 'date' },
            'Coût fournisseur',
            { value: -1500, format: 'fcfa', tone: 'danger' },
          ],
        },
        {
          kind: 'total',
          cells: [
            'Total',
            '',
            { value: 2000, format: 'fcfa', tone: 'ok', formula: 'SUM(C3:C4)' },
          ],
        },
      ],
    },
  ]);

  const inspected = JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        [
          'import base64, io, json, zipfile, xml.etree.ElementTree as ET',
          'raw = base64.b64decode(input())',
          'zf = zipfile.ZipFile(io.BytesIO(raw))',
          'assert zf.testzip() is None',
          'for n in zf.namelist(): ET.fromstring(zf.read(n))',
          'ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}',
          's1 = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))',
          'formulas = [f.text for f in s1.findall(".//m:f", ns)]',
          'merges = [m.attrib["ref"] for m in s1.findall(".//m:mergeCell", ns)]',
          'setup = s1.find("m:pageSetup", ns)',
          'date_val = s1.find(".//m:c[@r=\'A3\']/m:v", ns).text',
          'print(json.dumps({"formulas": formulas, "merges": merges, "orientation": setup.attrib.get("orientation"), "dateVal": date_val}))',
        ].join('\n'),
      ],
      { input: Buffer.from(bytes).toString('base64'), encoding: 'utf8' }
    )
  );

  assert.deepEqual(inspected.formulas, ['SUM(C3:C4)']);
  assert.deepEqual(inspected.merges, ['A1:C1']);
  assert.equal(inspected.orientation, 'landscape');
  assert.equal(inspected.dateVal, String(isoDateToExcelSerial('2026-12-01')));
});

test('managerExcelExports builds valid multi-sheet workbooks for Subscriptions V2, Clients, and Shared Accounts & Mails', async () => {
  const {
    buildClientsExcelSheets,
    buildSharedAccountsExcelSheets,
    buildSubscriptionsV2ExcelSheets,
  } = await import('../src/projects/manager/domain/managerExcelExports.ts');

  // 1. Subscriptions V2 -> 3 sheets (Synthèse, Abonnements, À relancer)
  const subSheets = buildSubscriptionsV2ExcelSheets(
    [
      {
        id: 'sub-1',
        customer_name: 'Kouassi Yao',
        phone: '+22670112233',
        historical_label: 'Snapchat+ Exclusif (annuel)',
        displayed_formula_label: '1 an (365 jours)',
        status: 'active',
        starts_on: '2026-12-01',
        ends_on: '2027-12-01',
        activation_state: 'activated',
        catalogue_price: 7000,
        source: 'manual',
      },
      {
        id: 'sub-2',
        customer_name: 'Awa Diallo',
        phone: '+22670998877',
        historical_label: 'Netflix 4K Ultra HD — 1 mois',
        status: 'due_soon',
        starts_on: '2026-12-05',
        ends_on: '2027-01-05',
        activation_state: 'activated',
        catalogue_price: 3500,
        source: 'store',
      },
      {
        id: 'sub-3',
        customer_name: 'Moussa Kaboré',
        phone: '+22670554433',
        historical_label: 'Spotify Premium — 1 mois',
        status: 'expired',
        starts_on: '2026-11-25',
        ends_on: '2026-12-25',
        activation_state: 'activated',
        catalogue_price: 2000,
        source: 'manual',
      },
    ],
    { todayIso: '2026-12-31', filterLabel: 'Tous' }
  );
  assert.deepEqual(
    subSheets.map((s) => s.name),
    ['Synthèse', 'Abonnements', 'À relancer']
  );
  // À relancer puts expired (-6 days) before due_soon (+5 days)
  assert.equal(subSheets[2].rows[1].cells[1], 'Moussa Kaboré');
  assert.equal(subSheets[2].rows[2].cells[1], 'Awa Diallo');

  // 2. Clients -> 2 sheets (Synthèse, Clients) with business insights
  const clientIndex = new Map([
    [
      'c1',
      {
        customerId: 'c1',
        totalCount: 3,
        activeCount: 2,
        dueSoonCount: 1,
        expiredCount: 0,
        pendingCount: 0,
        plannedCount: 0,
        suspendedCount: 0,
        nearestEndsOn: '2027-01-05',
        nearestCaption: 'Dans 5 j',
        services: ['Netflix 4K', 'Spotify'],
        health: 'attention',
      },
    ],
  ]);
  const clientSheets = buildClientsExcelSheets(
    [{ id: 'c1', name: 'Awa Diallo', phone: '+22670998877', archived_at: null }],
    clientIndex,
    { viewLabel: 'Actifs', cumulativeValueByCustomerId: new Map([['c1', 12500]]) }
  );
  assert.deepEqual(
    clientSheets.map((s) => s.name),
    ['Synthèse', 'Clients']
  );
  assert.equal(clientSheets[1].rows[1].cells[5], 'Netflix 4K, Spotify');
  assert.deepEqual(clientSheets[1].rows[1].cells[8], { value: 12500, format: 'fcfa' });

  // 3. Shared Accounts & Mails -> 3 sheets (Synthèse parc, Parc e-mail, Clients par mail)
  const accountSheets = buildSharedAccountsExcelSheets(
    [
      {
        key: 'netflix::fam1@example.com',
        email: 'fam1@example.com',
        serviceFamily: 'Netflix 4K',
        status: 'active',
        capacity: 5,
        committedCount: 3,
        occupiedCount: 3,
        freeCount: 2,
        health: 'ok',
        monthlyCostXof: 8000,
        notes: 'Compte principal',
        members: [
          {
            id: 's1',
            customer_id: 'c1',
            customer_name: 'Awa Diallo',
            phone: '+22670998877',
            historical_label: 'Netflix 4K — 1 mois',
            status: 'active',
            starts_on: '2026-12-01',
            ends_on: '2027-01-01',
          },
        ],
      },
    ],
    {
      accounts: [
        {
          key: 'netflix::fam1@example.com',
          email: 'fam1@example.com',
          serviceFamily: 'Netflix 4K',
          status: 'active',
          capacity: 5,
          committedSeats: 3,
          monthlyRevenueXof: 10500,
          monthlyCostXof: 8000,
          netMarginXof: 2500,
          marginPercent: 23.8,
          costSource: 'account',
          statusTone: 'ok',
          statusLabel: 'Rentable',
          potentialRevenueAtFullXof: 17500,
          excludedFromAccounting: false,
        },
      ],
      byService: [
        {
          serviceFamily: 'Netflix 4K',
          accountCount: 1,
          costedAccountCount: 1,
          totalCapacity: 5,
          committedSeats: 3,
          monthlyRevenueXof: 10500,
          monthlyCostXof: 8000,
          netMarginXof: 2500,
          marginPercent: 23.8,
        },
      ],
      totalMonthlyRevenueXof: 10500,
      totalMonthlyCostXof: 8000,
      totalNetMarginXof: 2500,
      globalMarginPercent: 23.8,
      costedAccountCount: 1,
      missingCostCount: 0,
      excludedAccountCount: 0,
      profitableCount: 1,
      deficitCount: 0,
    },
    new Set(),
    { todayIso: '2026-12-31' }
  );
  assert.deepEqual(
    accountSheets.map((s) => s.name),
    ['Synthèse parc', 'Parc e-mail', 'Clients par mail']
  );

  // Verify all 3 generated .xlsx workbooks pass strict ZIP + XML validation
  for (const sheets of [subSheets, clientSheets, accountSheets]) {
    const bytes = buildExcelWorkbookBytes(sheets);
    const out = execFileSync(
      'python3',
      [
        '-c',
        'import base64, io, zipfile, xml.etree.ElementTree as ET; zf = zipfile.ZipFile(io.BytesIO(base64.b64decode(input()))); assert zf.testzip() is None; [ET.fromstring(zf.read(n)) for n in zf.namelist()]; print("OK")',
      ],
      { input: Buffer.from(bytes).toString('base64'), encoding: 'utf8' }
    ).trim();
    assert.equal(out, 'OK');
  }
});


