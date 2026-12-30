import {
  isValidInternationalPhone,
  normalizeAuditPhone,
  type AuditedCustomerEntry,
} from './customerAudit.ts';

export interface CustomerMergePlan {
  primary: AuditedCustomerEntry;
  duplicates: AuditedCustomerEntry[];
  duplicateIds: string[];
  subscriptionsToMove: number;
  activeSubscriptionsToMove: number;
  resolvedPhone: string;
  phoneInherited: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  successMessage: string;
}

/**
 * Selects the strongest candidate to keep as the primary customer record:
 * 1. Most active subscriptions
 * 2. Most total current subscriptions
 * 3. Valid international phone number
 * 4. Earliest created_at timestamp
 */
export function pickRecommendedPrimaryCustomer(
  members: readonly AuditedCustomerEntry[]
): AuditedCustomerEntry | null {
  if (!members.length) return null;
  const sorted = [...members].sort((a, b) => {
    if (b.activeSubscriptions !== a.activeSubscriptions) {
      return b.activeSubscriptions - a.activeSubscriptions;
    }
    if (b.totalCurrentSubscriptions !== a.totalCurrentSubscriptions) {
      return b.totalCurrentSubscriptions - a.totalCurrentSubscriptions;
    }
    const aPhoneValid = isValidInternationalPhone(a.phone) ? 1 : 0;
    const bPhoneValid = isValidInternationalPhone(b.phone) ? 1 : 0;
    if (bPhoneValid !== aPhoneValid) return bPhoneValid - aPhoneValid;

    if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
      return a.createdAt.localeCompare(b.createdAt);
    }
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
  return sorted[0];
}

/**
 * Builds a deterministic merge plan consolidating duplicate customer records
 * into a single chosen primary fiche.
 */
export function buildCustomerMergePlan(
  primary: AuditedCustomerEntry,
  groupMembers: readonly AuditedCustomerEntry[]
): CustomerMergePlan | null {
  const duplicates = groupMembers.filter((m) => m.id !== primary.id);
  if (!duplicates.length) return null;
  const phones = new Set([primary, ...duplicates].map((item) => normalizeAuditPhone(item.phone)).filter(Boolean));
  if (phones.size > 1) return null;

  const subscriptionsToMove = duplicates.reduce(
    (sum, item) => sum + item.totalCurrentSubscriptions,
    0
  );
  const activeSubscriptionsToMove = duplicates.reduce(
    (sum, item) => sum + item.activeSubscriptions,
    0
  );

  const primaryHasValidPhone = isValidInternationalPhone(primary.phone);
  const inheritedValid = !primaryHasValidPhone
    ? duplicates.find((d) => isValidInternationalPhone(d.phone))?.phone ?? ''
    : '';
  const fallbackPhone =
    primary.phone.trim() || duplicates.find((d) => d.phone.trim())?.phone.trim() || '';
  const resolvedPhone = primaryHasValidPhone
    ? primary.phone.trim()
    : inheritedValid.trim() || fallbackPhone;
  const phoneInherited = !primaryHasValidPhone && Boolean(resolvedPhone) && resolvedPhone !== primary.phone.trim();

  const duplicateNames = duplicates.map((d) => `« ${d.name} »`).join(', ');
  const subPart =
    subscriptionsToMove > 0
      ? `${subscriptionsToMove} abonnement${subscriptionsToMove > 1 ? 's' : ''} rattaché${subscriptionsToMove > 1 ? 's' : ''} ${subscriptionsToMove > 1 ? 'seront' : 'sera'} transféré${subscriptionsToMove > 1 ? 's' : ''} vers « ${primary.name} ».`
      : `Aucun abonnement courant à transférer.`;
  const phonePart = phoneInherited
    ? ` Le numéro ${resolvedPhone} sera repris sur la fiche conservée.`
    : '';

  return {
    primary,
    duplicates,
    duplicateIds: duplicates.map((d) => d.id),
    subscriptionsToMove,
    activeSubscriptionsToMove,
    resolvedPhone,
    phoneInherited,
    title: `Fusionner vers ${primary.name}`,
    message: `Conserver « ${primary.name} » et archiver ${duplicateNames} ? ${subPart}${phonePart} Les commandes et les abonnements archivés seront aussi rattachés à la fiche conservée. Restaurer un doublon n’annulera pas la fusion.`,
    confirmLabel: 'Confirmer la fusion',
    successMessage: `Fusion terminée : ${duplicates.length} doublon${duplicates.length > 1 ? 's' : ''} regroupé${duplicates.length > 1 ? 's' : ''} dans « ${primary.name} ».`,
  };
}

export function customerMergeError(
  code?: string | null,
  message?: string | null
): string {
  if (code === '42501') return 'Fusion réservée au propriétaire.';
  if (code === 'P0002') return 'Fiche client introuvable. Actualisez la liste puis réessayez.';
  if (code === '22023') return 'Sélection de doublons invalide pour la fusion.';
  if (code === 'JC002') return 'Les numéros sont différents. Vérifiez les fiches avant de les fusionner.';
  if (code === '23503') return 'Un historique protégé est lié à un doublon. Les fiches restent séparées.';
  if (code === '40001') return 'Ces fiches ont changé. Actualisez la liste et vérifiez les contacts.';
  if (code === '42883' || message?.includes('jc_merge_customers_v2')) {
    return 'La fonction SQL de fusion n’est pas encore déployée sur Supabase (docs/sql/manager-v2-customer-merge.candidate.sql).';
  }
  return 'Fusion non confirmée. Vérifiez la connexion et réessayez.';
}
