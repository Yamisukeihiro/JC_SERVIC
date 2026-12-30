import { downloadExcelFromCsv } from '../../../shared/domain/excelWorkbook.ts';

export interface CsvClientRow {
  id: string;
  name: string;
  phone?: string | null;
  archived_at?: string | null;
}

export interface CsvSubscriptionV2Row {
  id: string;
  customer_name: string;
  phone?: string | null;
  historical_label: string;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  status: string;
  starts_on?: string | null;
  ends_on?: string | null;
  latest_ends_on?: string | null;
  activation_state?: string | null;
  latest_catalogue_price?: number | null;
  catalogue_price?: number | null;
  source?: string | null;
}

export interface CsvLegacySubscriptionRow {
  id: string;
  customer_name: string;
  phone?: string | null;
  product_name: string;
  duration?: string | null;
  status: string;
  starts_on: string;
  expires_on: string;
}

export interface CsvRegisterSubscriptionRow {
  id: string;
  last_name: string;
  first_name?: string | null;
  phone?: string | null;
  assigned_email?: string | null;
  service: string;
  starts_on: string;
  months: number;
  expires_on: string;
  note?: string | null;
  status: string;
}

const V2_STATUS_LABELS: Record<string, string> = {
  draft: 'Brouillon',
  planned: 'Planifié',
  pending_activation: 'Activation en attente',
  active: 'Actif',
  due_soon: 'Échéance sous 7 jours',
  expired: 'Expiré',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  archived: 'Archivé',
};

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manuel',
  store: 'Store',
  legacy_local: 'Ancien Manager',
  migration: 'Migration',
};

const ACTIVATION_LABELS: Record<string, string> = {
  activated: 'Activé',
  pending: 'En attente',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
};

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const cleaned = String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  const neutralized = /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/u.test(cleaned)
    ? `'${cleaned}`
    : cleaned;
  return /[;"\r\n]/.test(neutralized)
    ? `"${neutralized.replace(/"/g, '""')}"`
    : neutralized;
}

function buildCsvDocument(headers: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const lines = [headers.map(escapeCsvCell).join(';')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(';'));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function buildClientsCsv(clients: readonly CsvClientRow[]): string {
  return buildCsvDocument(
    ['Identifiant', 'Nom', 'Téléphone', 'Statut', 'Archivé le'],
    clients.map((c) => [
      c.id,
      c.name,
      c.phone ?? '',
      c.archived_at ? 'Archivé' : 'Actif',
      c.archived_at ? c.archived_at.slice(0, 10) : '',
    ])
  );
}

export function buildSubscriptionsV2Csv(rows: readonly CsvSubscriptionV2Row[]): string {
  return buildCsvDocument(
    [
      'Identifiant',
      'Client',
      'Téléphone',
      'Service / Formule',
      'Statut',
      'Début',
      'Fin (non incluse)',
      'Activation',
      'Tarif catalogue (FCFA)',
      'Source',
    ],
    rows.map((r) => {
      const offer = r.displayed_formula_label || r.formula_label || r.historical_label;
      const price = r.latest_catalogue_price ?? r.catalogue_price ?? '';
      return [
        r.id,
        r.customer_name,
        r.phone ?? '',
        offer,
        V2_STATUS_LABELS[r.status] ?? r.status,
        r.starts_on ?? '',
        r.ends_on ?? r.latest_ends_on ?? '',
        r.activation_state ? (ACTIVATION_LABELS[r.activation_state] ?? r.activation_state) : '',
        price,
        r.source ? (SOURCE_LABELS[r.source] ?? r.source) : '',
      ];
    })
  );
}

export function buildLegacySubscriptionsCsv(rows: readonly CsvLegacySubscriptionRow[]): string {
  return buildCsvDocument(
    ['Identifiant', 'Client', 'Téléphone', 'Service', 'Durée', 'Statut', 'Début', 'Expiration'],
    rows.map((r) => [
      r.id,
      r.customer_name,
      r.phone ?? '',
      r.product_name,
      r.duration ?? '',
      r.status,
      r.starts_on,
      r.expires_on,
    ])
  );
}

export function buildRegisterSubscriptionsCsv(rows: readonly CsvRegisterSubscriptionRow[]): string {
  return buildCsvDocument(
    [
      'Identifiant',
      'Nom',
      'Prénom',
      'Téléphone',
      'E-mail attribué',
      'Service',
      'Début',
      'Durée (mois)',
      'Expiration',
      'Statut',
      'Note',
    ],
    rows.map((r) => [
      r.id,
      r.last_name,
      r.first_name ?? '',
      r.phone ?? '',
      r.assigned_email ?? '',
      r.service,
      r.starts_on,
      r.months,
      r.expires_on,
      r.status,
      r.note ?? '',
    ])
  );
}

export function csvExportFilename(prefix: string, suffix?: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const safeSuffix = suffix ? `-${suffix.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}` : '';
  return `jc-${prefix}${safeSuffix}-${date}.csv`;
}

function inferSheetNameFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.includes('clients')) return 'Clients';
  if (lower.includes('registre')) return 'Registre abonnements';
  if (lower.includes('abonnements')) return 'Abonnements';
  return 'Données';
}

export function downloadCsvFile(
  filename: string,
  csvContent: string,
  sheetName?: string
): void {
  downloadExcelFromCsv(filename, csvContent, sheetName ?? inferSheetNameFromFilename(filename));
}
