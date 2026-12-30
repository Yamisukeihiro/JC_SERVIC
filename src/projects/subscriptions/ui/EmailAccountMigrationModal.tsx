import React, { useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Copy,
  MessageCircle,
} from 'lucide-react';
import {
  FeedbackBanner,
  ManagerDrawer,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';
import {
  buildAccountMigrationPlan,
  buildMigrationBulkDigest,
  buildMigrationClientMessage,
  buildMigrationWhatsAppLink,
  emailRegistryError,
  findMigrationTargets,
  MAIL_STATUS_LABELS,
  type UnifiedEmailAccount,
} from '../domain/emailRegistry';

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Non renseignée';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
}

export function EmailAccountMigrationModal({
  client,
  source,
  allAccounts,
  onClose,
  onMigrated,
}: {
  client: SupabaseClient;
  source: UnifiedEmailAccount;
  allAccounts: readonly UnifiedEmailAccount[];
  onClose: () => void;
  onMigrated: (targetEmail: string, count: number) => void;
}) {
  const targets = useMemo(
    () => findMigrationTargets(source, allAccounts),
    [source, allAccounts]
  );

  const [targetEmail, setTargetEmail] = useState(targets[0]?.email ?? '');
  const [markOldStatus, setMarkOldStatus] = useState<'retired' | 'replace'>('retired');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState<{
    targetEmail: string;
    count: number;
    members: UnifiedEmailAccount['members'];
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedTargetAccount = useMemo(
    () =>
      allAccounts.find(
        (a) => a.email.trim().toLowerCase() === targetEmail.trim().toLowerCase()
          && a.serviceFamily.trim().toLowerCase() === source.serviceFamily.trim().toLowerCase()
      ) ?? null,
    [allAccounts, targetEmail, source.serviceFamily]
  );
  const unavailable = selectedTargetAccount && !targets.includes(selectedTargetAccount);

  const plan = useMemo(
    () =>
      buildAccountMigrationPlan(source, targetEmail, {
        markOldStatus,
        targetAccount: selectedTargetAccount,
      }),
    [source, targetEmail, markOldStatus, selectedTargetAccount]
  );

  const copyText = (key: string, text: string) => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 1800);
    });
  };

  const executeMigration = (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || busy || unavailable || plan.willExceedCapacity) return;
    setBusy(true);
    setError('');
    void (async () => {
      try {
        const access = await client.rpc('jc_my_role');
        if (access.error || access.data !== 'owner') {
          throw { code: '42501', message: 'Owner role required' };
        }
        const res = await client.rpc('jc_migrate_email_account_v2', {
          p_source_email: plan.sourceEmail,
          p_target_email: plan.targetEmail,
          p_service_family: plan.serviceFamily,
          p_subscription_ids: plan.subscriptionIds,
          p_old_status: plan.markOldStatus ?? 'retired',
        });
        if (res.error) throw res.error;
        const payload = res.data as { migrated_count?: number } | null;
        if (payload?.migrated_count !== plan.affectedCount) throw { code: '40001' };
        const count = payload.migrated_count;
        setCompleted({
          targetEmail: plan.targetEmail,
          count,
          members: plan.affectedSubscriptions,
        });
        onMigrated(plan.targetEmail, count);
      } catch (err) {
        const errObj = err as { code?: string; message?: string };
        setError(emailRegistryError(errObj?.code, errObj?.message));
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <ManagerDrawer
      ariaLabel="Migrer les abonnements vers une autre adresse e-mail"
      title={completed ? 'Migration effectuée' : 'Remplacer et migrer le compte'}
      subtitle={`${source.email} · ${source.serviceFamily}`}
      closeLabel="Fermer la migration"
      canCloseOnEscape={!busy}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="jc-drawer-stack jc-migration-drawer">
        {error && (
          <FeedbackBanner
            tone="error"
            message={error}
            onDismiss={() => setError('')}
          />
        )}

        {completed ? (
          <>
            <FeedbackBanner
              tone="success"
              message={`${completed.count} abonnement${completed.count > 1 ? 's' : ''} transféré${completed.count > 1 ? 's' : ''} vers ${completed.targetEmail}. Envoyez maintenant les messages de mise à jour aux clients concernés.`}
            />

            <div className="jc-migration-messages-head">
              <div>
                <h4>Messages clients prêts à envoyer ({completed.members.length})</h4>
                <small>
                  Chaque message mentionne le nouveau compte <strong>{completed.targetEmail}</strong>.
                </small>
              </div>
              <button
                type="button"
                className="jc-v2-primary"
                onClick={() =>
                  copyText(
                    'bulk',
                    buildMigrationBulkDigest(completed.members, completed.targetEmail)
                  )
                }
              >
                {copiedId === 'bulk' ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                <span>
                  {copiedId === 'bulk' ? 'Tous les messages copiés' : 'Copier tous les messages'}
                </span>
              </button>
            </div>

            <div className="jc-migration-client-list">
              {completed.members.map((member) => {
                const msg = buildMigrationClientMessage(member, completed.targetEmail);
                const wa = buildMigrationWhatsAppLink(
                  member.phone,
                  member.customer_name,
                  member.historical_label,
                  completed.targetEmail
                );
                return (
                  <article key={member.id} className="jc-migration-client-row">
                    <div className="jc-migration-client-info">
                      <strong>{member.customer_name}</strong>
                      <span className="jc-cell-sub jc-mono-num">
                        {member.phone || 'Sans téléphone'} · {member.historical_label}
                      </span>
                    </div>
                    <div className="manager-line">
                      {wa && (
                        <a
                          className="jc-row-link-btn"
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Envoyer le nouveau compte à ${member.customer_name} sur WhatsApp`}
                        >
                          <MessageCircle size={14} aria-hidden="true" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        aria-label={`Copier le message pour ${member.customer_name}`}
                        onClick={() => copyText(member.id, msg)}
                      >
                        {copiedId === member.id ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        <span>{copiedId === member.id ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="manager-line">
              <button type="button" className="jc-v2-primary" onClick={onClose}>
                Terminer
              </button>
            </div>
          </>
        ) : (
          <form className="manager-form" onSubmit={executeMigration}>
            <div className="jc-drawer-summary-card">
              <h4>Compte source</h4>
              <p className="jc-migration-summary-line">
                <strong>{source.email}</strong> · {source.members.length} abonnement{source.members.length > 1 ? 's' : ''} à transférer, réservations comprises
              </p>
            </div>

            {targets.length > 0 && (
              <div className="jc-account-picker" role="region" aria-label="Comptes compatibles disponibles">
                <div className="jc-account-picker-head">
                  <span>Adresses compatibles ({source.serviceFamily})</span>
                  <small>Cliquez pour sélectionner la destination</small>
                </div>
                <div className="jc-account-picker-list">
                  {targets.map((candidate) => {
                    const selected =
                      targetEmail.trim().toLowerCase() === candidate.email.trim().toLowerCase();
                    const fits = candidate.availableSeats >= source.members.length;
                    return (
                      <button
                        key={candidate.key}
                        type="button"
                        disabled={busy}
                        className={`jc-account-option is-${fits ? 'ok' : 'warn'}${selected ? ' is-selected' : ''}`}
                        aria-pressed={selected}
                        aria-label={`Migrer vers ${candidate.email}`}
                        onClick={() => setTargetEmail(candidate.email)}
                      >
                        <span className="jc-account-option-main">
                          <strong>{candidate.email}</strong>
                          <small>
                            {MAIL_STATUS_LABELS[candidate.status]} · Validité :{' '}
                            {formatDateShort(candidate.supplierEnd)}
                          </small>
                        </span>
                        <span className="jc-account-option-meta">
                          <span className={`jc-account-option-seats is-${fits ? 'ok' : 'warn'}`}>
                            {candidate.availableSeats} libre{candidate.availableSeats > 1 ? 's' : ''} /{' '}
                            {candidate.capacity}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label>
              Adresse e-mail de destination
              <input
                type="email"
                required
                disabled={busy}
                value={targetEmail}
                placeholder="Ex. chatgpt.pro3@jcservices.bf"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                onChange={(e) => setTargetEmail(e.target.value)}
              />
            </label>

            <label>
              Statut de l’ancien compte après migration
              <select
                aria-label="Statut de l’ancien compte après migration"
                disabled={busy}
                value={markOldStatus}
                onChange={(e) =>
                  setMarkOldStatus(e.target.value === 'replace' ? 'replace' : 'retired')
                }
              >
                <option value="retired">Marquer comme Retiré (clôturé)</option>
                <option value="replace">Garder marqué À remplacer</option>
              </select>
            </label>

            {plan && unavailable && (
              <FeedbackBanner tone="error" message={emailRegistryError('JC004')} />
            )}
            {plan?.willExceedCapacity && !unavailable && (
              <div className="jc-provider-warning" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  Attention : le compte cible dispose de {plan.targetAvailableSeats} place
                  {plan.targetAvailableSeats === 1 ? '' : 's'} libre
                  {plan.targetAvailableSeats === 1 ? '' : 's'} pour {plan.affectedCount}{' '}
                  abonnement{plan.affectedCount > 1 ? 's' : ''} à transférer.
                </span>
              </div>
            )}

            <div className="jc-migration-preview">
              <div className="jc-migration-preview-head">
                <strong>Abonnements concernés ({source.members.length})</strong>
                <StatusBadge tone="info">Dates et tarifs conservés</StatusBadge>
              </div>
              <ul>
                {source.members.map((m) => (
                  <li key={m.id}>
                    <span>{m.customer_name}</span>
                    <small className="jc-mono-num">
                      {m.displayed_formula_label || m.formula_label || m.historical_label}
                    </small>
                  </li>
                ))}
              </ul>
            </div>

            <div className="manager-line">
              <button
                type="submit"
                className="jc-v2-primary"
                disabled={busy || !plan || plan.willExceedCapacity || Boolean(unavailable)}
              >
                <ArrowLeftRight size={15} aria-hidden="true" />
                <span>{plan ? plan.confirmLabel : 'Confirmer la migration'}</span>
              </button>
              <button type="button" disabled={busy} onClick={onClose}>
                Annuler
              </button>
            </div>
          </form>
        )}
      </div>
    </ManagerDrawer>
  );
}
