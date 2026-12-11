import {SERVICES_DATA} from '../data/services.ts';
import {durationOptions,unitPriceFor} from '../domain/catalogue.ts';
import type {CataloguePrice,CatalogueProduct} from '../projects/catalogue/domain/catalogueReconciliation.ts';
import type {HistoricalState} from '../projects/catalogue/domain/historicalCatalogue.ts';
import type {DraftRevision} from '../projects/catalogue/domain/priceDraft.ts';
import type {Candidate,CandidateHistoryRow} from '../projects/catalogue/domain/catalogueCandidate.ts';
import type {Expense,ExpenseCategory} from '../projects/finance/domain/finance.ts';
import type {DirectMethod} from '../projects/payments/domain/paymentLink.ts';
import type {LocalData} from '../projects/subscriptions/domain/localManager.ts';
import {DEMO_PAYMENT_TOKENS} from './demoMode.ts';

// Valid minimal 1x1 gold PNG (70 bytes) for demo proofs and dynamic offer logos
export const DEMO_SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const MONTHS_BY_LABEL: Record<string, number> = {
  '1 mois': 1,
  '3 mois (-5%)': 3,
  '6 mois (-10%)': 6,
  '1 an (365 jours)': 12,
  '2 ans (Remise)': 24,
};

export const DEMO_ACTOR_OWNER = 'a1111111-1111-4111-8111-111111111111';
export const DEMO_ACTOR_OPERATOR = 'a2222222-2222-4222-8222-222222222222';
export const DEMO_DYNAMIC_OFFER_ID = 'manager-d1000000-0000-4000-8000-000000000001';

export function shiftUtcDays(baseYmd: string, deltaDays: number): string {
  const d = new Date(baseYmd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface DemoCustomer {
  id: string;
  name: string;
  phone: string;
  archived_at: string | null;
  created_at: string;
}

export interface DemoOrder {
  id: string;
  customer_id: string;
  status: 'pending' | 'confirmed' | 'fulfilled' | 'cancelled';
  total: number;
  created_at: string;
}

export interface DemoOrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  duration: string;
  months: number | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface DemoPayment {
  id: string;
  order_id: string;
  amount: number;
  method: string;
  reference: string;
  verified_at: string;
}

export interface DemoStoreSubscription {
  id: string;
  order_item_id: string;
  unit_number: number;
  starts_on: string;
  expires_on: string;
  renewed_by_order_id?: string | null;
}

export interface DemoV2Period {
  id: string;
  starts_on: string;
  ends_on: string;
  activation_state: 'pending' | 'activated' | 'cancelled';
  activated_at: string | null;
  previous_period_id: string | null;
  agreed_price_xof: number | null;
  product_id: string | null;
  formula_label: string | null;
  catalogue_price: number | null;
  formula_version: number | null;
}

export interface DemoV2Event {
  id: string;
  kind: string;
  occurred_at: string;
}

export interface DemoV2Subscription {
  id: string;
  source: 'manual' | 'store' | 'migration' | 'legacy_local';
  state: 'open' | 'suspended' | 'cancelled' | 'archived';
  historical_label: string;
  customer_id: string;
  note: string;
  assigned_email: string;
  periods: DemoV2Period[];
  events: DemoV2Event[];
}

export interface DemoV2Receipt {
  id: string;
  reference: string;
  method: string;
  amount_xof: number;
  store: boolean;
  correction: string | null;
  refunded: number;
}

export interface DemoV2Allocation {
  id: string;
  period_id: string;
  receipt_id: string;
  amount_xof: number;
  reversal: string | null;
}

export interface DemoRegisterRow {
  id: string;
  last_name: string;
  first_name: string;
  phone: string;
  assigned_email: string;
  service: string;
  starts_on: string;
  months: number;
  expires_on: string;
  note: string;
  archived: boolean;
  updated_at: string;
  imported_subscription_id: string | null;
}

export interface DemoDirectAccount {
  method: DirectMethod;
  recipient: string;
  holder: string;
  enabled: boolean;
}

export interface DemoDirectRequest {
  id: string;
  token: string;
  requestId: string;
  name: string;
  phone: string;
  method: DirectMethod;
  recipient: string;
  holder: string;
  amount: number;
  reference: string;
  createdAt: string;
  expiresAt: string;
  proofSubmitted: boolean;
  proofMime: 'image/png' | 'image/jpeg' | null;
  proofBase64: string | null;
  items: {product_id: string; product_name: string; duration: string; quantity: number; unit_price: number}[];
  orderId: string | null;
}

export interface DemoSupplierAllocation {
  itemId: string;
  expenseId: string;
  allocationId: string;
  revision: number;
  amount: number;
  reason: string;
}

export interface DemoOfferContent {
  id: string;
  description: string;
  mime: 'image/png' | 'image/jpeg';
  logo: string;
  published: boolean;
}

export interface DemoAuditRow {
  id: string;
  actor: string;
  action: string;
  entity_id: string;
  created_at: string;
}

export interface DemoDatabase {
  seedDate: string;
  customers: DemoCustomer[];
  products: CatalogueProduct[];
  prices: CataloguePrice[];
  historicalOffers: HistoricalState[];
  offerContents: Record<string, DemoOfferContent>;
  priceDrafts: Record<string, DraftRevision[]>;
  candidates: {meta: CandidateHistoryRow; snapshot: Candidate}[];
  orders: DemoOrder[];
  orderItems: DemoOrderItem[];
  payments: DemoPayment[];
  storeSubscriptions: DemoStoreSubscription[];
  v2Subscriptions: DemoV2Subscription[];
  v2Receipts: DemoV2Receipt[];
  v2Allocations: DemoV2Allocation[];
  registerRows: DemoRegisterRow[];
  importedStoreSubIds: Record<string, string>;
  importedLocalLegacyIds: Record<string, string>;
  directPublicEnabled: boolean;
  directAccounts: DemoDirectAccount[];
  directRequests: DemoDirectRequest[];
  expenses: Expense[];
  supplierAllocations: DemoSupplierAllocation[];
  confirmedCostItems: Record<string, string>;
  audit: DemoAuditRow[];
  processedRequests: Record<string, string>;
}

export function createDemoDatabase(today = utcToday()): DemoDatabase {
  const isoAt = (deltaDays: number, hour = '10:15:00Z') => `${shiftUtcDays(today, deltaDays)}T${hour}`;

  const products: CatalogueProduct[] = SERVICES_DATA.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    active: true,
    availability: 'available',
    base_price: s.basePrice,
    base_duration: s.duration,
  }));

  const prices: CataloguePrice[] = SERVICES_DATA.flatMap((s) =>
    durationOptions(s).map((o) => ({
      product_id: s.id,
      duration: o.label,
      unit_price: unitPriceFor(s, o),
      months: MONTHS_BY_LABEL[o.label] ?? null,
      active: true,
    })),
  );

  // Add 1 dynamic offer created in Manager and published on JC Store
  products.push({
    id: DEMO_DYNAMIC_OFFER_ID,
    name: 'Perplexity Pro (Démo)',
    category: 'ai',
    active: true,
    availability: 'available',
    base_price: 5500,
    base_duration: '1 mois',
  });
  prices.push(
    {product_id: DEMO_DYNAMIC_OFFER_ID, duration: '1 mois', unit_price: 5500, months: 1, active: true},
    {product_id: DEMO_DYNAMIC_OFFER_ID, duration: '3 mois', unit_price: 15500, months: 3, active: true},
  );

  const historicalOffers: HistoricalState[] = SERVICES_DATA.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    baseDuration: s.duration,
    basePrice: s.basePrice,
    availability: 'available',
    active: true,
    description: null,
    logo: null,
    mime: null,
    formulas: durationOptions(s).map((o) => ({
      label: o.label,
      months: MONTHS_BY_LABEL[o.label] ?? null,
      price: unitPriceFor(s, o),
      active: true,
    })),
  }));

  const offerContents: Record<string, DemoOfferContent> = {
    [DEMO_DYNAMIC_OFFER_ID]: {
      id: DEMO_DYNAMIC_OFFER_ID,
      description:
        'Offre fictive de démonstration créée depuis JC Manager et publiée dynamiquement dans JC Store pour prévisualiser le catalogue étendu.',
      mime: 'image/png',
      logo: DEMO_SAMPLE_PNG_BASE64,
      published: true,
    },
  };

  // Fictional customers (Ouagadougou / Bobo-Dioulasso demo personas)
  const c1 = 'c0000001-0000-4000-8000-000000000001';
  const c2 = 'c0000002-0000-4000-8000-000000000002';
  const c3 = 'c0000003-0000-4000-8000-000000000003';
  const c4 = 'c0000004-0000-4000-8000-000000000004';
  const c5 = 'c0000005-0000-4000-8000-000000000005';
  const c6 = 'c0000006-0000-4000-8000-000000000006';
  const c7 = 'c0000007-0000-4000-8000-000000000007';

  const customers: DemoCustomer[] = [
    {id: c1, name: 'Ouédraogo Aminata', phone: '+22670001001', archived_at: null, created_at: isoAt(-42)},
    {id: c2, name: 'Kaboré Issouf', phone: '+22670001002', archived_at: null, created_at: isoAt(-35)},
    {id: c3, name: 'Sawadogo Mariam', phone: '+22670001003', archived_at: null, created_at: isoAt(-28)},
    {id: c4, name: 'Traoré Abdoulaye', phone: '+22670001004', archived_at: null, created_at: isoAt(-19)},
    {id: c5, name: 'Zongo Clarisse', phone: '+22670001005', archived_at: null, created_at: isoAt(-12)},
    {id: c6, name: 'Compaoré Moussa', phone: '+22670001006', archived_at: null, created_at: isoAt(-5)},
    {id: c7, name: 'Diallo Fatimata (Archivé)', phone: '+22670001007', archived_at: isoAt(-10), created_at: isoAt(-60)},
  ];

  // Orders spanning all statuses
  const o1 = '00000001-0000-4000-8000-000000000001'; // fulfilled (Netflix + Spotify)
  const o2 = '00000002-0000-4000-8000-000000000002'; // fulfilled (ChatGPT Plus)
  const o3 = '00000003-0000-4000-8000-000000000003'; // fulfilled (Canva Pro 1 an)
  const o4 = '00000004-0000-4000-8000-000000000004'; // confirmed, partially paid (balance > 0)
  const o5 = '00000005-0000-4000-8000-000000000005'; // confirmed, fully paid -> ready for delivery!
  const o6 = '00000006-0000-4000-8000-000000000006'; // pending -> à confirmer
  const o7 = '00000007-0000-4000-8000-000000000007'; // cancelled

  const orders: DemoOrder[] = [
    {id: o6, customer_id: c6, status: 'pending', total: 10000, created_at: isoAt(-1, '09:30:00Z')},
    {id: o5, customer_id: c5, status: 'confirmed', total: 6500, created_at: isoAt(-2, '14:10:00Z')},
    {id: o4, customer_id: c4, status: 'confirmed', total: 16500, created_at: isoAt(-3, '11:45:00Z')},
    {id: o3, customer_id: c3, status: 'fulfilled', total: 12000, created_at: isoAt(-4, '16:20:00Z')},
    {id: o2, customer_id: c2, status: 'fulfilled', total: 7000, created_at: isoAt(-6, '08:50:00Z')},
    {id: o1, customer_id: c1, status: 'fulfilled', total: 6500, created_at: isoAt(-8, '12:00:00Z')},
    {id: o7, customer_id: c3, status: 'cancelled', total: 3500, created_at: isoAt(-15, '17:05:00Z')},
  ];

  const oi1 = '10000001-0000-4000-8000-000000000001';
  const oi2 = '10000002-0000-4000-8000-000000000002';
  const oi3 = '10000003-0000-4000-8000-000000000003';
  const oi4 = '10000004-0000-4000-8000-000000000004';
  const oi5 = '10000005-0000-4000-8000-000000000005';
  const oi6 = '10000006-0000-4000-8000-000000000006';
  const oi7 = '10000007-0000-4000-8000-000000000007';
  const oi8 = '10000008-0000-4000-8000-000000000008';

  const orderItems: DemoOrderItem[] = [
    {
      id: oi1,
      order_id: o1,
      product_id: 'netflix',
      product_name: 'Netflix Premium UHD 4K',
      duration: '1 mois',
      months: 1,
      quantity: 2,
      unit_price: 2500,
      line_total: 5000,
    },
    {
      id: oi2,
      order_id: o1,
      product_id: 'spotify',
      product_name: 'Spotify Premium',
      duration: '1 mois',
      months: 1,
      quantity: 1,
      unit_price: 1500,
      line_total: 1500,
    },
    {
      id: oi3,
      order_id: o2,
      product_id: 'chatgpt',
      product_name: 'ChatGPT Plus & Pro (compte partagé)',
      duration: '1 mois',
      months: 1,
      quantity: 1,
      unit_price: 7000,
      line_total: 7000,
    },
    {
      id: oi4,
      order_id: o3,
      product_id: 'canva',
      product_name: 'Canva Pro Éducation / Équipe',
      duration: '1 an (365 jours)',
      months: 12,
      quantity: 1,
      unit_price: 12000,
      line_total: 12000,
    },
    {
      id: oi5,
      order_id: o4,
      product_id: 'cursor-pro',
      product_name: 'Cursor Pro',
      duration: '1 mois',
      months: 1,
      quantity: 1,
      unit_price: 16500,
      line_total: 16500,
    },
    {
      id: oi6,
      order_id: o5,
      product_id: 'claude',
      product_name: 'Claude Pro (compte partagé)',
      duration: '1 mois',
      months: 1,
      quantity: 1,
      unit_price: 6500,
      line_total: 6500,
    },
    {
      id: oi7,
      order_id: o6,
      product_id: 'capcut',
      product_name: 'CapCut Pro',
      duration: '1 mois',
      months: 1,
      quantity: 2,
      unit_price: 5000,
      line_total: 10000,
    },
    {
      id: oi8,
      order_id: o7,
      product_id: 'prime',
      product_name: 'Amazon Prime Video HD',
      duration: '1 mois',
      months: 1,
      quantity: 1,
      unit_price: 3500,
      line_total: 3500,
    },
  ];

  const pay1 = '20000001-0000-4000-8000-000000000001';
  const pay2 = '20000002-0000-4000-8000-000000000002';
  const pay3 = '20000003-0000-4000-8000-000000000003';
  const pay4 = '20000004-0000-4000-8000-000000000004';
  const pay5 = '20000005-0000-4000-8000-000000000005';

  const payments: DemoPayment[] = [
    {id: pay5, order_id: o5, amount: 6500, method: 'wave', reference: 'WV-DEMO-2026-005', verified_at: isoAt(-2, '15:00:00Z')},
    {id: pay4, order_id: o4, amount: 10000, method: 'orange', reference: 'OM-DEMO-2026-004', verified_at: isoAt(-3, '12:30:00Z')},
    {id: pay3, order_id: o3, amount: 12000, method: 'moov', reference: 'MV-DEMO-2026-003', verified_at: isoAt(-4, '16:40:00Z')},
    {id: pay2, order_id: o2, amount: 7000, method: 'wave', reference: 'WV-DEMO-2026-002', verified_at: isoAt(-6, '09:10:00Z')},
    {id: pay1, order_id: o1, amount: 6500, method: 'orange', reference: 'OM-DEMO-2026-001', verified_at: isoAt(-8, '12:30:00Z')},
  ];

  // Store subscriptions linked to fulfilled order items (oi1 has qty 2, only unit 1 activated so unit 2 can be activated in UI!)
  const ss1 = '30000001-0000-4000-8000-000000000001';
  const ss2 = '30000002-0000-4000-8000-000000000002';
  const ss3 = '30000003-0000-4000-8000-000000000003';
  const ss4 = '30000004-0000-4000-8000-000000000004';

  const storeSubscriptions: DemoStoreSubscription[] = [
    {id: ss1, order_item_id: oi1, unit_number: 1, starts_on: shiftUtcDays(today, -27), expires_on: shiftUtcDays(today, 3)}, // due soon
    {id: ss2, order_item_id: oi2, unit_number: 1, starts_on: shiftUtcDays(today, -35), expires_on: shiftUtcDays(today, -4)}, // expired (within 30d renewal window)
    {id: ss3, order_item_id: oi3, unit_number: 1, starts_on: shiftUtcDays(today, -6), expires_on: shiftUtcDays(today, 24)}, // active
    {id: ss4, order_item_id: oi4, unit_number: 1, starts_on: shiftUtcDays(today, 2), expires_on: shiftUtcDays(today, 367)}, // planned
  ];

  // Canonical V2 Subscriptions
  const v2s1 = '40000001-0000-4000-8000-000000000001';
  const v2s2 = '40000002-0000-4000-8000-000000000002';
  const v2s3 = '40000003-0000-4000-8000-000000000003';
  const v2s4 = '40000004-0000-4000-8000-000000000004';
  const v2s5 = '40000005-0000-4000-8000-000000000005';
  const v2s6 = '40000006-0000-4000-8000-000000000006';
  const v2s7 = '40000007-0000-4000-8000-000000000007';

  const p1 = '41000001-0000-4000-8000-000000000001';
  const p2 = '41000002-0000-4000-8000-000000000002';
  const p3 = '41000003-0000-4000-8000-000000000003';
  const p4 = '41000004-0000-4000-8000-000000000004';
  const p5 = '41000005-0000-4000-8000-000000000005';
  const p6 = '41000006-0000-4000-8000-000000000006';
  const p7 = '41000007-0000-4000-8000-000000000007';
  const p8 = '41000008-0000-4000-8000-000000000008';

  const v2Subscriptions: DemoV2Subscription[] = [
    {
      id: v2s1,
      source: 'manual',
      state: 'open',
      historical_label: 'Netflix Premium (4K UHD) — 1 mois',
      customer_id: c1,
      note: 'Profil 2 attribué · client fidèle',
      assigned_email: 'profil.demo1@jc-demo.invalid',
      periods: [
        {
          id: p1,
          starts_on: shiftUtcDays(today, -58),
          ends_on: shiftUtcDays(today, -28),
          activation_state: 'activated',
          activated_at: isoAt(-58),
          previous_period_id: null,
          agreed_price_xof: 2500,
          product_id: 'netflix',
          formula_label: '1 mois',
          catalogue_price: 3000,
          formula_version: 1,
        },
        {
          id: p2,
          starts_on: shiftUtcDays(today, -28),
          ends_on: shiftUtcDays(today, 2), // due soon (<= 3 days)
          activation_state: 'activated',
          activated_at: isoAt(-28),
          previous_period_id: p1,
          agreed_price_xof: 2500,
          product_id: 'netflix',
          formula_label: '1 mois',
          catalogue_price: 3000,
          formula_version: 1,
        },
      ],
      events: [
        {id: '42000001-0000-4000-8000-000000000001', kind: 'created', occurred_at: isoAt(-58)},
        {id: '42000002-0000-4000-8000-000000000002', kind: 'renewed', occurred_at: isoAt(-28)},
        {id: '42000003-0000-4000-8000-000000000003', kind: 'activated', occurred_at: isoAt(-28)},
      ],
    },
    {
      id: v2s2,
      source: 'store',
      state: 'open',
      historical_label: 'ChatGPT Plus — 1 mois',
      customer_id: c2,
      note: 'Issu commande Store',
      assigned_email: 'ia.demo2@jc-demo.invalid',
      periods: [
        {
          id: p3,
          starts_on: shiftUtcDays(today, -6),
          ends_on: shiftUtcDays(today, 24), // active
          activation_state: 'activated',
          activated_at: isoAt(-6),
          previous_period_id: null,
          agreed_price_xof: 7000,
          product_id: 'chatgpt',
          formula_label: '1 mois',
          catalogue_price: 4000,
          formula_version: 1,
        },
      ],
      events: [
        {id: '42000004-0000-4000-8000-000000000004', kind: 'imported', occurred_at: isoAt(-6)},
        {id: '42000005-0000-4000-8000-000000000005', kind: 'activated', occurred_at: isoAt(-6)},
      ],
    },
    {
      id: v2s3,
      source: 'manual',
      state: 'open',
      historical_label: 'Spotify Premium — 1 mois',
      customer_id: c3,
      note: 'À relancer sous 24h',
      assigned_email: 'musique.demo3@jc-demo.invalid',
      periods: [
        {
          id: p4,
          starts_on: shiftUtcDays(today, -29),
          ends_on: shiftUtcDays(today, 1), // due soon within 1 day
          activation_state: 'activated',
          activated_at: isoAt(-29),
          previous_period_id: null,
          agreed_price_xof: 1500,
          product_id: 'spotify',
          formula_label: '1 mois',
          catalogue_price: 2000,
          formula_version: 1,
        },
      ],
      events: [{id: '42000006-0000-4000-8000-000000000006', kind: 'created', occurred_at: isoAt(-29)}],
    },
    {
      id: v2s4,
      source: 'migration',
      state: 'open',
      historical_label: 'Canva Pro — 1 an',
      customer_id: c4,
      note: 'Repris de l’ancien registre',
      assigned_email: 'design.demo4@jc-demo.invalid',
      periods: [
        {
          id: p5,
          starts_on: shiftUtcDays(today, -95),
          ends_on: shiftUtcDays(today, -5), // expired
          activation_state: 'activated',
          activated_at: isoAt(-95),
          previous_period_id: null,
          agreed_price_xof: null,
          product_id: 'canva',
          formula_label: '1 an (365 jours)',
          catalogue_price: 5000,
          formula_version: 1,
        },
      ],
      events: [{id: '42000007-0000-4000-8000-000000000007', kind: 'imported', occurred_at: isoAt(-15)}],
    },
    {
      id: v2s5,
      source: 'manual',
      state: 'open',
      historical_label: 'Claude Pro — 1 mois',
      customer_id: c5,
      note: 'Activation en cours de livraison',
      assigned_email: '',
      periods: [
        {
          id: p6,
          starts_on: today,
          ends_on: shiftUtcDays(today, 30), // pending_activation
          activation_state: 'pending',
          activated_at: null,
          previous_period_id: null,
          agreed_price_xof: 6500,
          product_id: 'claude',
          formula_label: '1 mois',
          catalogue_price: 4000,
          formula_version: 1,
        },
      ],
      events: [{id: '42000008-0000-4000-8000-000000000008', kind: 'created', occurred_at: isoAt(0)}],
    },
    {
      id: v2s6,
      source: 'manual',
      state: 'open',
      historical_label: 'Microsoft Office 365 — 1 an',
      customer_id: c6,
      note: 'Activation planifiée',
      assigned_email: 'office.demo6@jc-demo.invalid',
      periods: [
        {
          id: p7,
          starts_on: shiftUtcDays(today, 5),
          ends_on: shiftUtcDays(today, 370), // planned
          activation_state: 'activated',
          activated_at: isoAt(-1),
          previous_period_id: null,
          agreed_price_xof: 10000,
          product_id: 'microsoft-office-365',
          formula_label: '1 an (365 jours)',
          catalogue_price: 10000,
          formula_version: 1,
        },
      ],
      events: [{id: '42000009-0000-4000-8000-000000000009', kind: 'created', occurred_at: isoAt(-1)}],
    },
    {
      id: v2s7,
      source: 'legacy_local',
      state: 'archived',
      historical_label: 'Amazon Prime Video — 1 mois',
      customer_id: c7,
      note: 'Abonnement archivé (démo)',
      assigned_email: '',
      periods: [
        {
          id: p8,
          starts_on: shiftUtcDays(today, -70),
          ends_on: shiftUtcDays(today, -40),
          activation_state: 'activated',
          activated_at: isoAt(-70),
          previous_period_id: null,
          agreed_price_xof: 3500,
          product_id: 'prime',
          formula_label: '1 mois',
          catalogue_price: 2500,
          formula_version: 1,
        },
      ],
      events: [
        {id: '42000010-0000-4000-8000-000000000010', kind: 'imported', occurred_at: isoAt(-70)},
        {id: '42000011-0000-4000-8000-000000000011', kind: 'archived', occurred_at: isoAt(-10)},
      ],
    },
  ];

  // V2 Period Finance receipts & allocations
  const rMan1 = '43000001-0000-4000-8000-000000000001';
  const rMan2 = '43000002-0000-4000-8000-000000000002';
  const rSto1 = '43000003-0000-4000-8000-000000000003';
  const v2Receipts: DemoV2Receipt[] = [
    {id: rMan1, reference: 'WV-MAN-2026-101', method: 'wave', amount_xof: 5000, store: false, correction: null, refunded: 0},
    {id: rMan2, reference: 'OM-MAN-2026-102', method: 'orange', amount_xof: 10000, store: false, correction: null, refunded: 0},
    {id: rSto1, reference: 'WV-DEMO-2026-002', method: 'wave', amount_xof: 7000, store: true, correction: null, refunded: 0},
  ];
  const v2Allocations: DemoV2Allocation[] = [
    {id: '44000001-0000-4000-8000-000000000001', period_id: p2, receipt_id: rMan1, amount_xof: 2500, reversal: null},
    {id: '44000002-0000-4000-8000-000000000002', period_id: p3, receipt_id: rSto1, amount_xof: 7000, reversal: null},
    {id: '44000003-0000-4000-8000-000000000003', period_id: p4, receipt_id: rMan1, amount_xof: 1500, reversal: null},
  ];

  // Legacy subscription register rows
  const registerRows: DemoRegisterRow[] = [
    {
      id: '50000001-0000-4000-8000-000000000001',
      last_name: 'Sanou',
      first_name: 'Boureima',
      phone: '+22670002001',
      assigned_email: 'sanou.demo@jc-demo.invalid',
      service: 'Netflix Premium 4K',
      starts_on: shiftUtcDays(today, -26),
      months: 1,
      expires_on: shiftUtcDays(today, 4),
      note: 'Renouvellement mensuel habituel',
      archived: false,
      updated_at: isoAt(-26),
      imported_subscription_id: null,
    },
    {
      id: '50000002-0000-4000-8000-000000000002',
      last_name: 'Ilboudo',
      first_name: 'Nadine',
      phone: '+22670002002',
      assigned_email: 'nadine.demo@jc-demo.invalid',
      service: 'YouTube Premium',
      starts_on: shiftUtcDays(today, -34),
      months: 1,
      expires_on: shiftUtcDays(today, -3),
      note: 'Échéance dépassée à contacter',
      archived: false,
      updated_at: isoAt(-34),
      imported_subscription_id: null,
    },
    {
      id: '50000003-0000-4000-8000-000000000003',
      last_name: 'Bambara',
      first_name: 'Séverin',
      phone: '+22670002003',
      assigned_email: '',
      service: 'ChatGPT Plus',
      starts_on: shiftUtcDays(today, -10),
      months: 1,
      expires_on: shiftUtcDays(today, 20),
      note: 'Actif',
      archived: false,
      updated_at: isoAt(-10),
      imported_subscription_id: null,
    },
    {
      id: '50000004-0000-4000-8000-000000000004',
      last_name: 'Konombo',
      first_name: 'Awa',
      phone: '+22670002004',
      assigned_email: '',
      service: 'Disney+ Standard',
      starts_on: shiftUtcDays(today, -65),
      months: 1,
      expires_on: shiftUtcDays(today, -35),
      note: 'Ancienne fiche archivée',
      archived: true,
      updated_at: isoAt(-30),
      imported_subscription_id: v2s4,
    },
  ];

  // Direct payment accounts & requests (matching the 3 well-known demo tokens)
  const directAccounts: DemoDirectAccount[] = [
    {method: 'wave', recipient: '+22670000101', holder: 'JC Services (Démo Wave)', enabled: true},
    {method: 'orange', recipient: '+22670000102', holder: 'JC Services (Démo Orange)', enabled: true},
    {method: 'moov', recipient: '+22670000103', holder: 'JC Services (Démo Moov)', enabled: true},
    {method: 'mtn', recipient: '+22670000104', holder: 'JC Services (Démo MTN)', enabled: true},
  ];

  const directRequests: DemoDirectRequest[] = [
    {
      id: '60000001-0000-4000-8000-000000000001',
      token: DEMO_PAYMENT_TOKENS.pending,
      requestId: 'REQ-DEMO-001',
      name: 'Tapsoba Franck',
      phone: '+22670003001',
      method: 'wave',
      recipient: '+22670000101',
      holder: 'JC Services (Démo Wave)',
      amount: 7000,
      reference: '',
      createdAt: isoAt(0, '09:00:00Z'),
      expiresAt: isoAt(2, '09:00:00Z'),
      proofSubmitted: false,
      proofMime: null,
      proofBase64: null,
      items: [
        {product_id: 'netflix', product_name: 'Netflix Premium UHD 4K', duration: '1 mois', quantity: 1, unit_price: 3000},
        {product_id: 'chatgpt', product_name: 'ChatGPT Plus & Pro (compte partagé)', duration: '1 mois', quantity: 1, unit_price: 4000},
      ],
      orderId: null,
    },
    {
      id: '60000002-0000-4000-8000-000000000002',
      token: DEMO_PAYMENT_TOKENS.submitted,
      requestId: 'REQ-DEMO-002',
      name: 'Ouattara Salif',
      phone: '+22670003002',
      method: 'orange',
      recipient: '+22670000102',
      holder: 'JC Services (Démo Orange)',
      amount: 5000,
      reference: 'OM261211.DEMO.9841',
      createdAt: isoAt(-1, '15:20:00Z'),
      expiresAt: isoAt(1, '15:20:00Z'),
      proofSubmitted: true,
      proofMime: 'image/png',
      proofBase64: DEMO_SAMPLE_PNG_BASE64,
      items: [
        {product_id: 'canva', product_name: 'Canva Pro Éducation / Équipe', duration: '1 an (365 jours)', quantity: 1, unit_price: 5000},
      ],
      orderId: null,
    },
    {
      id: '60000003-0000-4000-8000-000000000003',
      token: DEMO_PAYMENT_TOKENS.verified,
      requestId: 'REQ-DEMO-003',
      name: 'Ouédraogo Aminata',
      phone: '+22670001001',
      method: 'wave',
      recipient: '+22670000101',
      holder: 'JC Services (Démo Wave)',
      amount: 6500,
      reference: 'WV261203.DEMO.4412',
      createdAt: isoAt(-8, '11:40:00Z'),
      expiresAt: isoAt(-6, '11:40:00Z'),
      proofSubmitted: true,
      proofMime: 'image/png',
      proofBase64: DEMO_SAMPLE_PNG_BASE64,
      items: [
        {product_id: 'netflix', product_name: 'Netflix Premium UHD 4K', duration: '1 mois', quantity: 2, unit_price: 2500},
        {product_id: 'spotify', product_name: 'Spotify Premium', duration: '1 mois', quantity: 1, unit_price: 1500},
      ],
      orderId: o1,
    },
  ];

  // Expenses & supplier cost allocations (dates within current month or recent days so default filter shows data!)
  const monthStart = today.slice(0, 7) + '-01';
  const clampInMonth = (deltaDays: number) => {
    const candidate = shiftUtcDays(today, deltaDays);
    return candidate < monthStart ? monthStart : candidate;
  };

  const e1 = '70000001-0000-4000-8000-000000000001';
  const e2 = '70000002-0000-4000-8000-000000000002';
  const e3 = '70000003-0000-4000-8000-000000000003';
  const e4 = '70000004-0000-4000-8000-000000000004';
  const e5 = '70000005-0000-4000-8000-000000000005';
  const e6 = '70000006-0000-4000-8000-000000000006';

  const expenses: Expense[] = [
    {
      id: e1,
      amount: 12000,
      category: 'supplier' as ExpenseCategory,
      paid_on: clampInMonth(-7),
      description: 'Lot comptes streaming & musique fournisseur A',
      reference: 'SUP-DEMO-001',
      voided_at: null,
      void_reason: null,
    },
    {
      id: e2,
      amount: 8500,
      category: 'supplier' as ExpenseCategory,
      paid_on: clampInMonth(-5),
      description: 'Approvisionnement licences IA & Design',
      reference: 'SUP-DEMO-002',
      voided_at: null,
      void_reason: null,
    },
    {
      id: e3,
      amount: 3000,
      category: 'communication' as ExpenseCategory,
      paid_on: clampInMonth(-4),
      description: 'Forfait internet et WhatsApp Business',
      reference: 'COM-DEMO-003',
      voided_at: null,
      void_reason: null,
    },
    {
      id: e4,
      amount: 4500,
      category: 'marketing' as ExpenseCategory,
      paid_on: clampInMonth(-2),
      description: 'Campagne visuels réseaux sociaux',
      reference: 'MKT-DEMO-004',
      voided_at: null,
      void_reason: null,
    },
    {
      id: e5,
      amount: 2000,
      category: 'hosting' as ExpenseCategory,
      paid_on: clampInMonth(-1),
      description: 'Nom de domaine annuel (mensualisé)',
      reference: 'HST-DEMO-005',
      voided_at: null,
      void_reason: null,
    },
    {
      id: e6,
      amount: 1500,
      category: 'other' as ExpenseCategory,
      paid_on: clampInMonth(-3),
      description: 'Doublon de saisie annulé (exemple)',
      reference: 'ERR-DEMO-006',
      voided_at: isoAt(-3, '16:00:00Z'),
      void_reason: 'Erreur de saisie en double',
    },
  ];

  // Also ensure fulfilled orders created_at fall within the current month when possible so profitability shows results immediately
  orders.forEach((o) => {
    if (o.status === 'fulfilled' && o.created_at.slice(0, 10) < monthStart) {
      o.created_at = `${monthStart}T10:00:00Z`;
    }
  });
  payments.forEach((p) => {
    if (p.verified_at.slice(0, 10) < monthStart) {
      p.verified_at = `${monthStart}T12:00:00Z`;
    }
  });

  const supplierAllocations: DemoSupplierAllocation[] = [
    {
      itemId: oi1,
      expenseId: e1,
      allocationId: '71000001-0000-4000-8000-000000000001',
      revision: 1,
      amount: 3200,
      reason: 'Coût direct 2 profils Netflix 1 mois',
    },
    {
      itemId: oi2,
      expenseId: e1,
      allocationId: '71000002-0000-4000-8000-000000000002',
      revision: 1,
      amount: 900,
      reason: 'Coût direct Spotify 1 mois',
    },
    {
      itemId: oi3,
      expenseId: e2,
      allocationId: '71000003-0000-4000-8000-000000000003',
      revision: 1,
      amount: 4800,
      reason: 'Coût direct ChatGPT Plus 1 mois',
    },
  ];

  // oi1, oi2, oi3 confirmed; oi4 left unconfirmed so partial coverage & confirmation workflow can both be previewed!
  const confirmedCostItems: Record<string, string> = {
    [oi1]: 'Coûts vérifiés sur facture SUP-DEMO-001',
    [oi2]: 'Coûts vérifiés sur facture SUP-DEMO-001',
    [oi3]: 'Coûts vérifiés sur facture SUP-DEMO-002',
  };

  // Price draft example on netflix / 1 mois
  const netflixService = SERVICES_DATA.find((s) => s.id === 'netflix')!;
  const priceDrafts: Record<string, DraftRevision[]> = {
    'netflix::1 mois': [
      {
        revision: 1,
        basePrice: netflixService.basePrice,
        proposedPrice: netflixService.basePrice + 200,
        reason: 'Simulation tarifaire de démonstration',
        createdAt: isoAt(-3),
      },
    ],
  };

  // One archived catalogue candidate snapshot (valid against candidateReport)
  const demoCandidateSnapshot: Candidate = {
    parentId: null,
    products: SERVICES_DATA.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      base_duration: s.duration,
      base_price: s.basePrice,
      active: true,
      availability: 'available',
    })),
    prices: SERVICES_DATA.flatMap((s) =>
      durationOptions(s).map((o) => {
        const live = unitPriceFor(s, o);
        const proposed = s.id === netflixService.id ? Math.round((netflixService.basePrice + 200) * o.multiplier) : live;
        return {
          product_id: s.id,
          duration: o.label,
          months: MONTHS_BY_LABEL[o.label] ?? null,
          active: true,
          live_price: live,
          candidate_price: proposed,
          revision: s.id === netflixService.id ? 1 : 0,
          conflict: false,
        };
      }),
    ),
  };

  const candId = '80000001-0000-4000-8000-000000000001';
  const candidates: {meta: CandidateHistoryRow; snapshot: Candidate}[] = [
    {
      meta: {
        id: candId,
        createdAt: isoAt(-2),
        reason: 'Simulation tarifaire Netflix (archive démo)',
        parentId: null,
        changes: durationOptions(netflixService).length,
      },
      snapshot: demoCandidateSnapshot,
    },
  ];

  const audit: DemoAuditRow[] = [
    {id: '90000001-0000-4000-8000-000000000001', actor: DEMO_ACTOR_OWNER, action: 'order.created', entity_id: o6, created_at: isoAt(-1, '09:30:00Z')},
    {id: '90000002-0000-4000-8000-000000000002', actor: DEMO_ACTOR_OWNER, action: 'payment.manually_verified', entity_id: pay5, created_at: isoAt(-2, '15:00:00Z')},
    {id: '90000003-0000-4000-8000-000000000003', actor: DEMO_ACTOR_OWNER, action: 'catalogue.candidate_created', entity_id: candId, created_at: isoAt(-2, '13:00:00Z')},
    {id: '90000004-0000-4000-8000-000000000004', actor: DEMO_ACTOR_OWNER, action: 'expense.recorded', entity_id: e4, created_at: isoAt(-2, '11:00:00Z')},
    {id: '90000005-0000-4000-8000-000000000005', actor: DEMO_ACTOR_OWNER, action: 'expense.voided', entity_id: e6, created_at: isoAt(-3, '16:00:00Z')},
    {id: '90000006-0000-4000-8000-000000000006', actor: DEMO_ACTOR_OPERATOR, action: 'order.confirmed', entity_id: o4, created_at: isoAt(-3, '11:50:00Z')},
    {id: '90000007-0000-4000-8000-000000000007', actor: DEMO_ACTOR_OWNER, action: 'order.fulfilled', entity_id: o3, created_at: isoAt(-4, '16:45:00Z')},
    {id: '90000008-0000-4000-8000-000000000008', actor: DEMO_ACTOR_OWNER, action: 'subscription.activated', entity_id: ss3, created_at: isoAt(-6, '09:30:00Z')},
    {id: '90000009-0000-4000-8000-000000000009', actor: DEMO_ACTOR_OWNER, action: 'customer.created', entity_id: c6, created_at: isoAt(-5, '10:00:00Z')},
  ];

  return {
    seedDate: today,
    customers,
    products,
    prices,
    historicalOffers,
    offerContents,
    priceDrafts,
    candidates,
    orders,
    orderItems,
    payments,
    storeSubscriptions,
    v2Subscriptions,
    v2Receipts,
    v2Allocations,
    registerRows,
    importedStoreSubIds: {[ss3]: v2s2},
    importedLocalLegacyIds: {},
    directPublicEnabled: true,
    directAccounts,
    directRequests,
    expenses,
    supplierAllocations,
    confirmedCostItems,
    audit,
    processedRequests: {},
  };
}

export function createDemoLocalData(today = utcToday()): LocalData {
  const lc1 = 'a0000001-0000-4000-8000-000000000001';
  const lc2 = 'a0000002-0000-4000-8000-000000000002';
  const lc3 = 'a0000003-0000-4000-8000-000000000003';
  const ls1 = 'b0000001-0000-4000-8000-000000000001';
  const ls2 = 'b0000002-0000-4000-8000-000000000002';
  const ls3 = 'b0000003-0000-4000-8000-000000000003';
  const ls4 = 'b0000004-0000-4000-8000-000000000004';
  return {
    version: 1,
    clients: [
      {id: lc1, name: 'Kientéga', firstName: 'Sébastien', email: 'sebastien.demo@jc-demo.invalid', phone: '+22670004001', note: 'Client local de démonstration'},
      {id: lc2, name: 'Bationo', firstName: 'Estelle', email: 'estelle.demo@jc-demo.invalid', phone: '+22670004002', note: 'Préfère Wave'},
      {id: lc3, name: 'Nikièma', firstName: 'Harouna', email: '', phone: '+22670004003', note: 'Abonnement bureautique'},
    ],
    sales: [
      {id: ls1, clientId: lc1, offer: 'Netflix Premium 4K', amount: 2500, paid: 2500, startsOn: shiftUtcDays(today, -58), months: 1, due: shiftUtcDays(today, -28)},
      {id: ls2, clientId: lc1, offer: 'Netflix Premium 4K', amount: 2500, paid: 2500, startsOn: shiftUtcDays(today, -28), months: 1, due: shiftUtcDays(today, 2), renewalOf: ls1},
      {id: ls3, clientId: lc2, offer: 'ChatGPT Plus', amount: 7000, paid: 5000, startsOn: shiftUtcDays(today, -35), months: 1, due: shiftUtcDays(today, -5)},
      {id: ls4, clientId: lc3, offer: 'Canva Pro 1 an', amount: 12000, paid: 12000, startsOn: shiftUtcDays(today, -12), months: 12, due: shiftUtcDays(today, 353)},
    ],
  };
}
