import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Interactive local preview client for JC Manager.
 * Strictly used in development mode (`import.meta.env.DEV`).
 * Mirrors the exact Supabase table columns and RPC response shapes used by
 * JC Manager Clients & Subscriptions V2.
 */

interface PreviewCustomer {
  id: string;
  name: string;
  phone: string;
  active: boolean;
  archived_at: string | null;
  trashed_at: string | null;
  trash_from: 'active' | 'archived' | null;
  created_at: string;
}

interface PreviewProduct {
  id: string;
  name: string;
  category: string;
  active: boolean;
  availability: string;
  base_price: number;
  base_duration: string;
}

interface PreviewPromotion {
  id: string;
  version: number;
  name: string;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  discount: { kind: 'percent' | 'fixed'; value: number };
  targets: { productId: string; duration: string }[];
  history: {
    version: number;
    name: string;
    enabled: boolean;
    startsAt: string;
    endsAt: string;
    discount: { kind: 'percent' | 'fixed'; value: number };
    targets: { productId: string; duration: string }[];
  }[];
}

interface PreviewPrice {
  id: string;
  product_id: string;
  duration: string;
  months: number;
  unit_price: number;
  active: boolean;
}

interface PreviewPeriod {
  id: string;
  starts_on: string;
  ends_on: string;
  activation_state: 'activated' | 'pending' | 'cancelled';
  activated_at: string | null;
  previous_period_id: string | null;
  agreed_price_xof: number | null;
  formula_label: string | null;
  catalogue_price: number | null;
  formula_version: number | null;
  trashed_at: string | null;
  created_at: string;
}

interface PreviewEvent {
  id: string;
  kind: string;
  occurred_at: string;
}

interface PreviewSubscription {
  id: string;
  customer_id: string;
  historical_label: string;
  source: 'manual' | 'store' | 'legacy_local';
  state: 'open' | 'suspended' | 'cancelled' | 'archived' | 'trash';
  archived_at: string | null;
  trashed_at: string | null;
  product_id: string | null;
  formula_label: string | null;
  assigned_email: string;
  account_note: string;
  contacted_on: string | null;
  period_revision: number;
  periods: PreviewPeriod[];
  events: PreviewEvent[];
}

interface PreviewEmailAccount {
  id: string;
  email: string;
  service_family: string;
  capacity: number;
  supplier_expires_on: string | null;
  monthly_cost_xof: number | null;
  status: 'active' | 'reserve' | 'replace' | 'retired';
  notes: string;
  created_at: string;
  updated_at: string;
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso + 'T00:00:00Z');
  const b = Date.parse(toIso + 'T00:00:00Z');
  return Math.round((b - a) / 86_400_000);
}

function makeThenable<T>(payload: T) {
  const promise = Promise.resolve(payload);
  const builder = {
    abortSignal() {
      return builder;
    },
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return builder;
}

function computeDisplayStatus(
  sub: PreviewSubscription,
  today: string
): {
  status: string;
  latest: PreviewPeriod | null;
  active: PreviewPeriod | null;
} {
  const visiblePeriods = [...sub.periods]
    .filter((p) => !p.trashed_at && p.activation_state !== 'cancelled')
    .sort((a, b) =>
      b.starts_on !== a.starts_on
        ? b.starts_on.localeCompare(a.starts_on)
        : b.ends_on.localeCompare(a.ends_on)
    );
  const latest = visiblePeriods[0] ?? null;
  const activePeriod =
    visiblePeriods.find(
      (p) => p.activation_state === 'activated' && p.starts_on <= today && p.ends_on > today
    ) ?? latest;

  if (sub.state === 'trash') return { status: 'trash', latest, active: activePeriod };
  if (sub.state === 'archived') return { status: 'archived', latest, active: activePeriod };
  if (sub.state === 'suspended') return { status: 'suspended', latest, active: activePeriod };
  if (sub.state === 'cancelled') return { status: 'cancelled', latest, active: activePeriod };
  if (!latest) return { status: 'cancelled', latest: null, active: null };

  if (latest.activation_state === 'pending') {
    return { status: 'pending_activation', latest, active: activePeriod };
  }
  if (latest.starts_on > today) {
    return { status: 'planned', latest, active: activePeriod };
  }
  const daysLeft = diffDays(today, latest.ends_on);
  if (daysLeft <= 0) return { status: 'expired', latest, active: activePeriod };
  if (daysLeft <= 7) return { status: 'due_soon', latest, active: activePeriod };
  return { status: 'active', latest, active: activePeriod };
}

export function createPreviewManagerClient(): SupabaseClient {
  const today = isoToday();

  const products: PreviewProduct[] = [
    { id: 'prod-netflix', name: 'Netflix 4K Ultra HD', category: 'Streaming', active: true, availability: 'available', base_price: 3500, base_duration: '1 mois' },
    { id: 'prod-chatgpt', name: 'ChatGPT Plus', category: 'IA & Productivité', active: true, availability: 'available', base_price: 6000, base_duration: '1 mois' },
    { id: 'prod-canva', name: 'Canva Pro', category: 'Design', active: true, availability: 'available', base_price: 2500, base_duration: '1 mois' },
    { id: 'prod-spotify', name: 'Spotify Premium', category: 'Musique', active: true, availability: 'available', base_price: 2000, base_duration: '1 mois' },
    { id: 'prod-prime', name: 'Prime Video', category: 'Streaming', active: true, availability: 'available', base_price: 2500, base_duration: '1 mois' },
    { id: 'prod-capcut', name: 'CapCut Pro', category: 'Création vidéo', active: true, availability: 'available', base_price: 3500, base_duration: '1 mois' },
    { id: 'prod-m365', name: 'Microsoft 365', category: 'Bureautique', active: true, availability: 'available', base_price: 18000, base_duration: '12 mois' },
    { id: 'prod-googleone', name: 'Google One 2 To', category: 'Cloud', active: true, availability: 'available', base_price: 14000, base_duration: '12 mois' },
  ];

  const prices: PreviewPrice[] = [
    { id: 'pr-nf-1', product_id: 'prod-netflix', duration: '1 mois', months: 1, unit_price: 3500, active: true },
    { id: 'pr-nf-3', product_id: 'prod-netflix', duration: '3 mois', months: 3, unit_price: 9500, active: true },
    { id: 'pr-nf-12', product_id: 'prod-netflix', duration: '12 mois', months: 12, unit_price: 36000, active: true },
    { id: 'pr-cg-1', product_id: 'prod-chatgpt', duration: '1 mois', months: 1, unit_price: 6000, active: true },
    { id: 'pr-cg-3', product_id: 'prod-chatgpt', duration: '3 mois', months: 3, unit_price: 16500, active: true },
    { id: 'pr-cv-1', product_id: 'prod-canva', duration: '1 mois', months: 1, unit_price: 2500, active: true },
    { id: 'pr-cv-12', product_id: 'prod-canva', duration: '12 mois', months: 12, unit_price: 15000, active: true },
    { id: 'pr-sp-1', product_id: 'prod-spotify', duration: '1 mois', months: 1, unit_price: 2000, active: true },
    { id: 'pr-sp-3', product_id: 'prod-spotify', duration: '3 mois', months: 3, unit_price: 5500, active: true },
    { id: 'pr-pv-1', product_id: 'prod-prime', duration: '1 mois', months: 1, unit_price: 2500, active: true },
    { id: 'pr-cc-1', product_id: 'prod-capcut', duration: '1 mois', months: 1, unit_price: 3500, active: true },
    { id: 'pr-m3-12', product_id: 'prod-m365', duration: '12 mois', months: 12, unit_price: 18000, active: true },
    { id: 'pr-go-12', product_id: 'prod-googleone', duration: '12 mois', months: 12, unit_price: 14000, active: true },
  ];

  const customers: PreviewCustomer[] = [
    { id: '11111111-1111-4111-8111-111111111101', name: 'Aminata Ouédraogo', phone: '+226 70 12 45 89', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -120) + 'T09:00:00Z' },
    { id: '11111111-1111-4111-8111-111111111102', name: 'Issouf Traoré', phone: '+226 76 44 19 02', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -95) + 'T10:15:00Z' },
    { id: '11111111-1111-4111-8111-111111111103', name: 'Moussa Kaboré', phone: '+226 65 88 30 14', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -80) + 'T11:30:00Z' },
    { id: '11111111-1111-4111-8111-111111111104', name: 'Fatimata Sawadogo', phone: '+226 78 21 63 50', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -65) + 'T14:20:00Z' },
    { id: '11111111-1111-4111-8111-111111111105', name: 'Abdoulaye Compaoré', phone: '+226 71 09 55 37', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -50) + 'T15:05:00Z' },
    { id: '11111111-1111-4111-8111-111111111106', name: 'Mariam Zongo', phone: '+226 74 33 82 11', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -45) + 'T08:40:00Z' },
    { id: '11111111-1111-4111-8111-111111111107', name: 'Souleymane Ilboudo', phone: '+226 66 50 91 28', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -32) + 'T12:10:00Z' },
    { id: '11111111-1111-4111-8111-111111111108', name: 'Rasmata Sanou', phone: '', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -25) + 'T16:45:00Z' },
    { id: '11111111-1111-4111-8111-111111111109', name: 'Boukary Nébié', phone: '+226 72 18 40 66', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -18) + 'T17:00:00Z' },
    { id: '11111111-1111-4111-8111-111111111110', name: 'Salif Diallo', phone: '+226 79 04 77 15', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -5) + 'T13:30:00Z' },
    { id: '11111111-1111-4111-8111-111111111111', name: 'Hawa Konaté', phone: '+226 70 91 22 40', active: false, archived_at: addDays(today, -12) + 'T11:00:00Z', trashed_at: null, trash_from: null, created_at: addDays(today, -90) + 'T10:00:00Z' },
    { id: '11111111-1111-4111-8111-111111111112', name: 'Oumar Barry', phone: '+226 75 08 61 33', active: false, archived_at: null, trashed_at: addDays(today, -2) + 'T16:20:00Z', trash_from: 'active', created_at: addDays(today, -40) + 'T09:15:00Z' },
    { id: '11111111-1111-4111-8111-111111111113', name: 'Aminata Ouedraogo', phone: '+226 70 12 45 89', active: true, archived_at: null, trashed_at: null, trash_from: null, created_at: addDays(today, -14) + 'T11:20:00Z' },
  ];

  const promotions: PreviewPromotion[] = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      version: 2,
      name: 'Offre Streaming Printemps',
      enabled: true,
      startsAt: addDays(today, -3) + 'T08:00:00.000Z',
      endsAt: addDays(today, 11) + 'T23:59:00.000Z',
      discount: { kind: 'percent', value: 15 },
      targets: [
        { productId: 'prod-netflix', duration: '1 mois' },
        { productId: 'prod-prime', duration: '1 mois' },
      ],
      history: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444402',
      version: 1,
      name: 'Semaine IA & Design',
      enabled: true,
      startsAt: addDays(today, 5) + 'T08:00:00.000Z',
      endsAt: addDays(today, 12) + 'T23:59:00.000Z',
      discount: { kind: 'percent', value: 10 },
      targets: [
        { productId: 'prod-chatgpt', duration: '1 mois' },
        { productId: 'prod-canva', duration: '1 mois' },
      ],
      history: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444403',
      version: 3,
      name: 'Flash Cinéma Week-end',
      enabled: true,
      startsAt: addDays(today, -14) + 'T08:00:00.000Z',
      endsAt: addDays(today, -7) + 'T23:59:00.000Z',
      discount: { kind: 'fixed', value: 500 },
      targets: [{ productId: 'prod-netflix', duration: '1 mois' }],
      history: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444404',
      version: 1,
      name: 'Promo Rentrée Étudiants',
      enabled: true,
      startsAt: addDays(today, -35) + 'T08:00:00.000Z',
      endsAt: addDays(today, -20) + 'T23:59:00.000Z',
      discount: { kind: 'percent', value: 20 },
      targets: [
        { productId: 'prod-spotify', duration: '1 mois' },
        { productId: 'prod-canva', duration: '1 mois' },
      ],
      history: [],
    },
    {
      id: '44444444-4444-4444-8444-444444444405',
      version: 2,
      name: 'Offre Découverte Musique',
      enabled: false,
      startsAt: addDays(today, -2) + 'T08:00:00.000Z',
      endsAt: addDays(today, 15) + 'T23:59:00.000Z',
      discount: { kind: 'fixed', value: 500 },
      targets: [{ productId: 'prod-spotify', duration: '1 mois' }],
      history: [],
    },
  ];
  for (const promo of promotions) {
    promo.history = [
      {
        version: promo.version,
        name: promo.name,
        enabled: promo.enabled,
        startsAt: promo.startsAt,
        endsAt: promo.endsAt,
        discount: { ...promo.discount },
        targets: promo.targets.map((t) => ({ ...t })),
      },
    ];
  }

  const accountCapacities = new Map<string, { capacity: number; supplier_ends_on: string | null }>([
    ['netflix.famille1@jcservices.bf', { capacity: 5, supplier_ends_on: addDays(today, 45) }],
    ['netflix.famille2@jcservices.bf', { capacity: 5, supplier_ends_on: addDays(today, 60) }],
    ['chatgpt.pro2@jcservices.bf', { capacity: 4, supplier_ends_on: addDays(today, 4) }],
    ['chatgpt.pro3@jcservices.bf', { capacity: 5, supplier_ends_on: addDays(today, 60) }],
    ['canva.equipe@jcservices.bf', { capacity: 5, supplier_ends_on: addDays(today, 90) }],
  ]);

  const emailAccounts: PreviewEmailAccount[] = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      email: 'netflix.famille1@jcservices.bf',
      service_family: 'Netflix 4K Ultra HD',
      capacity: 5,
      supplier_expires_on: addDays(today, 45),
      monthly_cost_xof: 9000,
      status: 'active',
      notes: 'Compte famille principal',
      created_at: addDays(today, -60) + 'T09:00:00Z',
      updated_at: addDays(today, -5) + 'T09:00:00Z',
    },
    {
      id: '55555555-5555-4555-8555-555555555502',
      email: 'netflix.famille2@jcservices.bf',
      service_family: 'Netflix 4K Ultra HD',
      capacity: 5,
      supplier_expires_on: addDays(today, 60),
      monthly_cost_xof: 9000,
      status: 'reserve',
      notes: 'Compte neuf en réserve',
      created_at: addDays(today, -3) + 'T11:00:00Z',
      updated_at: addDays(today, -3) + 'T11:00:00Z',
    },
    {
      id: '55555555-5555-4555-8555-555555555503',
      email: 'chatgpt.pro2@jcservices.bf',
      service_family: 'ChatGPT Plus',
      capacity: 4,
      supplier_expires_on: addDays(today, 4),
      monthly_cost_xof: 12000,
      status: 'replace',
      notes: 'Expire bientôt — prévoir bascule',
      created_at: addDays(today, -28) + 'T10:00:00Z',
      updated_at: addDays(today, -1) + 'T10:00:00Z',
    },
    {
      id: '55555555-5555-4555-8555-555555555504',
      email: 'chatgpt.pro3@jcservices.bf',
      service_family: 'ChatGPT Plus',
      capacity: 5,
      supplier_expires_on: addDays(today, 60),
      monthly_cost_xof: 12000,
      status: 'reserve',
      notes: 'Compte prêt pour migration ChatGPT',
      created_at: addDays(today, -2) + 'T14:00:00Z',
      updated_at: addDays(today, -2) + 'T14:00:00Z',
    },
    {
      id: '55555555-5555-4555-8555-555555555505',
      email: 'canva.equipe@jcservices.bf',
      service_family: 'Canva Pro',
      capacity: 5,
      supplier_expires_on: addDays(today, 90),
      monthly_cost_xof: 6000,
      status: 'active',
      notes: 'Équipe design principale',
      created_at: addDays(today, -90) + 'T08:30:00Z',
      updated_at: addDays(today, -10) + 'T08:30:00Z',
    },
  ];

  const subscriptions: PreviewSubscription[] = [
    {
      id: '22222222-2222-4222-8222-222222222201',
      customer_id: customers[0].id,
      historical_label: 'Netflix 4K Ultra HD',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-netflix',
      formula_label: '1 mois',
      assigned_email: 'netflix.famille1@jcservices.bf',
      account_note: 'Profil 2 · PIN 2026',
      contacted_on: null,
      period_revision: 2,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333301',
          starts_on: addDays(today, -27),
          ends_on: addDays(today, 3),
          activation_state: 'activated',
          activated_at: addDays(today, -27) + 'T10:00:00Z',
          previous_period_id: '33333333-3333-4333-8333-333333333391',
          agreed_price_xof: 3500,
          formula_label: '1 mois',
          catalogue_price: 3500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -27) + 'T09:50:00Z',
        },
        {
          id: '33333333-3333-4333-8333-333333333391',
          starts_on: addDays(today, -58),
          ends_on: addDays(today, -27),
          activation_state: 'activated',
          activated_at: addDays(today, -58) + 'T10:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 3500,
          formula_label: '1 mois',
          catalogue_price: 3500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -58) + 'T09:50:00Z',
        },
      ],
      events: [
        { id: 'ev-1', kind: 'renewed', occurred_at: addDays(today, -27) + 'T09:50:00Z' },
        { id: 'ev-2', kind: 'activated', occurred_at: addDays(today, -27) + 'T10:00:00Z' },
      ],
    },
    {
      id: '22222222-2222-4222-8222-222222222202',
      customer_id: customers[0].id,
      historical_label: 'ChatGPT Plus',
      source: 'store',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-chatgpt',
      formula_label: '1 mois',
      assigned_email: 'chatgpt.pro2@jcservices.bf',
      account_note: 'Accès partagé équipe IA',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333302',
          starts_on: addDays(today, -8),
          ends_on: addDays(today, 22),
          activation_state: 'activated',
          activated_at: addDays(today, -8) + 'T11:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 6000,
          formula_label: '1 mois',
          catalogue_price: 6000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -8) + 'T10:45:00Z',
        },
      ],
      events: [{ id: 'ev-3', kind: 'created', occurred_at: addDays(today, -8) + 'T10:45:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222203',
      customer_id: customers[1].id,
      historical_label: 'Canva Pro',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-canva',
      formula_label: '1 mois',
      assigned_email: 'canva.equipe@jcservices.bf',
      account_note: 'Invitation envoyée sur e-mail pro',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333303',
          starts_on: addDays(today, -32),
          ends_on: addDays(today, -2),
          activation_state: 'activated',
          activated_at: addDays(today, -32) + 'T09:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 2500,
          formula_label: '1 mois',
          catalogue_price: 2500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -32) + 'T08:45:00Z',
        },
      ],
      events: [{ id: 'ev-4', kind: 'created', occurred_at: addDays(today, -32) + 'T08:45:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222204',
      customer_id: customers[1].id,
      historical_label: 'Spotify Premium',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-spotify',
      formula_label: '3 mois',
      assigned_email: 'spotify.bf3@jcservices.bf',
      account_note: 'Compte personnel mis à niveau',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333304',
          starts_on: addDays(today, -72),
          ends_on: addDays(today, 18),
          activation_state: 'activated',
          activated_at: addDays(today, -72) + 'T14:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 5500,
          formula_label: '3 mois',
          catalogue_price: 5500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -72) + 'T13:55:00Z',
        },
      ],
      events: [{ id: 'ev-5', kind: 'created', occurred_at: addDays(today, -72) + 'T13:55:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222205',
      customer_id: customers[2].id,
      historical_label: 'Prime Video',
      source: 'store',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-prime',
      formula_label: '1 mois',
      assigned_email: 'prime.vip1@jcservices.bf',
      account_note: 'Paiement Orange Money reçu, accès à envoyer',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333305',
          starts_on: today,
          ends_on: addDays(today, 30),
          activation_state: 'pending',
          activated_at: null,
          previous_period_id: null,
          agreed_price_xof: 2500,
          formula_label: '1 mois',
          catalogue_price: 2500,
          formula_version: 1,
          trashed_at: null,
          created_at: today + 'T08:10:00Z',
        },
      ],
      events: [{ id: 'ev-6', kind: 'created', occurred_at: today + 'T08:10:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222206',
      customer_id: customers[3].id,
      historical_label: 'ChatGPT Plus',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-chatgpt',
      formula_label: '1 mois',
      assigned_email: 'chatgpt.pro2@jcservices.bf',
      account_note: 'Client fidèle · renouvellement mensuel',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333306',
          starts_on: addDays(today, -29),
          ends_on: addDays(today, 1),
          activation_state: 'activated',
          activated_at: addDays(today, -29) + 'T16:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 6000,
          formula_label: '1 mois',
          catalogue_price: 6000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -29) + 'T15:40:00Z',
        },
      ],
      events: [{ id: 'ev-7', kind: 'created', occurred_at: addDays(today, -29) + 'T15:40:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222207',
      customer_id: customers[3].id,
      historical_label: 'CapCut Pro',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-capcut',
      formula_label: '1 mois',
      assigned_email: 'capcut.studio@jcservices.bf',
      account_note: 'Montage Reels boutique',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333307',
          starts_on: addDays(today, -4),
          ends_on: addDays(today, 26),
          activation_state: 'activated',
          activated_at: addDays(today, -4) + 'T11:30:00Z',
          previous_period_id: null,
          agreed_price_xof: 3500,
          formula_label: '1 mois',
          catalogue_price: 3500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -4) + 'T11:20:00Z',
        },
      ],
      events: [{ id: 'ev-8', kind: 'created', occurred_at: addDays(today, -4) + 'T11:20:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222208',
      customer_id: customers[4].id,
      historical_label: 'Netflix 4K Ultra HD',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-netflix',
      formula_label: '3 mois',
      assigned_email: 'netflix.famille1@jcservices.bf',
      account_note: 'Profil 3 · Smart TV salon',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333308',
          starts_on: addDays(today, -76),
          ends_on: addDays(today, 14),
          activation_state: 'activated',
          activated_at: addDays(today, -76) + 'T12:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 9500,
          formula_label: '3 mois',
          catalogue_price: 9500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -76) + 'T11:50:00Z',
        },
      ],
      events: [{ id: 'ev-9', kind: 'created', occurred_at: addDays(today, -76) + 'T11:50:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222209',
      customer_id: customers[4].id,
      historical_label: 'Microsoft 365',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-m365',
      formula_label: '12 mois',
      assigned_email: 'office.famille@jcservices.bf',
      account_note: 'Début planifié lundi',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333309',
          starts_on: addDays(today, 4),
          ends_on: addDays(today, 369),
          activation_state: 'activated',
          activated_at: today + 'T09:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 18000,
          formula_label: '12 mois',
          catalogue_price: 18000,
          formula_version: 1,
          trashed_at: null,
          created_at: today + 'T08:50:00Z',
        },
      ],
      events: [{ id: 'ev-10', kind: 'created', occurred_at: today + 'T08:50:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222210',
      customer_id: customers[5].id,
      historical_label: 'Google One 2 To',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-googleone',
      formula_label: '12 mois',
      assigned_email: 'mariam.zongo@gmail.com',
      account_note: 'Famille Google #4',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333310',
          starts_on: addDays(today, -370),
          ends_on: addDays(today, -5),
          activation_state: 'activated',
          activated_at: addDays(today, -370) + 'T10:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 14000,
          formula_label: '12 mois',
          catalogue_price: 14000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -370) + 'T09:40:00Z',
        },
      ],
      events: [{ id: 'ev-11', kind: 'created', occurred_at: addDays(today, -370) + 'T09:40:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222211',
      customer_id: customers[6].id,
      historical_label: 'Netflix 4K Ultra HD',
      source: 'store',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-netflix',
      formula_label: '1 mois',
      assigned_email: 'netflix.famille1@jcservices.bf',
      account_note: 'Profil 4 · Wave reçu',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333311',
          starts_on: today,
          ends_on: addDays(today, 30),
          activation_state: 'pending',
          activated_at: null,
          previous_period_id: null,
          agreed_price_xof: 3500,
          formula_label: '1 mois',
          catalogue_price: 3500,
          formula_version: 1,
          trashed_at: null,
          created_at: today + 'T09:20:00Z',
        },
      ],
      events: [{ id: 'ev-12', kind: 'created', occurred_at: today + 'T09:20:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222212',
      customer_id: customers[7].id,
      historical_label: 'Canva Pro',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-canva',
      formula_label: '12 mois',
      assigned_email: 'canva.equipe@jcservices.bf',
      account_note: 'Équipe graphique',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333312',
          starts_on: addDays(today, -110),
          ends_on: addDays(today, 255),
          activation_state: 'activated',
          activated_at: addDays(today, -110) + 'T10:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 15000,
          formula_label: '12 mois',
          catalogue_price: 15000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -110) + 'T09:50:00Z',
        },
      ],
      events: [{ id: 'ev-13', kind: 'created', occurred_at: addDays(today, -110) + 'T09:50:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222213',
      customer_id: customers[8].id,
      historical_label: 'ChatGPT Plus',
      source: 'manual',
      state: 'suspended',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-chatgpt',
      formula_label: '1 mois',
      assigned_email: 'chatgpt.pro2@jcservices.bf',
      account_note: 'En pause temporaire à la demande du client',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333313',
          starts_on: addDays(today, -15),
          ends_on: addDays(today, 15),
          activation_state: 'activated',
          activated_at: addDays(today, -15) + 'T10:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 6000,
          formula_label: '1 mois',
          catalogue_price: 6000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -15) + 'T09:50:00Z',
        },
      ],
      events: [{ id: 'ev-14', kind: 'suspended', occurred_at: addDays(today, -5) + 'T10:00:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222214',
      customer_id: customers[5].id,
      historical_label: 'Spotify Premium',
      source: 'manual',
      state: 'archived',
      archived_at: addDays(today, -10) + 'T14:00:00Z',
      trashed_at: null,
      product_id: 'prod-spotify',
      formula_label: '1 mois',
      assigned_email: 'spotify.bf3@jcservices.bf',
      account_note: 'Ancienne formule archivée',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333314',
          starts_on: addDays(today, -45),
          ends_on: addDays(today, -15),
          activation_state: 'activated',
          activated_at: addDays(today, -45) + 'T10:00:00Z',
          previous_period_id: null,
          agreed_price_xof: 2000,
          formula_label: '1 mois',
          catalogue_price: 2000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -45) + 'T09:50:00Z',
        },
      ],
      events: [{ id: 'ev-15', kind: 'archived', occurred_at: addDays(today, -10) + 'T14:00:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222215',
      customer_id: customers[6].id,
      historical_label: 'Prime Video',
      source: 'manual',
      state: 'trash',
      archived_at: null,
      trashed_at: addDays(today, -3) + 'T11:20:00Z',
      product_id: 'prod-prime',
      formula_label: '1 mois',
      assigned_email: 'prime.vip1@jcservices.bf',
      account_note: 'Doublon placé dans la corbeille',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333315',
          starts_on: addDays(today, -20),
          ends_on: addDays(today, 10),
          activation_state: 'pending',
          activated_at: null,
          previous_period_id: null,
          agreed_price_xof: 2500,
          formula_label: '1 mois',
          catalogue_price: 2500,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -20) + 'T11:00:00Z',
        },
      ],
      events: [{ id: 'ev-16', kind: 'trashed', occurred_at: addDays(today, -3) + 'T11:20:00Z' }],
    },
    {
      id: '22222222-2222-4222-8222-222222222216',
      customer_id: customers[12].id,
      historical_label: 'Spotify Premium',
      source: 'manual',
      state: 'open',
      archived_at: null,
      trashed_at: null,
      product_id: 'prod-spotify',
      formula_label: '1 mois',
      assigned_email: 'spotify.bf3@jcservices.bf',
      account_note: 'Fiche créée en doublon lors d’une relance',
      contacted_on: null,
      period_revision: 1,
      periods: [
        {
          id: '33333333-3333-4333-8333-333333333316',
          starts_on: addDays(today, -12),
          ends_on: addDays(today, 18),
          activation_state: 'activated',
          activated_at: addDays(today, -12) + 'T11:30:00Z',
          previous_period_id: null,
          agreed_price_xof: 2000,
          formula_label: '1 mois',
          catalogue_price: 2000,
          formula_version: 1,
          trashed_at: null,
          created_at: addDays(today, -12) + 'T11:20:00Z',
        },
      ],
      events: [{ id: 'ev-17', kind: 'created', occurred_at: addDays(today, -12) + 'T11:20:00Z' }],
    },
  ];

  const findCustomer = (id: string) => customers.find((c) => c.id === id) ?? null;

  const toListRow = (sub: PreviewSubscription) => {
    const cust = findCustomer(sub.customer_id);
    const { status, latest, active } = computeDisplayStatus(sub, today);
    const current = active ?? latest;
    const trashedCount = sub.periods.filter((p) => Boolean(p.trashed_at)).length;
    const accountInfo = sub.assigned_email ? accountCapacities.get(sub.assigned_email) : null;
    const displayedFormula =
      sub.formula_label ? `${sub.historical_label} — ${sub.formula_label}` : sub.historical_label;

    return {
      id: sub.id,
      source: sub.source,
      state: sub.state,
      historical_label: sub.historical_label,
      label: sub.historical_label,
      customer_id: sub.customer_id,
      customer_name: cust?.name ?? 'Client',
      phone: cust?.phone ?? '',
      status,
      period_id: current?.id ?? null,
      starts_on: current?.starts_on ?? null,
      ends_on: current?.ends_on ?? null,
      activation_state: current?.activation_state ?? null,
      latest_period_id: latest?.id ?? null,
      latest_starts_on: latest?.starts_on ?? null,
      latest_ends_on: latest?.ends_on ?? null,
      latest_activation_state: latest?.activation_state ?? null,
      product_id: sub.product_id,
      formula_label: sub.formula_label,
      displayed_formula_label: displayedFormula,
      latest_catalogue_price: latest?.catalogue_price ?? null,
      catalogue_price: current?.catalogue_price ?? null,
      assigned_email: sub.assigned_email,
      account_note: sub.account_note,
      contacted_on: sub.contacted_on,
      trashed_count: trashedCount,
      period_revision: sub.period_revision,
      archived_at: sub.archived_at,
      trashed_at: sub.trashed_at,
      capacity: accountInfo?.capacity ?? 5,
      supplier_ends_on: accountInfo?.supplier_ends_on ?? null,
      supplier_expires_on: accountInfo?.supplier_ends_on ?? null,
    };
  };

  const buildDashboard = () => {
    const live = subscriptions.filter((s) => s.state !== 'archived' && s.state !== 'trash');
    const statuses = live.map((s) => ({ sub: s, ...computeDisplayStatus(s, today) }));
    const counts = {
      total: live.length,
      customers: new Set(live.map((s) => s.customer_id)).size,
      active: statuses.filter((x) => x.status === 'active').length,
      due_soon: statuses.filter((x) => x.status === 'due_soon').length,
      expired: statuses.filter((x) => x.status === 'expired').length,
      pending_activation: statuses.filter((x) => x.status === 'pending_activation').length,
      planned: statuses.filter((x) => x.status === 'planned').length,
      other: statuses.filter((x) => x.status === 'suspended' || x.status === 'cancelled').length,
    };
    const upcoming = {
      within_one_day: statuses.filter(
        (x) => x.status === 'due_soon' && x.latest && diffDays(today, x.latest.ends_on) <= 1
      ).length,
      within_three_days: statuses.filter(
        (x) => x.status === 'due_soon' && x.latest && diffDays(today, x.latest.ends_on) <= 3
      ).length,
      within_seven_days: counts.due_soon,
    };
    return { today, counts, upcoming };
  };

  const normalize = (v: string | null | undefined) =>
    (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function handleRpc(name: string, args: Record<string, unknown> = {}) {
    switch (name) {
      case 'jc_my_role':
        return makeThenable({ data: 'owner', error: null });

      case 'jc_dashboard_v2':
        return makeThenable({ data: buildDashboard(), error: null });

      case 'jc_list_subscriptions_v2': {
        const q = normalize(String(args.p_query ?? '')).trim();
        const st = String(args.p_status ?? 'all');
        const offset = Math.max(0, Number(args.p_offset ?? 0));
        const customerId = args.p_customer ? String(args.p_customer) : null;

        let rows = subscriptions.map(toListRow);
        if (customerId) {
          rows = rows.filter((r) => r.customer_id === customerId && r.state !== 'trash');
        } else if (st === 'archived') {
          rows = rows.filter((r) => r.state === 'archived');
        } else if (st === 'trash') {
          rows = rows.filter((r) => r.state === 'trash');
        } else {
          rows = rows.filter((r) => r.state !== 'archived' && r.state !== 'trash');
          if (st !== 'all') {
            rows = rows.filter((r) => r.status === st);
          }
        }

        if (q) {
          rows = rows.filter((r) =>
            normalize(
              `${r.customer_name} ${r.phone} ${r.historical_label} ${r.displayed_formula_label ?? ''} ${r.assigned_email} ${r.account_note}`
            ).includes(q)
          );
        }

        const pageRows = rows.slice(offset, offset + 25);
        return makeThenable({
          data: {
            today,
            count: rows.length,
            rows: pageRows,
          },
          error: null,
        });
      }

      case 'jc_subscription_detail_v2': {
        const id = String(args.p_subscription ?? args.p_id ?? '');
        const offset = Math.max(0, Number(args.p_offset ?? 0));
        const sub = subscriptions.find((s) => s.id === id);
        if (!sub) return makeThenable({ data: null, error: { message: 'Not found' } });
        const cust = findCustomer(sub.customer_id);
        const visiblePeriods = [...sub.periods]
          .filter((p) => !p.trashed_at)
          .sort((a, b) => b.starts_on.localeCompare(a.starts_on));
        const trashedPeriods = sub.periods
          .filter((p) => Boolean(p.trashed_at))
          .map((p) => ({
            id: p.id,
            starts_on: p.starts_on,
            ends_on: p.ends_on,
            activation_state: p.activation_state,
            trashed_at: p.trashed_at,
          }));
        const custSubCount = subscriptions.filter(
          (s) => s.customer_id === sub.customer_id && s.state !== 'trash'
        ).length;
        return makeThenable({
          data: {
            id: sub.id,
            label: sub.historical_label,
            source: sub.source,
            state: sub.state,
            note: sub.account_note,
            assigned_email: sub.assigned_email,
            count: visiblePeriods.length,
            customer_subscription_count: custSubCount,
            period_revision: sub.period_revision,
            trashed_periods: trashedPeriods,
            customer: {
              id: sub.customer_id,
              name: cust?.name ?? 'Client',
              phone: cust?.phone ?? '',
            },
            periods: visiblePeriods.slice(offset, offset + 20),
            events: sub.events,
          },
          error: null,
        });
      }

      case 'jc_find_customers_v2': {
        const q = normalize(String(args.p_query ?? '')).trim();
        const list = customers
          .filter((c) => !c.archived_at && !c.trashed_at)
          .filter((c) => !q || normalize(`${c.name} ${c.phone}`).includes(q))
          .slice(0, 10)
          .map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
        return makeThenable({ data: list, error: null });
      }

      case 'jc_create_customer_v2': {
        const id = String(args.p_id ?? crypto.randomUUID());
        const nameVal = String(args.p_name ?? '').trim();
        const phoneVal = args.p_phone ? String(args.p_phone).trim() : '';
        if (!nameVal) return makeThenable({ data: null, error: { message: 'Nom requis' } });
        if (!customers.some((c) => c.id === id)) {
          customers.unshift({
            id,
            name: nameVal,
            phone: phoneVal,
            active: true,
            archived_at: null,
            trashed_at: null,
            trash_from: null,
            created_at: new Date().toISOString(),
          });
        }
        return makeThenable({ data: id, error: null });
      }

      case 'jc_update_customer_v2': {
        const id = String(args.p_id ?? '');
        const cust = findCustomer(id);
        if (!cust) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        if (typeof args.p_name === 'string' && args.p_name.trim()) {
          cust.name = args.p_name.trim();
        }
        cust.phone = args.p_phone ? String(args.p_phone).trim() : '';
        return makeThenable({ data: id, error: null });
      }

      case 'jc_archive_customer_v2': {
        const id = String(args.p_id ?? '');
        const cust = findCustomer(id);
        if (!cust) return makeThenable({ data: null, error: { code: 'P0002', message: 'Customer not found' } });
        const hasOpenSub = subscriptions.some(
          (s) => s.customer_id === id && s.state !== 'archived' && s.state !== 'trash'
        );
        if (hasOpenSub) {
          return makeThenable({ data: null, error: { code: 'JC001', message: 'Archive subscriptions first' } });
        }
        cust.active = false;
        cust.archived_at = new Date().toISOString();
        cust.trashed_at = null;
        cust.trash_from = null;
        return makeThenable({ data: id, error: null });
      }

      case 'jc_restore_customer_v2': {
        const id = String(args.p_id ?? '');
        const cust = findCustomer(id);
        if (!cust) return makeThenable({ data: null, error: { code: 'P0002', message: 'Customer not found' } });
        cust.active = true;
        cust.archived_at = null;
        cust.trashed_at = null;
        cust.trash_from = null;
        return makeThenable({ data: id, error: null });
      }

      case 'jc_manage_customer_removal_v2': {
        const id = String(args.p_id ?? '');
        const action = String(args.p_action ?? '');
        const confirmWord = String(args.p_confirm ?? '');
        const idx = customers.findIndex((c) => c.id === id);
        if (idx === -1) {
          return makeThenable({ data: null, error: { code: 'P0002', message: 'Customer not found' } });
        }
        const cust = customers[idx];
        if (action === 'trash') {
          const hasOpenSub = subscriptions.some(
            (s) => s.customer_id === id && s.state !== 'archived' && s.state !== 'trash'
          );
          if (hasOpenSub) {
            return makeThenable({ data: null, error: { code: 'JC001', message: 'Archive subscriptions first' } });
          }
          cust.trash_from = cust.archived_at ? 'archived' : 'active';
          cust.trashed_at = new Date().toISOString();
          cust.active = false;
          return makeThenable({ data: id, error: null });
        }
        if (action === 'restore') {
          cust.trashed_at = null;
          if (cust.trash_from === 'archived') {
            cust.archived_at = cust.archived_at ?? new Date().toISOString();
            cust.active = false;
          } else {
            cust.archived_at = null;
            cust.active = true;
          }
          cust.trash_from = null;
          return makeThenable({ data: id, error: null });
        }
        if (action === 'purge') {
          if (!cust.trashed_at) {
            return makeThenable({
              data: null,
              error: { code: 'JC001', message: 'Customer must be in trash before purge' },
            });
          }
          if (confirmWord !== 'SUPPRIMER') {
            return makeThenable({
              data: null,
              error: { code: '22023', message: 'Invalid confirmation' },
            });
          }
          const hasAnySub = subscriptions.some((s) => s.customer_id === id);
          if (hasAnySub) {
            return makeThenable({
              data: null,
              error: { code: '23503', message: 'Customer has subscriptions' },
            });
          }
          customers.splice(idx, 1);
          return makeThenable({ data: id, error: null });
        }
        return makeThenable({ data: null, error: { code: '22023', message: 'Unsupported action' } });
      }

      case 'jc_merge_customers_v2': {
        const primaryId = String(args.p_primary_id ?? '');
        const rawDups = Array.isArray(args.p_duplicate_ids)
          ? args.p_duplicate_ids.map((x) => String(x)).filter((x) => x && x !== primaryId)
          : [];
        const resolvedPhone = args.p_resolved_phone ? String(args.p_resolved_phone).trim() : '';
        const primary = findCustomer(primaryId);
        if (!primary) {
          return makeThenable({ data: null, error: { code: 'P0002', message: 'Primary customer not found' } });
        }
        if (!rawDups.length) {
          return makeThenable({ data: null, error: { code: '22023', message: 'No duplicate ids' } });
        }
        const dupSet = new Set(rawDups);
        for (const sub of subscriptions) {
          if (dupSet.has(sub.customer_id)) {
            sub.customer_id = primaryId;
          }
        }
        if (!primary.phone.trim() && resolvedPhone) {
          primary.phone = resolvedPhone;
        }
        for (let i = customers.length - 1; i >= 0; i -= 1) {
          if (dupSet.has(customers[i].id)) {
            customers.splice(i, 1);
          }
        }
        return makeThenable({ data: primaryId, error: null });
      }

      case 'jc_submit_operation': {
        const kind = String(args.p_kind ?? args.p_action ?? '');
        const payload = (args.p_payload ?? {}) as Record<string, unknown>;
        if (kind === 'customer') {
          const newId = crypto.randomUUID();
          customers.unshift({
            id: newId,
            name: String(payload.name ?? '').trim(),
            phone: String(payload.phone ?? '').trim(),
            active: true,
            archived_at: null,
            trashed_at: null,
            trash_from: null,
            created_at: new Date().toISOString(),
          });
          return makeThenable({ data: { ok: true, id: newId }, error: null });
        }
        if (kind === 'archive_customer') {
          const cust = findCustomer(String(payload.customer_id ?? ''));
          if (cust) {
            cust.active = false;
            cust.archived_at = new Date().toISOString();
          }
          return makeThenable({ data: { ok: true }, error: null });
        }
        if (kind === 'restore_customer') {
          const cust = findCustomer(String(payload.customer_id ?? ''));
          if (cust) {
            cust.active = true;
            cust.archived_at = null;
          }
          return makeThenable({ data: { ok: true }, error: null });
        }
        return makeThenable({ data: { ok: true }, error: null });
      }

      case 'jc_create_subscription_v2': {
        const id = String(args.p_id ?? crypto.randomUUID());
        const periodId = String(args.p_period ?? crypto.randomUUID());
        const customerId = String(args.p_customer ?? '');
        const label = String(args.p_label ?? '').trim();
        const start = String(args.p_start ?? today);
        const end = String(args.p_end ?? addDays(today, 30));
        if (!findCustomer(customerId) || !label) {
          return makeThenable({ data: null, error: { message: 'Données incomplètes' } });
        }
        const expectedPrice =
          typeof args.p_expected_price === 'number' ? args.p_expected_price : null;
        if (!subscriptions.some((s) => s.id === id)) {
          subscriptions.unshift({
            id,
            customer_id: customerId,
            historical_label: label,
            source: 'manual',
            state: 'open',
            archived_at: null,
            trashed_at: null,
            product_id: args.p_product ? String(args.p_product) : null,
            formula_label: args.p_duration ? String(args.p_duration) : null,
            assigned_email: args.p_email ? String(args.p_email) : '',
            account_note: args.p_note ? String(args.p_note) : '',
            contacted_on: null,
            period_revision: 1,
            periods: [
              {
                id: periodId,
                starts_on: start,
                ends_on: end,
                activation_state: 'pending',
                activated_at: null,
                previous_period_id: null,
                agreed_price_xof: expectedPrice,
                formula_label: args.p_duration ? String(args.p_duration) : null,
                catalogue_price: expectedPrice,
                formula_version: 1,
                trashed_at: null,
                created_at: new Date().toISOString(),
              },
            ],
            events: [{ id: crypto.randomUUID(), kind: 'created', occurred_at: new Date().toISOString() }],
          });
        }
        return makeThenable({ data: id, error: null });
      }

      case 'jc_save_catalogue_period_v2':
      case 'jc_renew_manual_v2': {
        const subId = String(args.p_id ?? args.p_subscription ?? '');
        const periodId = String(args.p_period ?? crypto.randomUUID());
        const sub = subscriptions.find((s) => s.id === subId);
        if (!sub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        const expectedPrice =
          typeof args.p_expected_price === 'number' ? args.p_expected_price : null;
        if (!sub.periods.some((p) => p.id === periodId)) {
          sub.periods.unshift({
            id: periodId,
            starts_on: String(args.p_start ?? today),
            ends_on: String(args.p_end ?? addDays(today, 30)),
            activation_state: 'pending',
            activated_at: null,
            previous_period_id: args.p_previous ? String(args.p_previous) : null,
            agreed_price_xof: expectedPrice,
            formula_label: args.p_duration ? String(args.p_duration) : sub.formula_label,
            catalogue_price: expectedPrice,
            formula_version: 1,
            trashed_at: null,
            created_at: new Date().toISOString(),
          });
          sub.period_revision += 1;
          sub.events.unshift({
            id: crypto.randomUUID(),
            kind: 'renewed',
            occurred_at: new Date().toISOString(),
          });
        }
        return makeThenable({ data: periodId, error: null });
      }

      case 'jc_activate_period_v2': {
        const periodId = String(args.p_period ?? '');
        for (const sub of subscriptions) {
          const p = sub.periods.find((x) => x.id === periodId);
          if (p) {
            p.activation_state = 'activated';
            p.activated_at = new Date().toISOString();
            sub.period_revision += 1;
            sub.events.unshift({
              id: crypto.randomUUID(),
              kind: 'activated',
              occurred_at: new Date().toISOString(),
            });
            return makeThenable({ data: periodId, error: null });
          }
        }
        return makeThenable({ data: null, error: { message: 'Période introuvable' } });
      }

      case 'jc_edit_account_v2': {
        const sub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        if (!sub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        sub.assigned_email = args.p_email ? String(args.p_email) : '';
        sub.account_note = args.p_note ? String(args.p_note) : '';
        return makeThenable({ data: sub.id, error: null });
      }

      case 'jc_correct_period_v2': {
        const sub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        if (!sub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        const period =
          sub.periods.find((p) => p.id === String(args.p_period ?? '')) ?? sub.periods[0];
        if (period) {
          if (typeof args.p_start === 'string') period.starts_on = args.p_start;
          if (typeof args.p_end === 'string') period.ends_on = args.p_end;
          sub.period_revision += 1;
        }
        return makeThenable({ data: sub.id, error: null });
      }

      case 'jc_set_suspended_v2': {
        const sub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        if (!sub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        sub.state = args.p_suspended ? 'suspended' : 'open';
        return makeThenable({ data: sub.id, error: null });
      }

      case 'jc_archive_subscription_v2': {
        const sub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        if (!sub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        sub.state = 'archived';
        sub.archived_at = new Date().toISOString();
        return makeThenable({ data: sub.id, error: null });
      }

      case 'jc_change_offer_v2': {
        const oldSub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        const newId = String(args.p_new_id ?? crypto.randomUUID());
        const periodId = String(args.p_period ?? crypto.randomUUID());
        if (!oldSub) return makeThenable({ data: null, error: { message: 'Introuvable' } });
        oldSub.state = 'archived';
        oldSub.archived_at = new Date().toISOString();
        const expectedPrice =
          typeof args.p_expected_price === 'number' ? args.p_expected_price : null;
        subscriptions.unshift({
          id: newId,
          customer_id: oldSub.customer_id,
          historical_label: String(args.p_label ?? oldSub.historical_label),
          source: 'manual',
          state: 'open',
          archived_at: null,
          trashed_at: null,
          product_id: args.p_product ? String(args.p_product) : null,
          formula_label: args.p_duration ? String(args.p_duration) : null,
          assigned_email: oldSub.assigned_email,
          account_note: oldSub.account_note,
          contacted_on: null,
          period_revision: 1,
          periods: [
            {
              id: periodId,
              starts_on: String(args.p_start ?? today),
              ends_on: String(args.p_end ?? addDays(today, 30)),
              activation_state: 'pending',
              activated_at: null,
              previous_period_id: null,
              agreed_price_xof: expectedPrice,
              formula_label: args.p_duration ? String(args.p_duration) : null,
              catalogue_price: expectedPrice,
              formula_version: 1,
              trashed_at: null,
              created_at: new Date().toISOString(),
            },
          ],
          events: [{ id: crypto.randomUUID(), kind: 'created', occurred_at: new Date().toISOString() }],
        });
        return makeThenable({ data: newId, error: null });
      }

      case 'jc_manage_removal_v2': {
        const subId = String(args.p_id ?? '');
        const action = String(args.p_action ?? '');
        const confirmWord = String(args.p_confirm ?? '');
        const periodId = args.p_period ? String(args.p_period) : null;
        const idx = subscriptions.findIndex((s) => s.id === subId);
        if (idx === -1) return makeThenable({ data: null, error: { code: 'P0002', message: 'Introuvable' } });
        const sub = subscriptions[idx];
        if (periodId) {
          const p = sub.periods.find((x) => x.id === periodId);
          if (p) {
            if (action === 'trash') p.trashed_at = new Date().toISOString();
            if (action === 'restore') p.trashed_at = null;
            if (action === 'cancel') p.activation_state = 'cancelled';
            if (action === 'reinstate')
              p.activation_state = p.activated_at ? 'activated' : 'pending';
            if (action === 'purge' || action === 'delete') {
              if (action === 'purge' && confirmWord !== 'SUPPRIMER') {
                return makeThenable({ data: null, error: { code: '22023', message: 'Invalid confirmation' } });
              }
              sub.periods = sub.periods.filter((x) => x.id !== periodId);
            }
            sub.period_revision += 1;
          }
        } else {
          if (action === 'trash') {
            sub.state = 'trash';
            sub.trashed_at = new Date().toISOString();
          } else if (action === 'restore' || action === 'unarchive') {
            sub.state = 'open';
            sub.trashed_at = null;
            sub.archived_at = null;
          } else if (action === 'purge' || action === 'delete') {
            if (action === 'purge' && confirmWord !== 'SUPPRIMER') {
              return makeThenable({ data: null, error: { code: '22023', message: 'Invalid confirmation' } });
            }
            subscriptions.splice(idx, 1);
          }
        }
        return makeThenable({ data: subId, error: null });
      }

      case 'jc_subscription_tracking_v2': {
        const offset = Math.max(0, Number(args.p_offset ?? 0));
        const liveRows = subscriptions
          .filter((s) => s.state !== 'archived' && s.state !== 'trash')
          .map(toListRow);
        return makeThenable({
          data: {
            today,
            count: liveRows.length,
            rows: liveRows.slice(offset, offset + 100),
          },
          error: null,
        });
      }

      case 'jc_set_contact_day_v2': {
        const sub = subscriptions.find((s) => s.id === String(args.p_id ?? ''));
        if (sub) {
          sub.contacted_on = args.p_day ? String(args.p_day) : null;
        }
        return makeThenable({ data: sub?.id ?? null, error: null });
      }

      case 'jc_set_account_capacity_v2': {
        const email = String(args.p_email ?? '').trim().toLowerCase();
        if (email) {
          const prev = accountCapacities.get(email) ?? { capacity: 5, supplier_ends_on: null };
          accountCapacities.set(email, {
            capacity: typeof args.p_capacity === 'number' ? args.p_capacity : prev.capacity,
            supplier_ends_on:
              args.p_supplier_ends_on !== undefined
                ? args.p_supplier_ends_on
                  ? String(args.p_supplier_ends_on)
                  : null
                : prev.supplier_ends_on,
          });
        }
        return makeThenable({ data: { ok: true }, error: null });
      }

      case 'jc_push_device_v2':
      case 'jc_push_device_v3':
        return makeThenable({
          data: ['starts', 'suppliers'].includes(String(args.p_action)) ? [] : {
            key: null, active: false, days: null, start_days: null, supplier_days: null, hour: null,
          },
          error: null,
        });

      case 'jc_customer_statistics_v2': {
        const year = Number(args.p_year ?? Number(today.slice(0, 4)));
        const currentYear = Number(today.slice(0, 4));
        const currentMonth = Number(today.slice(5, 7));
        const maxMonth = year === currentYear ? currentMonth : 12;
        const months = Array.from({ length: Math.max(2, maxMonth) }, (_, i) => {
          const m = String(i + 1).padStart(2, '0');
          const base = year === currentYear ? 14 + i * 2 : 10 + i;
          return {
            month: `${year}-${m}`,
            customers: base,
            new_customers: Math.max(2, Math.round(base * 0.3)),
            renewed: Math.max(4, Math.round(base * 0.55)),
            covered: base + 4,
          };
        });
        return makeThenable({ data: { today, year, months }, error: null });
      }

      case 'jc_list_promotions_v33': {
        const list = promotions.map((p) => ({
          id: p.id,
          version: p.version,
          name: p.name,
          enabled: p.enabled,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          discount: { ...p.discount },
          targets: p.targets.map((t) => ({ ...t })),
        }));
        return makeThenable({ data: list, error: null });
      }

      case 'jc_public_promotions_v33': {
        const nowMs = Date.now();
        const activeList = promotions
          .filter(
            (p) =>
              p.enabled &&
              Date.parse(p.startsAt) <= nowMs &&
              Date.parse(p.endsAt) > nowMs
          )
          .map((p) => ({
            id: p.id,
            version: p.version,
            name: p.name,
            enabled: p.enabled,
            startsAt: p.startsAt,
            endsAt: p.endsAt,
            discount: { ...p.discount },
            targets: p.targets.map((t) => ({ ...t })),
          }));
        return makeThenable({ data: activeList, error: null });
      }

      case 'jc_save_promotion_v33': {
        const id = String(args.p_id ?? crypto.randomUUID());
        const expectedVersion = Number(args.p_expected_version ?? 0);
        const nameVal = String(args.p_name ?? '').trim();
        const enabledVal = Boolean(args.p_enabled);
        const startsAt = String(args.p_starts ?? new Date().toISOString());
        const endsAt = String(args.p_ends ?? new Date(Date.now() + 7 * 86_400_000).toISOString());
        const kind = args.p_kind === 'percent' ? 'percent' : 'fixed';
        const value = Number(args.p_value ?? 0);
        const rawTargets = Array.isArray(args.p_targets)
          ? (args.p_targets as { productId?: string; duration?: string }[]).map((t) => ({
              productId: String(t.productId ?? ''),
              duration: String(t.duration ?? ''),
            }))
          : [];

        const existing = promotions.find((p) => p.id === id);
        if (existing) {
          if (existing.version !== expectedVersion) {
            return makeThenable({
              data: null,
              error: { code: '40001', message: 'Promotion changed' },
            });
          }
          existing.version += 1;
          existing.name = nameVal;
          existing.enabled = enabledVal;
          existing.startsAt = startsAt;
          existing.endsAt = endsAt;
          existing.discount = { kind, value };
          existing.targets = rawTargets;
          existing.history.unshift({
            version: existing.version,
            name: existing.name,
            enabled: existing.enabled,
            startsAt: existing.startsAt,
            endsAt: existing.endsAt,
            discount: { ...existing.discount },
            targets: existing.targets.map((t) => ({ ...t })),
          });
          return makeThenable({
            data: {
              id: existing.id,
              version: existing.version,
              name: existing.name,
              enabled: existing.enabled,
              startsAt: existing.startsAt,
              endsAt: existing.endsAt,
              discount: { ...existing.discount },
              targets: existing.targets.map((t) => ({ ...t })),
            },
            error: null,
          });
        }

        const created: PreviewPromotion = {
          id,
          version: 1,
          name: nameVal,
          enabled: enabledVal,
          startsAt,
          endsAt,
          discount: { kind, value },
          targets: rawTargets,
          history: [
            {
              version: 1,
              name: nameVal,
              enabled: enabledVal,
              startsAt,
              endsAt,
              discount: { kind, value },
              targets: rawTargets.map((t) => ({ ...t })),
            },
          ],
        };
        promotions.unshift(created);
        return makeThenable({
          data: {
            id: created.id,
            version: created.version,
            name: created.name,
            enabled: created.enabled,
            startsAt: created.startsAt,
            endsAt: created.endsAt,
            discount: { ...created.discount },
            targets: created.targets.map((t) => ({ ...t })),
          },
          error: null,
        });
      }

      case 'jc_promotion_history_v33': {
        const id = String(args.p_id ?? '');
        const promo = promotions.find((p) => p.id === id);
        if (!promo) return makeThenable({ data: null, error: { code: 'P0002', message: 'Not found' } });
        return makeThenable({
          data: promo.history.map((h) => ({ id: promo.id, ...h })),
          error: null,
        });
      }

      case 'jc_delete_promotion_v33': {
        const id = String(args.p_id ?? '');
        const expectedVersion = Number(args.p_expected_version ?? 0);
        const confirmWord = String(args.p_confirm ?? '');
        if (confirmWord !== 'SUPPRIMER') {
          return makeThenable({
            data: null,
            error: { code: '22023', message: 'Invalid confirmation' },
          });
        }
        const idx = promotions.findIndex((p) => p.id === id);
        if (idx === -1) {
          return makeThenable({
            data: null,
            error: { code: 'P0002', message: 'Promotion not found' },
          });
        }
        const promo = promotions[idx];
        if (promo.version !== expectedVersion) {
          return makeThenable({
            data: null,
            error: { code: '40001', message: 'Promotion changed' },
          });
        }
        if (promo.enabled && Date.parse(promo.endsAt) > Date.now()) {
          return makeThenable({
            data: null,
            error: { code: 'JC001', message: 'Disable promotion first' },
          });
        }
        promotions.splice(idx, 1);
        return makeThenable({ data: id, error: null });
      }

      case 'jc_list_email_accounts_v2': {
        return makeThenable({
          data: emailAccounts.map((acc) => ({ ...acc })),
          error: null,
        });
      }

      case 'jc_upsert_email_account_v2': {
        const idArg = args.p_id ? String(args.p_id) : null;
        const emailVal = String(args.p_email ?? '').trim().toLowerCase();
        const serviceVal = String(args.p_service_family ?? '').trim();
        const capacityVal = Math.max(1, Math.min(50, Math.round(Number(args.p_capacity ?? 5))));
        const supplierExpiresVal = args.p_supplier_expires_on
          ? String(args.p_supplier_expires_on)
          : null;
        const monthlyCostVal =
          args.p_monthly_cost_xof === null || args.p_monthly_cost_xof === undefined
            ? null
            : Math.max(0, Math.round(Number(args.p_monthly_cost_xof)));
        const rawStatus = String(args.p_status ?? 'active');
        const statusVal: PreviewEmailAccount['status'] =
          rawStatus === 'reserve' || rawStatus === 'replace' || rawStatus === 'retired'
            ? rawStatus
            : 'active';
        const notesVal = String(args.p_notes ?? '').trim();

        if (!emailVal || !emailVal.includes('@') || !serviceVal) {
          return makeThenable({
            data: null,
            error: { code: '22023', message: 'Invalid email or service' },
          });
        }

        const dup = emailAccounts.find(
          (a) =>
            a.id !== idArg &&
            a.email.toLowerCase() === emailVal &&
            a.service_family.toLowerCase() === serviceVal.toLowerCase()
        );
        if (dup) {
          return makeThenable({
            data: null,
            error: { code: '23505', message: 'Duplicate email account for service' },
          });
        }

        const nowIso = new Date().toISOString();
        let savedId = idArg;
        if (idArg) {
          const existing = emailAccounts.find((a) => a.id === idArg);
          if (!existing) {
            return makeThenable({
              data: null,
              error: { code: 'P0002', message: 'Email account not found' },
            });
          }
          existing.email = emailVal;
          existing.service_family = serviceVal;
          existing.capacity = capacityVal;
          existing.supplier_expires_on = supplierExpiresVal;
          existing.monthly_cost_xof = monthlyCostVal;
          existing.status = statusVal;
          existing.notes = notesVal;
          existing.updated_at = nowIso;
        } else {
          savedId = crypto.randomUUID();
          emailAccounts.unshift({
            id: savedId,
            email: emailVal,
            service_family: serviceVal,
            capacity: capacityVal,
            supplier_expires_on: supplierExpiresVal,
            monthly_cost_xof: monthlyCostVal,
            status: statusVal,
            notes: notesVal,
            created_at: nowIso,
            updated_at: nowIso,
          });
        }
        accountCapacities.set(emailVal, {
          capacity: capacityVal,
          supplier_ends_on: supplierExpiresVal,
        });
        return makeThenable({ data: savedId, error: null });
      }

      case 'jc_delete_email_account_v2': {
        const id = String(args.p_id ?? '');
        const idx = emailAccounts.findIndex((a) => a.id === id);
        if (idx === -1) {
          return makeThenable({
            data: null,
            error: { code: 'P0002', message: 'Email account not found' },
          });
        }
        const target = emailAccounts[idx];
        const hasOpenSubs = subscriptions.some(
          (s) =>
            s.state !== 'archived' &&
            s.state !== 'trash' &&
            s.assigned_email.trim().toLowerCase() === target.email.toLowerCase()
        );
        if (hasOpenSubs) {
          return makeThenable({
            data: null,
            error: { code: 'JC001', message: 'Active subscriptions still use this email' },
          });
        }
        emailAccounts.splice(idx, 1);
        return makeThenable({ data: id, error: null });
      }

      case 'jc_migrate_email_account_v2': {
        const sourceEmail = String(args.p_source_email ?? '').trim().toLowerCase();
        const targetEmail = String(args.p_target_email ?? '').trim().toLowerCase();
        const serviceFamily = String(args.p_service_family ?? '').trim() || 'Service';
        const subIds = Array.isArray(args.p_subscription_ids)
          ? new Set(args.p_subscription_ids.map((x) => String(x)))
          : new Set<string>();
        const oldStatusRaw = String(args.p_old_status ?? 'retired');
        const oldStatus: PreviewEmailAccount['status'] =
          oldStatusRaw === 'replace' ? 'replace' : 'retired';

        if (!sourceEmail || !targetEmail || sourceEmail === targetEmail) {
          return makeThenable({
            data: null,
            error: { code: '22023', message: 'Invalid migration emails' },
          });
        }

        let migratedCount = 0;
        for (const sub of subscriptions) {
          if (
            sub.state !== 'archived' &&
            sub.state !== 'trash' &&
            sub.assigned_email.trim().toLowerCase() === sourceEmail &&
            (subIds.size === 0 || subIds.has(sub.id))
          ) {
            sub.assigned_email = targetEmail;
            sub.period_revision += 1;
            sub.events.unshift({
              id: 'ev-mig-' + crypto.randomUUID().slice(0, 8),
              kind: 'corrected',
              occurred_at: new Date().toISOString(),
            });
            migratedCount += 1;
          }
        }

        const nowIso = new Date().toISOString();
        const existingSource = emailAccounts.find(
          (a) => a.email.toLowerCase() === sourceEmail
        );
        if (existingSource) {
          existingSource.status = oldStatus;
          existingSource.updated_at = nowIso;
        } else {
          const capInfo = accountCapacities.get(sourceEmail);
          emailAccounts.push({
            id: crypto.randomUUID(),
            email: sourceEmail,
            service_family: serviceFamily,
            capacity: capInfo?.capacity ?? 5,
            supplier_expires_on: capInfo?.supplier_ends_on ?? null,
            monthly_cost_xof: null,
            status: oldStatus,
            notes: '',
            created_at: nowIso,
            updated_at: nowIso,
          });
        }

        const existingTarget = emailAccounts.find(
          (a) => a.email.toLowerCase() === targetEmail
        );
        if (existingTarget) {
          existingTarget.status = 'active';
          existingTarget.updated_at = nowIso;
          accountCapacities.set(targetEmail, {
            capacity: existingTarget.capacity,
            supplier_ends_on: existingTarget.supplier_expires_on,
          });
        } else {
          const capInfo = accountCapacities.get(targetEmail);
          emailAccounts.unshift({
            id: crypto.randomUUID(),
            email: targetEmail,
            service_family: serviceFamily,
            capacity: capInfo?.capacity ?? 5,
            supplier_expires_on: capInfo?.supplier_ends_on ?? null,
            monthly_cost_xof: null,
            status: 'active',
            notes: '',
            created_at: nowIso,
            updated_at: nowIso,
          });
          if (!capInfo) {
            accountCapacities.set(targetEmail, { capacity: 5, supplier_ends_on: null });
          }
        }

        return makeThenable({
          data: {
            migrated_count: migratedCount,
            source_email: sourceEmail,
            target_email: targetEmail,
          },
          error: null,
        });
      }

      default:
        return makeThenable({ data: null, error: null });
    }
  }

  function createTableQuery(table: string) {
    type FilterFn = (row: Record<string, unknown>) => boolean;
    const filters: FilterFn[] = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let limitCount: number | null = null;
    let countMode: string | null = null;
    let headOnly = false;
    let singleRow = false;

    const getSource = (): Record<string, unknown>[] => {
      if (table === 'jc_customers') {
        return customers.map((c) => ({ ...c }));
      }
      if (table === 'jc_products') {
        return products.map((p) => ({ ...p }));
      }
      if (table === 'jc_prices') {
        return prices.map((p) => ({ ...p }));
      }
      if (table === 'jc_subscriptions') {
        return [];
      }
      return [];
    };

    const execute = () => {
      let rows = getSource().filter((r) => filters.every((f) => f(r)));
      const totalCount = rows.length;
      if (orderCol) {
        const col = orderCol;
        rows = [...rows].sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return orderAsc ? av.localeCompare(bv, 'fr') : bv.localeCompare(av, 'fr');
        });
      }
      if (rangeFrom !== null && rangeTo !== null) {
        rows = rows.slice(rangeFrom, rangeTo + 1);
      } else if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }

      if (singleRow) {
        const item = rows[0] ?? null;
        return {
          data: item,
          error: item ? null : { message: 'Not found' },
          count: countMode ? totalCount : null,
        };
      }
      return {
        data: headOnly ? null : rows,
        error: null,
        count: countMode ? totalCount : null,
      };
    };

    const q = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        countMode = opts?.count ?? null;
        headOnly = Boolean(opts?.head);
        return q;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return q;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return q;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val));
        return q;
      },
      not(col: string, op: string, val: unknown) {
        if (op === 'is' && val === null) {
          filters.push((r) => r[col] != null);
        } else {
          filters.push((r) => r[col] !== val);
        }
        return q;
      },
      ilike(col: string, pattern: string) {
        const needle = normalize(pattern.replace(/^%|%$/g, ''));
        filters.push((r) => normalize(String(r[col] ?? '')).includes(needle));
        return q;
      },
      or(expr: string) {
        const parts = expr.split(',').map((s) => s.trim());
        filters.push((r) =>
          parts.some((p) => {
            const [col, op, ...rest] = p.split('.');
            const raw = rest.join('.');
            if (op === 'ilike') {
              const needle = normalize(raw.replace(/^%|%$/g, ''));
              return normalize(String(r[col] ?? '')).includes(needle);
            }
            return false;
          })
        );
        return q;
      },
      gt(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') > val);
        return q;
      },
      lte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') <= val);
        return q;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return q;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return q;
      },
      limit(n: number) {
        limitCount = n;
        return q;
      },
      single() {
        singleRow = true;
        return q;
      },
      abortSignal() {
        return q;
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: ReturnType<typeof execute>) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        return Promise.resolve(execute()).then(onfulfilled, onrejected);
      },
    };
    return q;
  }

  const mockClient = {
    auth: {
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async stopAutoRefresh() {},
      async getSession() {
        return {
          data: { session: { user: { id: 'preview-owner', email: 'owner@jcservices.bf' } } },
          error: null,
        };
      },
      async getUser() {
        return {
          data: { user: { id: 'preview-owner', email: 'owner@jcservices.bf' } },
          error: null,
        };
      },
      async signOut() {
        return { error: null };
      },
    },
    rpc: (name: string, args?: Record<string, unknown>) => handleRpc(name, args),
    from: (table: string) => createTableQuery(table),
  };

  return mockClient as unknown as SupabaseClient;
}
