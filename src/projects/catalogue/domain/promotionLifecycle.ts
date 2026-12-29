import { promotionStatus } from './promotions.ts';
import type { SavedPromotion } from './promotionManager.ts';

export const PROMOTION_PURGE_CONFIRMATION = 'SUPPRIMER';

export const RELAUNCH_DURATION_PRESETS = [
  { label: '24 h', days: 1 },
  { label: '3 jours', days: 3 },
  { label: '7 jours', days: 7 },
  { label: '14 jours', days: 14 },
  { label: '30 jours', days: 30 },
] as const;

const DAY_MS = 86_400_000;

export function inferPromotionDurationDays(startsAt: string, endsAt: string): number {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 7;
  }
  const rawDays = Math.round((endMs - startMs) / DAY_MS);
  if (!Number.isFinite(rawDays) || rawDays < 1) return 1;
  return Math.min(30, rawDays);
}

export function buildPromotionRelaunchDraft(
  promotion: SavedPromotion,
  nowMs: number = Date.now(),
  durationDays?: number
): SavedPromotion {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const roundedStartMs = Math.floor(safeNow / 60_000) * 60_000;
  const days =
    durationDays !== undefined && Number.isFinite(durationDays) && durationDays >= 1
      ? Math.min(365, Math.round(durationDays))
      : inferPromotionDurationDays(promotion.startsAt, promotion.endsAt);

  return {
    ...promotion,
    enabled: true,
    startsAt: new Date(roundedStartMs).toISOString(),
    endsAt: new Date(roundedStartMs + days * DAY_MS).toISOString(),
    discount: { ...promotion.discount },
    targets: promotion.targets.map((target) => ({ ...target })),
  };
}

export function canRelaunchPromotion(
  promotion: SavedPromotion,
  nowMs: number = Date.now()
): boolean {
  return promotionStatus(promotion, nowMs) === 'expired';
}

export function canDeletePromotionPermanently(
  promotion: SavedPromotion,
  nowMs: number = Date.now()
): { allowed: boolean; reason?: string } {
  const status = promotionStatus(promotion, nowMs);
  if (status === 'active' || status === 'scheduled') {
    return {
      allowed: false,
      reason:
        'Désactivez d’abord cette campagne active ou programmée avant de la supprimer définitivement.',
    };
  }
  return { allowed: true };
}

export type PromotionDeletePrompt = {
  title: string;
  message: string;
  confirmLabel: string;
  confirmationWord: string;
  tone: 'danger';
  success: string;
};

export function promotionDeletePrompt(promotionName: string): PromotionDeletePrompt {
  const label = promotionName.trim() || 'cette promotion';
  return {
    title: 'Supprimer définitivement cette promotion',
    message: `Supprimer définitivement « ${label} » et son historique de révisions ? Cette action est irréversible et ne pourra pas être annulée.`,
    confirmLabel: 'Supprimer définitivement',
    confirmationWord: PROMOTION_PURGE_CONFIRMATION,
    tone: 'danger',
    success: `Campagne « ${label} » supprimée définitivement.`,
  };
}

export function promotionDeleteError(code?: string, message?: string): string {
  const msg = (message ?? '').toLowerCase();
  if (msg.includes('promotion active') || msg.includes('disable promotion first')) {
    return 'Désactivez d’abord cette campagne avant de la supprimer définitivement.';
  }
  if (msg.includes('promotion changed') || code === '40001') {
    return 'Cette campagne a été modifiée ailleurs. Rechargez la liste avant de réessayer.';
  }
  if (msg.includes('invalid confirmation')) {
    return 'Saisissez exactement SUPPRIMER pour confirmer la suppression définitive.';
  }
  if (msg.includes('not found') || code === 'P0002') {
    return 'Cette campagne est déjà supprimée ou introuvable. Actualisez la liste.';
  }
  return 'Suppression définitive non confirmée. Rechargez la liste avant de réessayer.';
}
