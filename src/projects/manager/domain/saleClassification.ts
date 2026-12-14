export type SaleKind = 'subscription' | 'one_time';

export type ProductNature =
  | 'subscription'
  | 'one_time'
  | 'permanent_license'
  | 'digital_service'
  | 'physical_accessory';

export type CommercialStage =
  | 'prospect'
  | 'info_request'
  | 'purchase_request'
  | 'confirmed_order'
  | 'awaiting_payment'
  | 'verified_payment'
  | 'one_time_purchase'
  | 'subscription_pending_activation'
  | 'subscription_active'
  | 'subscription_expired'
  | 'renewal'
  | 'abandoned_request'
  | 'cancelled_order'
  | 'refunded';

export type OrderLifecycleStatus = 'inquiry' | 'pending' | 'confirmed' | 'fulfilled' | 'cancelled' | 'abandoned';
export type PaymentLifecycleStatus = 'unpaid' | 'proof_submitted' | 'partial' | 'verified' | 'refunded';
export type DeliveryLifecycleStatus = 'not_started' | 'pending' | 'delivered';
export type SubscriptionLifecycleStatus =
  | 'not_applicable'
  | 'pending_activation'
  | 'active'
  | 'due_soon'
  | 'expired'
  | 'cancelled';

export interface SaleItemLike {
  months?: number | null;
  duration?: string | null;
  category?: string | null;
  nature?: ProductNature | null;
}

export interface CommercialRecordInput {
  orderStatus: OrderLifecycleStatus;
  paymentStatus: PaymentLifecycleStatus;
  deliveryStatus: DeliveryLifecycleStatus;
  subscriptionStatus: SubscriptionLifecycleStatus;
  items: ReadonlyArray<SaleItemLike>;
  isRenewal?: boolean;
}

export interface CommercialEvaluation {
  stage: CommercialStage;
  stageLabel: string;
  countsAsSale: boolean;
  countsAsVerifiedRevenue: boolean;
  countsAsActiveSubscription: boolean;
  canCancel: boolean;
  requiresHumanVerification: boolean;
}

/**
 * Classifies a product formula strictly by its commercial structure — never
 * assuming an AI category item is automatically a subscription.
 */
export function classifyProductFormula(item: SaleItemLike): ProductNature {
  if (item.nature) return item.nature;
  const duration = (item.duration ?? '').toLowerCase();
  const category = (item.category ?? '').toLowerCase();

  if (category === 'accessories' || duration.includes('article') || duration.includes('pièce')) {
    return 'physical_accessory';
  }
  if (
    duration.includes('vie') ||
    duration.includes('permanent') ||
    duration.includes('définit') ||
    duration.includes('perpétu')
  ) {
    return 'permanent_license';
  }
  if (
    duration.includes('prestation') ||
    duration.includes('installation') ||
    duration.includes('formation') ||
    duration.includes('configuration')
  ) {
    return 'digital_service';
  }
  if (typeof item.months === 'number' && Number.isFinite(item.months) && item.months > 0) {
    return 'subscription';
  }
  return 'one_time';
}

export function productNatureLabel(nature: ProductNature): string {
  switch (nature) {
    case 'subscription':
      return 'Abonnement à durée déterminée';
    case 'permanent_license':
      return 'Licence permanente';
    case 'digital_service':
      return 'Prestation numérique';
    case 'physical_accessory':
      return 'Accessoire physique';
    case 'one_time':
    default:
      return 'Achat ponctuel';
  }
}

/**
 * Distinguishes recurring subscription items (positive duration in months)
 * from one-off purchases (accessories, single goods, permanent licenses, digital services).
 */
export function classifySaleItem(item: SaleItemLike): SaleKind {
  return classifyProductFormula(item) === 'subscription' ? 'subscription' : 'one_time';
}

export function saleKindLabel(kind: SaleKind): string {
  return kind === 'subscription' ? 'Abonnement' : 'Achat ponctuel';
}

/**
 * Determines whether an order can ever count as an active subscription.
 * Pending, confirmed, or cancelled inquiries (e.g. a WhatsApp prospect who changes their mind)
 * NEVER count as a subscription, and fulfilled one-off purchases never count either.
 */
export function countsAsActiveSubscription(
  orderStatus: string,
  items: ReadonlyArray<SaleItemLike>,
  activationConfirmed = false
): boolean {
  if (orderStatus !== 'fulfilled' || !activationConfirmed) {
    return false;
  }
  return items.some((item) => classifySaleItem(item) === 'subscription');
}

export function orderStatusExplain(status: string): string {
  switch (status) {
    case 'inquiry':
      return 'Demande d’information — aucune vente ni abonnement créé';
    case 'pending':
      return 'Demande en attente — non payée, ne compte pas comme abonnement';
    case 'confirmed':
      return 'Confirmée — en attente de règlement vérifié et de livraison';
    case 'fulfilled':
      return 'Payée et livrée';
    case 'abandoned':
      return 'Demande abandonnée — aucune vente ni abonnement créé';
    case 'cancelled':
      return 'Annulée — demande abandonnée, aucun abonnement créé';
    default:
      return 'Statut inconnu';
  }
}

export function commercialStageLabel(stage: CommercialStage): string {
  switch (stage) {
    case 'prospect':
      return 'Prospect';
    case 'info_request':
      return 'Demande d’information';
    case 'purchase_request':
      return 'Demande d’achat';
    case 'confirmed_order':
      return 'Commande confirmée';
    case 'awaiting_payment':
      return 'Commande en attente de paiement';
    case 'verified_payment':
      return 'Paiement vérifié';
    case 'one_time_purchase':
      return 'Achat ponctuel livré';
    case 'subscription_pending_activation':
      return 'Abonnement en attente d’activation';
    case 'subscription_active':
      return 'Abonnement actif';
    case 'subscription_expired':
      return 'Abonnement expiré';
    case 'renewal':
      return 'Renouvellement';
    case 'abandoned_request':
      return 'Demande abandonnée';
    case 'cancelled_order':
      return 'Commande annulée';
    case 'refunded':
      return 'Remboursement effectué';
  }
}

/**
 * Strictly separates order, payment, delivery, and subscription states.
 * Guarantees:
 * - Inquiries / abandoned / cancelled orders NEVER count as revenue, sales, or subscriptions.
 * - A submitted screenshot/reference alone is NEVER treated as verified payment.
 * - A paid subscription that is not yet activated NEVER counts as active.
 */
export function evaluateCommercialCycle(input: CommercialRecordInput): CommercialEvaluation {
  const hasSubscription = input.items.some((i) => classifySaleItem(i) === 'subscription');
  const paid = input.paymentStatus === 'verified' && input.items.length > 0;
  const proofWaiting = input.paymentStatus === 'proof_submitted';

  if (input.paymentStatus === 'refunded') {
    return {
      stage: 'refunded',
      stageLabel: commercialStageLabel('refunded'),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: false,
      requiresHumanVerification: false,
    };
  }

  if (input.orderStatus === 'abandoned') {
    return {
      stage: 'abandoned_request',
      stageLabel: commercialStageLabel('abandoned_request'),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: false,
      requiresHumanVerification: false,
    };
  }

  if (input.orderStatus === 'cancelled') {
    return {
      stage: 'cancelled_order',
      stageLabel: commercialStageLabel('cancelled_order'),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: false,
      requiresHumanVerification: false,
    };
  }

  if (input.orderStatus === 'inquiry') {
    const stage: CommercialStage = input.items.length > 0 ? 'info_request' : 'prospect';
    return {
      stage,
      stageLabel: commercialStageLabel(stage),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: true,
      requiresHumanVerification: false,
    };
  }

  if (input.orderStatus === 'pending') {
    return {
      stage: 'purchase_request',
      stageLabel: commercialStageLabel('purchase_request'),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: true,
      requiresHumanVerification: proofWaiting,
    };
  }

  if (input.orderStatus === 'confirmed' && !paid) {
    const stage: CommercialStage =
      input.paymentStatus === 'unpaid' && !proofWaiting ? 'confirmed_order' : 'awaiting_payment';
    return {
      stage,
      stageLabel: commercialStageLabel(stage),
      countsAsSale: false,
      countsAsVerifiedRevenue: false,
      countsAsActiveSubscription: false,
      canCancel: input.paymentStatus === 'unpaid' || proofWaiting,
      requiresHumanVerification: proofWaiting,
    };
  }

  if (paid && !hasSubscription) {
    const delivered = input.deliveryStatus === 'delivered' && input.orderStatus === 'fulfilled';
    const stage: CommercialStage = delivered ? 'one_time_purchase' : 'verified_payment';
    return {
      stage,
      stageLabel: commercialStageLabel(stage),
      countsAsSale: true,
      countsAsVerifiedRevenue: true,
      countsAsActiveSubscription: false,
      canCancel: false,
      requiresHumanVerification: false,
    };
  }

  if (paid && hasSubscription) {
    if (input.subscriptionStatus === 'expired') {
      return {
        stage: 'subscription_expired',
        stageLabel: commercialStageLabel('subscription_expired'),
        countsAsSale: true,
        countsAsVerifiedRevenue: true,
        countsAsActiveSubscription: false,
        canCancel: false,
        requiresHumanVerification: false,
      };
    }

    if (
      input.orderStatus === 'fulfilled' && input.deliveryStatus === 'delivered' &&
      (input.subscriptionStatus === 'active' || input.subscriptionStatus === 'due_soon')
    ) {
      const stage: CommercialStage = input.isRenewal ? 'renewal' : 'subscription_active';
      return {
        stage,
        stageLabel: commercialStageLabel(stage),
        countsAsSale: true,
        countsAsVerifiedRevenue: true,
        countsAsActiveSubscription: true,
        canCancel: false,
        requiresHumanVerification: false,
      };
    }

    // Paid but NOT activated yet — must NEVER count as active subscription.
    return {
      stage: 'subscription_pending_activation',
      stageLabel: commercialStageLabel('subscription_pending_activation'),
      countsAsSale: true,
      countsAsVerifiedRevenue: true,
      countsAsActiveSubscription: false,
      canCancel: false,
      requiresHumanVerification: false,
    };
  }

  return {
    stage: 'awaiting_payment',
    stageLabel: commercialStageLabel('awaiting_payment'),
    countsAsSale: false,
    countsAsVerifiedRevenue: false,
    countsAsActiveSubscription: false,
    canCancel: true,
    requiresHumanVerification: proofWaiting,
  };
}

/**
 * Computes the next renewal period while strictly preserving any remaining
 * days already paid for (no overlapping periods, no lost days on early renewal).
 */
export function computeRenewalPeriod(
  currentEndsOn: string | null,
  today: string,
  durationMonths: number
): { startsOn: string; endsOn: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw Error('Date du jour invalide');
  if (!Number.isSafeInteger(durationMonths) || durationMonths < 1 || durationMonths > 36) {
    throw Error('Durée de renouvellement invalide');
  }
  const startsOn =
    currentEndsOn && /^\d{4}-\d{2}-\d{2}$/.test(currentEndsOn) && currentEndsOn > today
      ? currentEndsOn
      : today;

  const startDate = new Date(startsOn + 'T00:00:00Z');
  const endDate = new Date(startDate);
  const originalDay = startDate.getUTCDate();
  endDate.setUTCMonth(endDate.getUTCMonth() + durationMonths);
  if (endDate.getUTCDate() !== originalDay) {
    // Clamp month-end overflow (e.g. Jan 31 + 1 month -> Feb 28/29)
    endDate.setUTCDate(0);
  }
  return {
    startsOn,
    endsOn: endDate.toISOString().slice(0, 10),
  };
}

/**
 * Converts internal technical audit keys into clear, plain-French operational sentences.
 */
export function humanizeAuditEntry(action: string, detail?: string): string {
  const base: Record<string, string> = {
    'customer.created': 'Nouveau client enregistré',
    'customer.archived': 'Fiche client archivée',
    'customer.restored': 'Fiche client restaurée',
    'order.created': 'Nouvelle demande ou commande enregistrée',
    'order.confirmed': 'Commande confirmée',
    'order.fulfilled': 'Commande livrée et clôturée',
    'order.cancelled': 'Commande annulée (aucun abonnement créé)',
    'payment.manually_verified': 'Paiement vérifié manuellement',
    'payment.refunded': 'Remboursement constaté',
    'subscription.activated': 'Abonnement activé',
    'subscription.renewed': 'Abonnement renouvelé',
    'subscription.renewal_order_created': 'Renouvellement préparé',
    'promotion.activated': 'Promotion activée',
    'promotion.updated': 'Promotion mise à jour',
    'catalogue.candidate_created': 'Mise à jour du catalogue préparée',
    'price_draft.proposed': 'Nouveau tarif proposé',
    'price_draft.group_prepared': 'Révision tarifaire préparée',
    'price_draft.discarded': 'Brouillon tarifaire abandonné',
    'expense.recorded': 'Dépense enregistrée',
    'expense.voided': 'Écriture de dépense annulée',
  };
  const label = base[action] ?? 'Action administrative enregistrée';
  return detail && detail.trim() ? `${label} — ${detail.trim()}` : label;
}
