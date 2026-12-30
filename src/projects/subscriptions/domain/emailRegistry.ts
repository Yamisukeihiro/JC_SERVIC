import {
  defaultCapacityForService,
  normalizeAccountEmail,
  supplierValidity,
  type AccountHealthState,
  type SharedAccountGroup,
  type SharedAccountSeatRow,
  type SharedAccountsSummary,
  type SupplierGap,
  type SupplierValidity,
} from './sharedAccounts.ts';

export type MailAccountStatus = 'active' | 'reserve' | 'replace' | 'retired';

export interface ManagedEmailAccount {
  id: string;
  account_key?: string;
  interrupted?: boolean;
  email: string;
  service_family: string;
  capacity: number;
  supplier_expires_on: string | null;
  monthly_cost_xof: number | null;
  status: MailAccountStatus;
  notes: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface UnifiedEmailAccount {
  key: string;
  registryId: string | null;
  email: string;
  serviceFamily: string;
  status: MailAccountStatus;
  monthlyCostXof: number | null;
  notes: string;
  defaultCapacity: number;
  capacity: number;
  occupiedCount: number;
  reservedCount: number;
  committedCount: number;
  availableSeats: number;
  occupancyPercent: number;
  supplierEnd: string | null;
  supplierStart: string | null;
  gaps: SupplierGap[];
  interrupted: boolean;
  validity: SupplierValidity;
  uncoveredCount: number;
  needsAttention: boolean;
  dueSoonCount: number;
  health: AccountHealthState;
  nextExpiry: string | null;
  members: SharedAccountSeatRow[];
  isReserveEmpty: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UnifiedEmailInventory {
  accounts: UnifiedEmailAccount[];
  totalAccounts: number;
  reserveAccounts: number;
  replaceAccounts: number;
  retiredAccounts: number;
  attentionCount: number;
  overloadedAccounts: number;
  fullAccounts: number;
  availableAccounts: number;
  totalOccupiedSeats: number;
  totalReservedSeats: number;
  totalAvailableSeats: number;
  totalMonthlyCostXof: number;
}

export interface ManagedEmailInput {
  id?: string | null;
  email: string;
  service_family: string;
  capacity: number;
  supplier_expires_on: string | null;
  monthly_cost_xof: number | null;
  status: MailAccountStatus;
  notes: string;
}

export interface AccountMigrationPlan {
  sourceEmail: string;
  targetEmail: string;
  serviceFamily: string;
  affectedSubscriptions: SharedAccountSeatRow[];
  subscriptionIds: string[];
  affectedCount: number;
  markOldStatus: 'replace' | 'retired' | null;
  willExceedCapacity: boolean;
  targetAvailableSeats: number | null;
  title: string;
  message: string;
  confirmLabel: string;
}

export const MAIL_STATUS_LABELS: Record<MailAccountStatus, string> = {
  active: 'Actif',
  reserve: 'En réserve',
  replace: 'À remplacer',
  retired: 'Retiré',
};

export const MAIL_STATUS_TONES: Record<MailAccountStatus, 'ok' | 'info' | 'warn' | 'neutral'> = {
  active: 'ok',
  reserve: 'info',
  replace: 'warn',
  retired: 'neutral',
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = new Set<MailAccountStatus>(['active', 'reserve', 'replace', 'retired']);

function normalizeCompare(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function validateManagedEmailInput(
  input: ManagedEmailInput
): { ok: true; value: Omit<ManagedEmailAccount, 'id'> & { id: string | null } } | { ok: false; error: string } {
  const email = normalizeAccountEmail(input.email);
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: 'Saisissez une adresse e-mail valide.' };
  }
  const service_family = input.service_family.trim();
  if (!service_family || service_family.length > 80) {
    return { ok: false, error: 'Indiquez le service associé (ex. Netflix, ChatGPT Plus).' };
  }
  const capacity = Number(input.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) {
    return { ok: false, error: 'La capacité doit être comprise entre 1 et 50 places.' };
  }
  const supplier_expires_on = input.supplier_expires_on?.trim() || null;
  if (supplier_expires_on && !ISO_DATE_RE.test(supplier_expires_on)) {
    return { ok: false, error: 'Date d’expiration fournisseur invalide.' };
  }
  const rawCost = input.monthly_cost_xof;
  let monthly_cost_xof: number | null = null;
  if (rawCost !== null && rawCost !== undefined && !Number.isNaN(Number(rawCost))) {
    const parsed = Math.round(Number(rawCost));
    if (parsed < 0 || parsed > 50_000_000) {
      return { ok: false, error: 'Le coût mensuel doit être positif.' };
    }
    monthly_cost_xof = parsed;
  }
  const status = VALID_STATUSES.has(input.status) ? input.status : 'active';
  const notes = input.notes.trim().slice(0, 1000);

  return {
    ok: true,
    value: {
      id: input.id ?? null,
      email,
      service_family,
      capacity,
      supplier_expires_on,
      monthly_cost_xof,
      status,
      notes,
    },
  };
}

function registryPairKey(email: string, serviceFamily: string): string {
  return `${normalizeAccountEmail(email)}::${normalizeCompare(serviceFamily)}`;
}

/**
 * Combines live subscription-derived shared account groups with explicitly
 * registered supplier email accounts (including empty reserve accounts).
 */
export function mergeRegistryWithSharedGroups(
  summary: SharedAccountsSummary,
  registry: readonly ManagedEmailAccount[],
  today: string
): UnifiedEmailInventory {
  const registryByPair = new Map<string, ManagedEmailAccount>();
  const registryByKey = new Map<string, ManagedEmailAccount>();
  const matchedRegistryIds = new Set<string>();

  for (const item of registry) {
    if (item.account_key) registryByKey.set(item.account_key, item);
    else registryByPair.set(registryPairKey(item.email, item.service_family), item);
  }

  const accounts: UnifiedEmailAccount[] = [];

  for (const group of summary.groups) {
    const pairKey = registryPairKey(group.email, group.serviceFamily);
    const record = registryByKey.get(group.key) ?? registryByPair.get(pairKey);
    const reg = record && !matchedRegistryIds.has(record.id) ? record : null;
    if (reg) matchedRegistryIds.add(reg.id);

    const capacity = reg?.capacity ?? group.capacity;
    const supplierEnd = group.supplierEnd ?? reg?.supplier_expires_on ?? null;
    const validity = supplierValidity(supplierEnd, today);
    const interrupted = group.interrupted || Boolean(reg?.interrupted);
    const unavailable = interrupted || validity === 'expired';
    const availableSeats = unavailable || reg?.status === 'retired' || reg?.status === 'replace'
      ? 0 : Math.max(0, capacity - group.committedCount);
    const health: AccountHealthState =
      unavailable
        ? 'expired'
        : group.committedCount > capacity
          ? 'overloaded'
          : group.committedCount === capacity
            ? 'full'
            : 'available';
    const status: MailAccountStatus = reg?.status ?? 'active';
    const needsAttention =
      group.needsAttention || interrupted ||
      status === 'replace' ||
      validity === 'expired' ||
      validity === 'soon' ||
      health === 'overloaded';

    accounts.push({
      key: group.key,
      registryId: reg?.id ?? null,
      email: group.email,
      serviceFamily: reg?.service_family || group.serviceFamily,
      status,
      monthlyCostXof: reg?.monthly_cost_xof ?? null,
      notes: reg?.notes ?? '',
      defaultCapacity: group.defaultCapacity,
      capacity,
      occupiedCount: group.occupiedCount,
      reservedCount: group.reservedCount,
      committedCount: group.committedCount,
      availableSeats,
      occupancyPercent: capacity > 0 ? Math.min(100, Math.round((group.committedCount / capacity) * 100)) : 0,
      supplierEnd,
      supplierStart: group.supplierStart,
      gaps: group.gaps,
      interrupted,
      validity,
      uncoveredCount: group.uncoveredCount,
      needsAttention,
      dueSoonCount: group.dueSoonCount,
      health,
      nextExpiry: group.nextExpiry,
      members: group.members,
      isReserveEmpty: false,
      createdAt: reg?.created_at ?? null,
      updatedAt: reg?.updated_at ?? null,
    });
  }

  for (const reg of registry) {
    if (matchedRegistryIds.has(reg.id)) continue;
    const email = normalizeAccountEmail(reg.email);
    const validity = supplierValidity(reg.supplier_expires_on, today);
    const unavailable = validity === 'expired' || Boolean(reg.interrupted);
    const health: AccountHealthState = unavailable ? 'expired' : 'available';
    const availableSeats =
      unavailable || reg.status === 'retired' || reg.status === 'replace' ? 0 : reg.capacity;
    const needsAttention =
      reg.status === 'replace' ||
      (reg.status !== 'retired' && (unavailable || validity === 'soon'));

    accounts.push({
      key: reg.account_key ?? `registry::${reg.id}`,
      registryId: reg.id,
      email,
      serviceFamily: reg.service_family,
      status: reg.status,
      monthlyCostXof: reg.monthly_cost_xof,
      notes: reg.notes,
      defaultCapacity: defaultCapacityForService(reg.service_family),
      capacity: reg.capacity,
      occupiedCount: 0,
      reservedCount: 0,
      committedCount: 0,
      availableSeats,
      occupancyPercent: 0,
      supplierEnd: reg.supplier_expires_on,
      supplierStart: null,
      gaps: [],
      interrupted: Boolean(reg.interrupted),
      validity,
      uncoveredCount: 0,
      needsAttention,
      dueSoonCount: 0,
      health,
      nextExpiry: null,
      members: [],
      isReserveEmpty: availableSeats > 0,
      createdAt: reg.created_at ?? null,
      updatedAt: reg.updated_at ?? null,
    });
  }

  const statusOrder: Record<MailAccountStatus, number> = {
    replace: 0,
    active: 1,
    reserve: 2,
    retired: 3,
  };

  accounts.sort((a, b) => {
    if (a.status === 'retired' && b.status !== 'retired') return 1;
    if (b.status === 'retired' && a.status !== 'retired') return -1;
    if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    if (b.committedCount !== a.committedCount) return b.committedCount - a.committedCount;
    return a.email.localeCompare(b.email, 'fr', { sensitivity: 'base' });
  });

  const liveAccounts = accounts.filter((a) => a.status !== 'retired');

  return {
    accounts,
    totalAccounts: liveAccounts.length,
    reserveAccounts: liveAccounts.filter((a) => a.availableSeats > 0 && (a.status === 'reserve' || a.isReserveEmpty)).length,
    replaceAccounts: accounts.filter((a) => a.status === 'replace').length,
    retiredAccounts: accounts.filter((a) => a.status === 'retired').length,
    attentionCount: liveAccounts.filter((a) => a.needsAttention).length,
    overloadedAccounts: liveAccounts.filter((a) => a.health === 'overloaded').length,
    fullAccounts: liveAccounts.filter((a) => a.health === 'full').length,
    availableAccounts: liveAccounts.filter((a) => a.health === 'available' && a.status !== 'replace').length,
    totalOccupiedSeats: liveAccounts.reduce((s, a) => s + a.occupiedCount, 0),
    totalReservedSeats: liveAccounts.reduce((s, a) => s + a.reservedCount, 0),
    totalAvailableSeats: liveAccounts.reduce((s, a) => s + a.availableSeats, 0),
    totalMonthlyCostXof: liveAccounts.reduce((s, a) => s + (a.monthlyCostXof ?? 0), 0),
  };
}

/**
 * Projects unified email inventory into SharedAccountGroup[] so reserve/stock
 * accounts also appear inside the Guided Shared Account Picker.
 */
export function toSuggestibleAccountGroups(
  accounts: readonly UnifiedEmailAccount[]
): SharedAccountGroup[] {
  return accounts
    .filter((a) => a.status !== 'retired' && a.status !== 'replace' && !a.interrupted && a.validity !== 'expired')
    .map((a) => ({
      key: a.key,
      email: a.email,
      serviceFamily: a.serviceFamily,
      defaultCapacity: a.defaultCapacity,
      capacity: a.capacity,
      occupiedCount: a.occupiedCount,
      reservedCount: a.reservedCount,
      committedCount: a.committedCount,
      supplierEnd: a.supplierEnd,
      supplierStart: a.supplierStart,
      gaps: a.gaps,
      interrupted: a.interrupted,
      validity: a.validity,
      uncoveredCount: a.uncoveredCount,
      needsAttention: a.needsAttention,
      dueSoonCount: a.dueSoonCount,
      availableSeats: a.availableSeats,
      occupancyPercent: a.occupancyPercent,
      health: a.health,
      nextExpiry: a.nextExpiry,
      members: a.members,
    }));
}

/**
 * Lists compatible target accounts for migrating clients away from a source account.
 */
export function findMigrationTargets(
  source: UnifiedEmailAccount,
  allAccounts: readonly UnifiedEmailAccount[]
): UnifiedEmailAccount[] {
  const sourceFamily = normalizeCompare(source.serviceFamily);
  const sourceEmail = normalizeAccountEmail(source.email);

  return allAccounts
    .filter((candidate) => {
      if (normalizeAccountEmail(candidate.email) === sourceEmail) return false;
      if (candidate.status === 'retired' || candidate.status === 'replace') return false;
      if (candidate.validity === 'expired' || candidate.interrupted) return false;
      return normalizeCompare(candidate.serviceFamily) === sourceFamily;
    })
    .sort((a, b) => {
      const aFits = a.availableSeats >= source.committedCount ? 0 : 1;
      const bFits = b.availableSeats >= source.committedCount ? 0 : 1;
      if (aFits !== bFits) return aFits - bFits;
      if (b.availableSeats !== a.availableSeats) return b.availableSeats - a.availableSeats;
      return (b.supplierEnd ?? '').localeCompare(a.supplierEnd ?? '');
    });
}

export function buildAccountMigrationPlan(
  source: UnifiedEmailAccount,
  rawTargetEmail: string,
  options: {
    markOldStatus?: 'replace' | 'retired' | null;
    targetAccount?: UnifiedEmailAccount | null;
  } = {}
): AccountMigrationPlan | null {
  const targetEmail = normalizeAccountEmail(rawTargetEmail);
  const sourceEmail = normalizeAccountEmail(source.email);
  if (!EMAIL_RE.test(targetEmail) || targetEmail === sourceEmail) return null;
  if (!source.members.length) return null;

  const affectedCount = source.members.length;
  const targetAvailableSeats = options.targetAccount ? options.targetAccount.availableSeats : null;
  const willExceedCapacity =
    targetAvailableSeats !== null && affectedCount > targetAvailableSeats;
  const markOldStatus = options.markOldStatus ?? 'retired';

  const statusNote =
    markOldStatus === 'retired'
      ? ` L’ancien compte (${sourceEmail}) sera marqué « Retiré ».`
      : markOldStatus === 'replace'
        ? ` L’ancien compte (${sourceEmail}) restera marqué « À remplacer ».`
        : '';
  const capacityNote = willExceedCapacity
    ? ` Attention : le compte cible dispose de ${targetAvailableSeats} place${targetAvailableSeats === 1 ? '' : 's'} libre${targetAvailableSeats === 1 ? '' : 's'} pour ${affectedCount} abonnement${affectedCount > 1 ? 's' : ''} à transférer.`
    : '';

  return {
    sourceEmail,
    targetEmail,
    serviceFamily: source.serviceFamily,
    affectedSubscriptions: source.members,
    subscriptionIds: source.members.map((m) => m.id),
    affectedCount,
    markOldStatus,
    willExceedCapacity,
    targetAvailableSeats,
    title: `Migrer ${affectedCount} client${affectedCount > 1 ? 's' : ''} vers ${targetEmail}`,
    message: `Transférer ${affectedCount} abonnement${affectedCount > 1 ? 's' : ''} ${source.serviceFamily} de ${sourceEmail} vers ${targetEmail}.${statusNote}${capacityNote}`,
    confirmLabel: `Confirmer la migration (${affectedCount})`,
  };
}

export function buildMigrationClientMessage(
  member: { customer_name: string; historical_label: string },
  targetEmail: string
): string {
  const name = member.customer_name.trim() || 'Client';
  const service = member.historical_label.trim() || 'votre abonnement';
  return `Bonjour ${name}, afin d’assurer la continuité de votre accès ${service}, nous avons transféré votre abonnement vers le nouveau compte ${targetEmail}. Répondez à ce message dès que vous souhaitez les informations de connexion. — JC Services`;
}

export function buildMigrationWhatsAppLink(
  phone: string | null | undefined,
  memberName: string,
  serviceLabel: string,
  targetEmail: string
): string | null {
  const digits = (phone ?? '').replace(/[^\d]/g, '');
  if (digits.length < 8) return null;
  const text = buildMigrationClientMessage(
    { customer_name: memberName, historical_label: serviceLabel },
    targetEmail
  );
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildMigrationBulkDigest(
  members: readonly { customer_name: string; phone?: string | null; historical_label: string }[],
  targetEmail: string
): string {
  return members
    .map((m) => {
      const header = `${m.customer_name}${m.phone ? ` (${m.phone})` : ''}`;
      return `${header}\n${buildMigrationClientMessage(m, targetEmail)}`;
    })
    .join('\n\n---\n\n');
}

export function emailRegistryError(code?: string | null, message?: string | null): string {
  if (code === '42501') return 'Action réservée au propriétaire.';
  if (code === 'JC003') return 'Ces comptes correspondent à des services différents. Vérifiez le service choisi.';
  if (code === 'JC004') return 'Compte de destination indisponible. Vérifiez son statut et sa validité fournisseur.';
  if (code === 'JC005') return 'Il manque des places sur le compte de destination, réservations comprises.';
  if (code === '40001') return 'Les abonnements ont changé ou le service est ambigu. Actualisez le répertoire avant de réessayer.';
  if (code === 'P0002') return 'Compte introuvable. Actualisez le répertoire.';
  if (code === '22023') return 'Vérifiez l’adresse, le service et les valeurs saisies.';
  if (code === '23505') return 'Cette adresse e-mail existe déjà pour ce service.';
  if (code === 'JC001') return 'Des abonnements utilisent encore ce compte. Migrez-les avant de le retirer ou de changer son adresse.';
  if (
    code === '42883' ||
    code === '42P01' ||
    message?.includes('jc_email_accounts') ||
    message?.includes('jc_migrate_email_account_v2')
  ) {
    return 'La migration SQL du répertoire des mails n’est pas encore déployée sur Supabase (docs/sql/manager-v2-email-registry.candidate.sql).';
  }
  return 'Opération non confirmée. Vérifiez la connexion et réessayez.';
}
