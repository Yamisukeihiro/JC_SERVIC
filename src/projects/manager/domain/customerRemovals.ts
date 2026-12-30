export type CustomerLifecycleView = 'active' | 'archived' | 'trash';

export type CustomerRemovalAction = 'archive' | 'unarchive' | 'trash' | 'restore' | 'purge';

export type CustomerRemovalPrompt = {
  title: string;
  message: string;
  confirmLabel: string;
  confirmationWord?: string;
  tone: 'primary' | 'danger';
  success: string;
};

export const CUSTOMER_PURGE_CONFIRMATION = 'SUPPRIMER';

export function customerRemovalPrompt(
  action: CustomerRemovalAction,
  customerName: string,
  trashFrom?: string | null
): CustomerRemovalPrompt {
  const label = customerName.trim() || 'ce client';

  switch (action) {
    case 'archive':
      return {
        title: 'Archiver ce client',
        message: `Archiver « ${label} » ? La fiche quitte les clients courants mais reste conservée dans les archives et peut être désarchivée à tout moment. Archivez d’abord ses abonnements ouverts.`,
        confirmLabel: 'Archiver le client',
        tone: 'primary',
        success: 'Client archivé.',
      };
    case 'unarchive':
      return {
        title: 'Désarchiver ce client',
        message: `Réintégrer « ${label} » dans la liste des clients courants ?`,
        confirmLabel: 'Désarchiver le client',
        tone: 'primary',
        success: 'Client désarchivé.',
      };
    case 'trash':
      return {
        title: 'Mettre ce client à la corbeille',
        message: `Déplacer « ${label} » dans la corbeille ? Vous pourrez la restaurer dans sa liste d’origine. Un historique lié peut empêcher la suppression définitive.`,
        confirmLabel: 'Mettre à la corbeille',
        tone: 'danger',
        success: 'Client déplacé dans la corbeille.',
      };
    case 'restore':
      return {
        title: 'Restaurer ce client',
        message:
          trashFrom === 'archived'
            ? `Restaurer « ${label} » dans les clients archivés ?`
            : `Restaurer « ${label} » dans les clients courants ?`,
        confirmLabel: 'Confirmer la restauration',
        tone: 'primary',
        success: 'Client restauré.',
      };
    case 'purge':
      return {
        title: 'Supprimer définitivement ce client',
        message: `Supprimer définitivement « ${label} » ? Cette action efface la fiche client de façon irréversible. Les clients liés à des abonnements ou des commandes Store ne peuvent pas être purgés.`,
        confirmLabel: 'Supprimer définitivement',
        confirmationWord: CUSTOMER_PURGE_CONFIRMATION,
        tone: 'danger',
        success: 'Client supprimé définitivement.',
      };
  }
}

export function customerRemovalError(code?: string, message?: string): string {
  const msg = (message ?? '').toLowerCase();
  if (msg.includes('protected customer history')) return 'Un historique protégé empêche la suppression de cette fiche.';
  if (msg.includes('archive subscriptions first')) return 'Archivez d’abord les abonnements ouverts de ce client.';
  if (
    msg.includes('subscriptions prevent customer') ||
    msg.includes('customer has subscriptions')
  ) {
    return 'Les abonnements liés, même archivés, protègent cette fiche contre la suppression définitive.';
  }
  if (msg.includes('store history prevents')) {
    return 'Ce client possède un historique de commandes Store : cette opération est bloquée.';
  }
  if (msg.includes('must be in trash')) {
    return 'Placez d’abord ce client dans la corbeille avant une suppression définitive.';
  }
  if (msg.includes('invalid confirmation')) {
    return 'Saisissez exactement SUPPRIMER pour confirmer la suppression définitive.';
  }
  if (msg.includes('not found') || code === 'P0002') {
    return 'Fiche client introuvable ou déjà supprimée. Actualisez la liste.';
  }
  if (code === '23503' || code === 'JC001') {
    return 'Impossible de supprimer définitivement ce client : des abonnements ou commandes lui sont encore rattachés.';
  }
  if (code === '40001') {
    return 'Cette fiche a changé ailleurs. Actualisez avant de réessayer.';
  }
  return 'Opération non confirmée. Actualisez la liste et vérifiez avant de réessayer.';
}
