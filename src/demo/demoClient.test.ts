import assert from 'node:assert/strict';
import {beforeEach, describe, it} from 'node:test';

import {SERVICES_DATA} from '../data/services';
import {parseQueue} from '../projects/automation/domain/automation';
import {candidateReport, parseCandidate, parseCandidateHistory} from '../projects/catalogue/domain/catalogueCandidate';
import {
  reconcileCatalogue,
  type CataloguePrice,
  type CatalogueProduct,
} from '../projects/catalogue/domain/catalogueReconciliation';
import {applyHistoricalCatalogue, parseHistoricalCatalogue} from '../projects/catalogue/domain/historicalCatalogue';
import {parseDraftHistory} from '../projects/catalogue/domain/priceDraft';
import {parseFinance} from '../projects/finance/domain/finance';
import {parseProfitReport} from '../projects/finance/domain/profitability';
import {parseCostReport} from '../projects/finance/domain/supplierCosts';
import {parseAggregate} from '../projects/manager/domain/aggregate';
import {parsePaymentStatus} from '../projects/payments/domain/paymentLink';
import {parseDynamicCatalogue} from '../projects/store/domain/dynamicCatalogue';
import {parseLocal} from '../projects/subscriptions/domain/localManager';
import {createDemoClient, resetDemoDb} from './demoClient';
import {
  clearDemoState,
  DEMO_AUTH_KEY,
  DEMO_MODE_KEY,
  DEMO_PAYMENT_TOKENS,
  DEMO_ROLE_KEY,
  getDemoAccessScreen,
  getDemoAuthState,
  getDemoRole,
  isDemoAllowed,
  isDemoBarVisible,
  isDemoMode,
  isDemoV2Enabled,
  setDemoAuthState,
  setDemoMode,
  setDemoRole,
  syncDemoFromUrl,
} from './demoMode';
import {
  createDemoLocalData,
  DEMO_DYNAMIC_OFFER_ID,
  DEMO_SAMPLE_PNG_BASE64,
  shiftUtcDays,
  utcToday,
} from './demoSeed';

function installMemoryWindow(search = ''): void {
  const store = new Map<string, string>();
  const storage = {
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  (globalThis as Record<string, unknown>).window = {
    location: {search, pathname: '/', hash: '', origin: 'http://localhost:3000'},
    sessionStorage: storage,
    localStorage: storage,
  };
}

describe('demoMode security gate (VITE_DEMO_MODE)', () => {
  beforeEach(() => {
    delete process.env.VITE_DEMO_MODE;
    installMemoryWindow('');
  });

  it('strictly blocks URL params, sessionStorage injection, setDemoMode, and DemoPreviewBar when VITE_DEMO_MODE is unset or false', () => {
    for (const candidate of [undefined, '', 'false', '1', 'TRUE']) {
      if (candidate === undefined) delete process.env.VITE_DEMO_MODE;
      else process.env.VITE_DEMO_MODE = candidate;

      installMemoryWindow('?demo=1&demo_role=operator&demo_screen=login');
      assert.equal(isDemoAllowed(), false);
      assert.equal(isDemoBarVisible(), false);
      assert.equal(isDemoMode(), false);
      assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);
      assert.equal(getDemoAccessScreen('?demo_screen=login'), 'workspace');
      assert.equal(getDemoAuthState(), 'signed_out');

      // URL params must be completely ignored without writing to sessionStorage
      assert.equal(syncDemoFromUrl('?demo=1&demo_role=operator&demo_screen=invite'), false);
      assert.equal(window.sessionStorage.getItem(DEMO_MODE_KEY), null);
      assert.equal(window.sessionStorage.getItem(DEMO_ROLE_KEY), null);
      assert.equal(isDemoMode(), false);

      // Direct sessionStorage tampering must be completely ignored
      window.sessionStorage.setItem(DEMO_MODE_KEY, '1');
      window.sessionStorage.setItem(DEMO_ROLE_KEY, 'operator');
      window.sessionStorage.setItem(DEMO_AUTH_KEY, 'signed_in');
      assert.equal(isDemoMode(), false);
      assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);
      assert.equal(getDemoAccessScreen('?demo_screen=login'), 'workspace');
      assert.equal(getDemoRole(), 'owner');
      assert.equal(getDemoAuthState(), 'signed_out');

      // Programmatic setters must be no-ops
      setDemoMode(true);
      setDemoRole('operator');
      setDemoAuthState('signed_in');
      assert.equal(isDemoMode(), false);
      assert.equal(isDemoBarVisible(), false);
    }
  });

  it('activates only when VITE_DEMO_MODE=true and supports session toggles, roles, and screens', () => {
    process.env.VITE_DEMO_MODE = 'true';
    installMemoryWindow('');

    assert.equal(isDemoAllowed(), true);
    assert.equal(isDemoBarVisible(), true);
    assert.equal(isDemoMode(), true);
    assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), true);

    assert.equal(syncDemoFromUrl('?demo=0'), false);
    assert.equal(isDemoMode(), false);
    assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);
    assert.equal(getDemoAccessScreen('?demo_screen=login'), 'workspace');

    assert.equal(syncDemoFromUrl('?demo=1&demo_role=operator'), true);
    assert.equal(isDemoMode(), true);
    assert.equal(getDemoRole(), 'operator');
    assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), true);
    assert.equal(getDemoAccessScreen('?demo_screen=invite'), 'invite');

    setDemoRole('owner');
    assert.equal(getDemoRole(), 'owner');
  });

  it('produces valid pre-seeded local manager data', () => {
    const local = parseLocal(createDemoLocalData());
    assert.ok(local.clients.length >= 3);
    assert.ok(local.sales.length >= 4);
  });
});

describe('demoClient RPC conformance with production parsers', () => {
  beforeEach(() => {
    process.env.VITE_DEMO_MODE = 'true';
    installMemoryWindow('?demo=1');
    setDemoMode(true);
    setDemoRole('owner');
    clearDemoState();
    resetDemoDb();
  });

  it('satisfies Manager dashboard, automation queues, finance, profitability, costs, and payment status parsers', async () => {
    const client = createDemoClient();
    const today = utcToday();
    const from = shiftUtcDays(today, -30);
    const to = today;

    const dash = await client.rpc('jc_dashboard');
    assert.equal(dash.error, null);
    const agg = parseAggregate(dash.data);
    assert.ok(agg.customerCount >= 5);
    assert.ok(agg.receivedAllTime > 0);
    assert.ok(agg.activeSubscriptions >= 1);

    const dashV2 = await client.rpc('jc_dashboard_v2');
    assert.equal(dashV2.error, null);
    assert.ok(dashV2.data);

    for (const kind of ['pending', 'balance', 'delivery', 'renewal'] as const) {
      const q = await client.rpc('jc_automation_queue', {p_kind: kind, p_offset: 0});
      assert.equal(q.error, null, `queue ${kind} failed`);
      const parsed = parseQueue(q.data, kind, 0);
      assert.equal(parsed.kind, kind);
      assert.ok(parsed.count >= 1, `expected rows in queue ${kind}`);
    }

    const fin = await client.rpc('jc_finance_snapshot', {
      p_from: from,
      p_to: to,
      p_offset: 0,
    });
    assert.equal(fin.error, null);
    const finParsed = parseFinance(fin.data, from, to, 0, 30);
    assert.ok(finParsed.received > 0);
    assert.ok(finParsed.spent > 0);
    assert.ok(finParsed.rows.length > 0);

    const prof = await client.rpc('jc_profitability_report', {p_from: from, p_to: to});
    assert.equal(prof.error, null);
    const profParsed = parseProfitReport(prof.data, from, to);
    assert.ok(profParsed.revenue > 0);
    assert.ok(profParsed.coveredCost > 0);
    assert.ok(profParsed.products.length > 0);

    const items = await client.from('jc_order_items').select('id').limit(1);
    assert.equal(items.error, null);
    const firstItemId = (items.data as Array<{id: string}>)[0]?.id;
    assert.ok(firstItemId);
    const cost = await client.rpc('jc_supplier_cost_report', {p_item: firstItemId});
    assert.equal(cost.error, null);
    const costParsed = parseCostReport(cost.data, firstItemId);
    assert.equal(costParsed.itemId, firstItemId);
    assert.ok(costParsed.evidence.length >= 1);

    for (const [label, token] of Object.entries(DEMO_PAYMENT_TOKENS)) {
      const st = await client.rpc('jc_payment_link_status', {p_token: token});
      assert.equal(st.error, null, `payment status ${label} failed`);
      const parsed = parsePaymentStatus(st.data);
      assert.equal(parsed.currency, 'XOF');
      assert.ok(parsed.amount > 0);
      if (label === 'pending') assert.equal(parsed.canPay, true);
      if (label === 'submitted') {
        assert.equal(parsed.proofSubmitted, true);
        assert.equal(parsed.verified, false);
      }
      if (label === 'verified') {
        assert.equal(parsed.proofSubmitted, true);
        assert.equal(parsed.verified, true);
      }
    }
  });

  it('maintains 26/26 & 66/66 historic catalogue parity plus dynamic offers and candidates', async () => {
    const client = createDemoClient();

    const [productsRes, pricesRes, histRes, dynRes, candRes, histCandRes, draftsRes] = await Promise.all([
      client.from('jc_products').select('id,name,category,active,availability,base_price,base_duration'),
      client.from('jc_prices').select('product_id,duration,unit_price,months,active'),
      client.rpc('jc_historical_catalogue_v3'),
      client.rpc('jc_public_manager_offers_v2'),
      client.rpc('jc_catalogue_candidate_preview'),
      client.rpc('jc_catalogue_candidate_history', {p_limit: 10}),
      client.rpc('jc_price_draft_history', {p_product: 'netflix', p_duration: '1 mois'}),
    ]);

    assert.equal(productsRes.error, null);
    assert.equal(pricesRes.error, null);
    assert.equal(histRes.error, null);
    assert.equal(dynRes.error, null);
    assert.equal(candRes.error, null);
    assert.equal(histCandRes.error, null);
    assert.equal(draftsRes.error, null);

    const products = (productsRes.data ?? []) as CatalogueProduct[];
    const prices = (pricesRes.data ?? []) as CataloguePrice[];

    const storeProducts = products.filter((p) => !p.id.startsWith('manager-'));
    const storePrices = prices.filter((p) => !p.product_id.startsWith('manager-'));

    const rec = reconcileCatalogue(storeProducts, storePrices, {
      products: storeProducts.length,
      prices: storePrices.length,
    });
    assert.equal(rec.parity, true, `Expected parity, got mismatches=${rec.mismatches}`);
    assert.equal(rec.expectedProducts, 26);
    assert.equal(rec.observedProducts, 26);
    assert.equal(rec.expectedPrices, 66);
    assert.equal(rec.observedPrices, 66);

    const histStates = parseHistoricalCatalogue(histRes.data, SERVICES_DATA);
    assert.equal(histStates.length, SERVICES_DATA.length);
    const merged = applyHistoricalCatalogue(histStates, SERVICES_DATA);
    assert.equal(merged.length, SERVICES_DATA.length);

    const dynamicOffers = parseDynamicCatalogue(dynRes.data);
    assert.ok(dynamicOffers.some((s) => s.id === DEMO_DYNAMIC_OFFER_ID));

    const cand = parseCandidate(candRes.data);
    const report = candidateReport(cand);
    assert.equal(typeof report.canFreeze, 'boolean');
    const candHistory = parseCandidateHistory(histCandRes.data);
    assert.ok(candHistory.length >= 1);

    const drafts = parseDraftHistory(draftsRes.data);
    assert.ok(drafts.history.length >= 1);
  });
});

describe('demoClient interactive workflows and RBAC', () => {
  beforeEach(() => {
    process.env.VITE_DEMO_MODE = 'true';
    installMemoryWindow('?demo=1');
    setDemoMode(true);
    setDemoRole('owner');
    clearDemoState();
    resetDemoDb();
  });

  it('supports customer, order, payment, direct checkout, V2 subscription, expense, and historical offer mutations', async () => {
    const client = createDemoClient();
    const today = utcToday();

    // 1. Customer create -> archive -> restore
    const custId = 'c9000001-0000-4000-8000-000000000001';
    const createdCust = await client.rpc('jc_create_customer_v2', {
      p_id: custId,
      p_name: 'Nadia Sawadogo',
      p_phone: '+22670112233',
    });
    assert.equal(createdCust.error, null);
    assert.equal(createdCust.data, custId);

    const archCust = await client.rpc('jc_archive_customer_v2', {
      p_id: custId,
      p_reason: 'Doublon test',
    });
    assert.equal(archCust.error, null);
    const restCust = await client.rpc('jc_restore_customer_v2', {p_id: custId});
    assert.equal(restCust.error, null);

    // 2. Order creation via jc_submit_operation + payment recording + status update
    const orderRes = await client.rpc('jc_submit_operation', {
      p_request: 'd9000001-0000-4000-8000-000000000001',
      p_action: 'order',
      p_payload: {
        customer_id: custId,
        note: 'Commande démo',
        items: [{product_id: 'netflix', duration: '1 mois', quantity: 1}],
      },
    });
    assert.equal(orderRes.error, null);
    const orderId = String(orderRes.data);
    assert.ok(orderId);

    const confirmRes = await client.rpc('jc_set_order_status', {
      p_order: orderId,
      p_status: 'confirmed',
    });
    assert.equal(confirmRes.error, null);

    const payRes = await client.rpc('jc_record_payment', {
      p_order: orderId,
      p_amount: 3000,
      p_method: 'wave',
      p_reference: 'WV-DEMO-TEST',
    });
    assert.equal(payRes.error, null);

    const statusRes = await client.rpc('jc_set_order_status', {
      p_order: orderId,
      p_status: 'fulfilled',
    });
    assert.equal(statusRes.error, null);

    // 3. Direct payment checkout -> submit proof -> accept
    const token = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const startDirect = await client.rpc('jc_start_direct_payment', {
      p_token: token,
      p_method: 'wave',
      p_name: 'Test Acheteur',
      p_phone: '+22670998877',
      p_expected_amount: 3000,
      p_items: [{product_id: 'netflix', duration: '1 mois', quantity: 1}],
    });
    assert.equal(startDirect.error, null);
    const requestId = String(startDirect.data);
    assert.ok(requestId);
    const started = parsePaymentStatus(
      (await client.rpc('jc_payment_link_status', {p_token: token})).data,
    );
    assert.equal(started.id, requestId);
    assert.equal(started.canPay, true);
    assert.equal(started.amount, 3000);

    const submitProof = await client.rpc('jc_submit_payment_proof', {
      p_token: token,
      p_reference: 'WV-PROOF-999',
      p_mime: 'image/png',
      p_base64: DEMO_SAMPLE_PNG_BASE64,
    });
    assert.equal(submitProof.error, null);

    const submittedStatus = parsePaymentStatus(
      (await client.rpc('jc_payment_link_status', {p_token: token})).data,
    );
    assert.equal(submittedStatus.proofSubmitted, true);
    assert.equal(submittedStatus.verified, false);

    const acceptRes = await client.rpc('jc_accept_direct_payment', {
      p_id: started.id,
      p_verified_reference: 'WV-PROOF-999',
    });
    assert.equal(acceptRes.error, null);

    const verifiedStatus = parsePaymentStatus(
      (await client.rpc('jc_payment_link_status', {p_token: token})).data,
    );
    assert.equal(verifiedStatus.verified, true);

    // 4. V2 Subscription lifecycle: create -> receipt -> reverse -> archive
    const subId = 'e9000001-0000-4000-8000-000000000001';
    const periodId = 'f9000001-0000-4000-8000-000000000001';
    const subCreate = await client.rpc('jc_create_manual_v2', {
      p_id: subId,
      p_period: periodId,
      p_customer: custId,
      p_label: 'Netflix Premium (Démo)',
      p_start: today,
      p_end: shiftUtcDays(today, 30),
      p_price: 3000,
      p_activate: true,
    });
    assert.equal(subCreate.error, null);

    const recReceipt = await client.rpc('jc_record_receipt_v2', {
      p_id: 'f9000002-0000-4000-8000-000000000002',
      p_period: periodId,
      p_amount: 3000,
      p_allocate: 3000,
      p_method: 'orange',
      p_reference: 'OM-SUB-01',
    });
    assert.equal(recReceipt.error, null);

    const periodFin = await client.rpc('jc_period_finance_v2', {p_period: periodId});
    assert.equal(periodFin.error, null);
    const finData = periodFin.data as {receipts: Array<{allocation_id: string}>};
    const allocId = finData.receipts[0]?.allocation_id;
    assert.ok(allocId);

    const revAlloc = await client.rpc('jc_reverse_allocation_v2', {
      p_allocation: allocId,
      p_reason: 'Annulation test',
    });
    assert.equal(revAlloc.error, null);

    const archSub = await client.rpc('jc_archive_subscription_v2', {
      p_id: subId,
    });
    assert.equal(archSub.error, null);

    // 5. Expense record + void
    const expId = '79000001-0000-4000-8000-000000000001';
    const expRes = await client.rpc('jc_record_expense', {
      p_request: expId,
      p_amount: 12000,
      p_category: 'supplier',
      p_description: 'Recharge fournisseur démo',
      p_paid_on: today,
      p_reference: 'EXP-01',
    });
    assert.equal(expRes.error, null);

    const voidRes = await client.rpc('jc_void_expense', {
      p_id: expId,
      p_reason: 'Erreur saisie',
    });
    assert.equal(voidRes.error, null);

    // 6. Historical offer update
    const updHist = await client.rpc('jc_save_historical_offer_v3', {
      p_id: 'netflix',
      p_base: 3000,
      p_description: 'Profil privé HD test démo',
      p_mime: null,
      p_logo: null,
    });
    assert.equal(updHist.error, null);
  });

  it('enforces owner vs operator permissions in demo RBAC', async () => {
    const client = createDemoClient();
    const today = utcToday();
    const from = shiftUtcDays(today, -30);

    assert.equal((await client.rpc('jc_my_role')).data, 'owner');
    const ownerFinance = await client.rpc('jc_finance_snapshot', {
      p_from: from,
      p_to: today,
      p_offset: 0,
    });
    assert.equal(ownerFinance.error, null);

    setDemoRole('operator');
    assert.equal((await client.rpc('jc_my_role')).data, 'operator');

    const opFinance = await client.rpc('jc_finance_snapshot', {
      p_from: from,
      p_to: today,
      p_offset: 0,
    });
    assert.ok(opFinance.error, 'Operator must be denied owner-only finance RPC');
  });
});
