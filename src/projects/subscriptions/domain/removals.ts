export type RemovalAction = 'trash' | 'restore' | 'purge' | 'cancel' | 'reinstate' | 'unarchive';

export type RemovalPeriod = {
  id: string;
  starts_on: string;
  ends_on: string;
  activation_state?: string;
  trash_from?: string | null;
};

export type RemovalSubject = {
  id: string;
  state: string;
  period_revision: number;
  trash_from?: string | null;
  live_count?: number;
};

export function removalPrompt(action: RemovalAction, record: RemovalSubject, name: string, period?: RemovalPeriod) {
  const subject = period
    ? 'la période du ' + period.starts_on + ' au ' + period.ends_on + ' de « ' + name + ' »'
    : 'l’abonnement « ' + name + ' »';
  const last = period && period.activation_state !== 'cancelled' && record.live_count === 1;
  const result = period
    ? last ? 'Sans autre période, l’abonnement passera à l’état Annulé.' : 'Les autres périodes restent inchangées.'
    : 'Ses périodes et ses rappels seront retirés du suivi.';
  const reminder = ' Les événements déjà copiés dans un agenda restent à retirer manuellement.';
  if (action === 'cancel') return {
    title: 'Annuler cette période ?',
    confirmLabel: 'Confirmer l’annulation',
    message: 'Annuler ' + subject + ' dans JC Manager ? Elle restera dans l’historique. ' + result + reminder,
    success: 'Période annulée et conservée dans l’historique.',
  };
  if (action === 'trash') return {
    title: 'Déplacer dans la corbeille ?',
    confirmLabel: 'Mettre à la corbeille',
    message: 'Retirer ' + subject + ' du registre ? ' + result + ' Restauration possible dans la corbeille. Aucun accès fournisseur ne sera résilié.' + reminder,
    success: period ? 'Période déplacée dans la corbeille.' : 'Abonnement déplacé dans la corbeille.',
  };
  if (action === 'purge') return {
    title: 'Suppression définitive',
    confirmLabel: 'Supprimer définitivement',
    confirmationWord: 'SUPPRIMER',
    message: 'Effacer définitivement ' + subject + (period ? ' et son historique ? ' : ', toutes ses périodes et leur historique ? ') +
      'Cette action est irréversible. Le client et le compte fournisseur sont conservés.',
    success: period ? 'Période supprimée définitivement.' : 'Abonnement supprimé définitivement.',
  };
  const archived = !period && action === 'restore' && record.trash_from === 'archived';
  const wasCancelled = period && period.trash_from === 'cancelled';
  return {
    title: action === 'unarchive' ? 'Désarchiver l’abonnement ?' : 'Confirmer la restauration',
    confirmLabel: 'Confirmer la restauration',
    message: 'Rétablir ' + subject + ' ? ' + (archived ? 'La fiche reviendra dans les archives.'
      : wasCancelled ? 'Elle restera annulée dans l’historique.'
      : 'Le suivi et les rappels seront recalculés selon les dates enregistrées.'),
    success: archived ? 'Abonnement restauré dans les archives.' : period ? 'Période rétablie.' : 'Abonnement restauré.',
  };
}

export function removalError(code?: string) {
  switch (code) {
    case 'JC001':
    case '23503': return 'Suppression définitive bloquée. Cette fiche est liée à un paiement, une commande, un import ou un changement d’offre. Elle reste dans la corbeille.';
    case 'JC002': return 'Restaurez d’abord la fiche du client depuis Clients archivés.';
    case 'JC003': return 'Un renouvellement dépend de cette période. Conservez-la dans la corbeille ou traitez d’abord ce renouvellement.';
    case 'JC004': return 'Restaurez ou désarchivez d’abord cet abonnement.';
    case 'JC005': return 'Une nouvelle offre a remplacé cet abonnement. Il reste archivé.';
    case '23P01':
    case '23505': return 'Restauration impossible. Une autre période occupe déjà ces dates ou remplace ce renouvellement.';
    case '40001': return 'Cette fiche a changé. Actualisez le registre avant de réessayer.';
    default: return 'Opération non confirmée. Actualisez le registre pour vérifier le résultat.';
  }
}
