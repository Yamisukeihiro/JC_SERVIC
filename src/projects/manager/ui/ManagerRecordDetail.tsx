import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MessageCircle,
  CalendarClock,
  ExternalLink,
  Archive,
  RotateCcw,
  Pencil,
  Check,
  X,
  Plus,
  Copy,
  ArrowUpRight,
  Trash2,
} from 'lucide-react';
import type { CustomerRemovalAction } from '../domain/customerRemovals';
import { subscriptionStatus } from '../domain/operationHelpers';
import type { StaffRole } from '../domain/dashboard';
import {
  DangerZone,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  ManagerDrawer,
  StatusBadge,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import { clientWhatsAppLink, subscriptionWhatsAppLink } from '../domain/phase4Helpers';
import { validateCustomerEdit } from '../domain/customerEdit';
import { computePeriodProgress } from '../../subscriptions/domain/clientSubscriptionInsights';

type CustomerSub = {
  id: string;
  v2Id?: string;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
  rawStatus: string;
  statusLabel: string;
  tone: StatusTone;
  source: string;
};

const v2StatusMap: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: 'Actif', tone: 'ok' },
  due_soon: { label: 'À renouveler', tone: 'warn' },
  expired: { label: 'Expiré', tone: 'danger' },
  pending_activation: { label: 'Activation en attente', tone: 'warn' },
  planned: { label: 'Planifié', tone: 'info' },
  suspended: { label: 'Suspendu', tone: 'neutral' },
  cancelled: { label: 'Annulé', tone: 'danger' },
  archived: { label: 'Archivé', tone: 'neutral' },
};

export function ManagerRecordDetail({
  client,
  role,
  id,
  v2Enabled,
  onClose,
  onArchiveClient,
  onCustomerAction,
  onCustomerUpdated,
  onNewSubscription,
  onOpenSubscription,
}: {
  client: SupabaseClient;
  role: StaffRole;
  id: string;
  v2Enabled?: boolean;
  onClose: () => void;
  onArchiveClient?: (c: {
    id: string;
    name: string;
    phone: string;
    archived_at?: string | null;
    trashed_at?: string | null;
    trash_from?: string | null;
  }) => void;
  onCustomerAction?: (
    c: {
      id: string;
      name: string;
      phone: string;
      archived_at?: string | null;
      trashed_at?: string | null;
      trash_from?: string | null;
    },
    action: CustomerRemovalAction
  ) => void;
  onCustomerUpdated?: () => void;
  onNewSubscription?: (customer: { id: string; name: string; phone: string }) => void;
  onOpenSubscription?: (subscriptionId: string, customerName?: string) => void;
}) {
  const [state, setState] = useState<{
    today: string;
    customer?: {
      id: string;
      name: string;
      phone: string;
      archived_at?: string | null;
      trashed_at?: string | null;
      trash_from?: string | null;
    };
    clientSubscriptions?: CustomerSub[];
  } | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [editNotice, setEditNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null
  );

  const v2Owner = role === 'owner' && (v2Enabled ?? import.meta.env.VITE_MANAGER_V2 === 'true');

  useEffect(() => {
    let active = true;
    setState(null);
    setError(false);

    void (async () => {
      try {
        const a = await client.rpc('jc_my_role');
        if (a.error || a.data !== role) throw Error();

        const loadCustomer = async () => {
          const primary = await client
            .from('jc_customers')
            .select(v2Owner ? 'id,name,phone,archived_at,trashed_at,trash_from' : 'id,name,phone')
            .eq('id', id)
            .single();
          if (
            primary.error &&
            v2Owner &&
            (String(primary.error.code ?? '') === '42703' ||
              String(primary.error.message ?? '').toLowerCase().includes('trashed_at'))
          ) {
            return client
              .from('jc_customers')
              .select('id,name,phone,archived_at')
              .eq('id', id)
              .single();
          }
          return primary;
        };

        const [c, storeSubRes, v2SubRes] = await Promise.all([
          loadCustomer(),
          client
            .from('jc_subscriptions')
            .select(
              'id,starts_on,expires_on,jc_order_items!inner(product_name,duration,jc_orders!inner(customer_id))'
            )
            .eq('jc_order_items.jc_orders.customer_id', id)
            .order('expires_on', { ascending: false })
            .limit(50),
          v2Owner
            ? client.rpc('jc_list_subscriptions_v2', {
                p_query: '',
                p_status: 'all',
                p_offset: 0,
                p_customer: id,
              })
            : Promise.resolve({ data: null, error: null }),
        ]);

        const check = await client.rpc('jc_my_role');
        if (check.error || check.data !== role) throw Error();

        if (c.error || !c.data || storeSubRes.error || v2SubRes.error) throw Error();
        const todayIso =
          (v2SubRes.data && typeof v2SubRes.data.today === 'string' && v2SubRes.data.today) ||
          new Date().toISOString().slice(0, 10);
        const subs: CustomerSub[] = [];

        if (!v2SubRes.error && v2SubRes.data && Array.isArray(v2SubRes.data.rows)) {
          for (const row of v2SubRes.data.rows as Array<{
            id: string;
            historical_label: string;
            starts_on: string | null;
            ends_on: string | null;
            status: string;
            source: string;
          }>) {
            const mapped = v2StatusMap[row.status] ?? {
              label: row.status,
              tone: 'neutral' as StatusTone,
            };
            subs.push({
              id: 'v2-' + row.id,
              v2Id: row.id,
              label: row.historical_label,
              starts_on: row.starts_on,
              ends_on: row.ends_on,
              rawStatus: row.status,
              statusLabel: mapped.label,
              tone: mapped.tone,
              source: 'Registre actuel',
            });
          }
        }

        if (!storeSubRes.error && Array.isArray(storeSubRes.data)) {
          for (const row of storeSubRes.data as unknown as Array<{
            id: string;
            starts_on: string;
            expires_on: string;
            jc_order_items?:
              | { product_name: string; duration: string }
              | Array<{ product_name: string; duration: string }>
              | null;
          }>) {
            const joined = Array.isArray(row.jc_order_items)
              ? row.jc_order_items[0]
              : row.jc_order_items;
            const st = subscriptionStatus(row.starts_on, row.expires_on, todayIso);
            const tone: StatusTone =
              st === 'Actif'
                ? 'ok'
                : st === 'À renouveler'
                  ? 'warn'
                  : st === 'Expiré'
                    ? 'danger'
                    : 'info';
            subs.push({
              id: 'store-' + row.id,
              label: `${joined?.product_name ?? 'Abonnement'} · ${joined?.duration ?? ''}`,
              starts_on: row.starts_on,
              ends_on: row.expires_on,
              rawStatus:
                st === 'Actif'
                  ? 'active'
                  : st === 'À renouveler'
                    ? 'due_soon'
                    : st === 'Expiré'
                      ? 'expired'
                      : 'planned',
              statusLabel: st,
              tone,
              source: 'Boutique',
            });
          }
        }

        if (active) {
          setState({
            today: todayIso,
            customer: c.data as unknown as {
              id: string;
              name: string;
              phone: string;
              archived_at?: string | null;
            },
            clientSubscriptions: subs,
          });
        }
      } catch {
        if (active) setError(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [client, role, id, v2Owner]);

  const waClient = state?.customer ? clientWhatsAppLink(state.customer.phone) : null;

  const copyPhone = () => {
    if (!state?.customer?.phone || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(state.customer.phone).then(() => {
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 1800);
    });
  };

  const openEdit = () => {
    if (!state?.customer) return;
    setEditName(state.customer.name);
    setEditPhone(state.customer.phone || '');
    setEditNotice(null);
    setEditing(true);
  };

  const saveCustomerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state?.customer || saving) return;
    const check = validateCustomerEdit(editName, editPhone);
    if (!check.ok) {
      setEditNotice({ tone: 'error', message: check.error });
      return;
    }
    setSaving(true);
    setEditNotice(null);
    try {
      const r = await client.rpc('jc_update_customer_v2', {
        p_id: state.customer.id,
        p_name: check.name,
        p_phone: check.phone,
      });
      if (r.error) {
        const msg = r.error.message || '';
        const missingFn =
          r.error.code === 'PGRST202' ||
          msg.includes('Could not find the function') ||
          msg.includes('jc_update_customer_v2');
        setEditNotice({
          tone: 'error',
          message: missingFn
            ? 'Fonction serveur non encore activée sur Supabase (appliquez la migration jc_update_customer_v2).'
            : msg === 'Invalid contact'
              ? 'Coordonnées invalides. Vérifiez le nom et le format international (+226…).'
              : 'Mise à jour non confirmée. Vérifiez votre connexion et réessayez.',
        });
        return;
      }
      setState((prev) =>
        prev?.customer
          ? {
              ...prev,
              customer: {
                ...prev.customer,
                name: check.name,
                phone: check.phone,
              },
            }
          : prev
      );
      setEditing(false);
      setEditNotice({ tone: 'success', message: 'Coordonnées du client enregistrées.' });
      onCustomerUpdated?.();
    } catch {
      setEditNotice({
        tone: 'error',
        message: 'Mise à jour non confirmée. Vérifiez votre connexion et réessayez.',
      });
    } finally {
      setSaving(false);
    }
  };

  const subs = state?.clientSubscriptions ?? [];
  const activeSubCount = subs.filter(
    (s) => s.rawStatus === 'active' || s.rawStatus === 'due_soon' || s.rawStatus === 'planned'
  ).length;
  const attentionSubCount = subs.filter(
    (s) =>
      s.rawStatus === 'due_soon' ||
      s.rawStatus === 'expired' ||
      s.rawStatus === 'pending_activation'
  ).length;
  const nearestEnd = subs
    .map((s) => s.ends_on)
    .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)))
    .sort()[0] ?? null;

  return (
    <ManagerDrawer
      ariaLabel="Fiche client"
      title="Fiche client"
      subtitle={state?.customer?.name}
      closeLabel="Fermer la fiche"
      canCloseOnEscape={!saving}
      onClose={onClose}
    >
      {error ? (
        <FeedbackBanner
          tone="error"
          message="Fiche indisponible. Vérifiez votre accès et réessayez."
        />
      ) : !state ? (
        <LoadingState label="Chargement de la fiche…" rows={3} />
      ) : state.customer ? (
        <div className="jc-drawer-stack">
          {editNotice && (
            <FeedbackBanner
              tone={editNotice.tone}
              message={editNotice.message}
              onDismiss={() => setEditNotice(null)}
            />
          )}
          <div className="jc-drawer-summary-card">
            <div className="jc-period-head">
              <h4>{state.customer.name}</h4>
              <StatusBadge tone={state.customer.archived_at ? 'neutral' : 'ok'}>
                {state.customer.archived_at ? 'Archivé' : 'Actif'}
              </StatusBadge>
            </div>
            {editing ? (
              <form className="manager-form jc-client-edit-form" onSubmit={saveCustomerEdit}>
                <label>
                  Nom complet
                  <input
                    required
                    maxLength={100}
                    value={editName}
                    disabled={saving}
                    placeholder="Ex. Ouédraogo Aminata"
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </label>
                <label>
                  Téléphone international
                  <input
                    type="tel"
                    maxLength={20}
                    value={editPhone}
                    disabled={saving}
                    placeholder="+22670123456"
                    onChange={(e) => setEditPhone(e.target.value)}
                  />
                </label>
                <div className="manager-line">
                  <button type="submit" className="jc-v2-primary" disabled={saving}>
                    <Check size={14} aria-hidden="true" />
                    <span>{saving ? 'Enregistrement…' : 'Enregistrer'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setEditing(false);
                      setEditNotice(null);
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    <span>Annuler</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="jc-drawer-phone">
                  <span className="jc-mono-num">
                    {state.customer.phone || 'Téléphone non renseigné'}
                  </span>
                  {state.customer.phone && (
                    <button
                      type="button"
                      className="jc-inline-copy-btn"
                      onClick={copyPhone}
                      aria-label={`Copier le numéro ${state.customer.phone}`}
                    >
                      {copiedPhone ? (
                        <Check size={13} aria-hidden="true" />
                      ) : (
                        <Copy size={13} aria-hidden="true" />
                      )}
                      <span>{copiedPhone ? 'Copié' : 'Copier'}</span>
                    </button>
                  )}
                </div>
                <div className="manager-line">
                  {v2Owner && !state.customer.archived_at && onNewSubscription && (
                    <button
                      type="button"
                      className="jc-v2-primary"
                      onClick={() => onNewSubscription(state.customer!)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Nouvel abonnement</span>
                    </button>
                  )}
                  {v2Owner && !state.customer.archived_at && (
                    <button type="button" onClick={openEdit}>
                      <Pencil size={14} aria-hidden="true" />
                      <span>Modifier les coordonnées</span>
                    </button>
                  )}
                  {waClient && (
                    <a
                      className="manager-action-link"
                      href={waClient}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle size={15} aria-hidden="true" />
                      <span>Contacter sur WhatsApp</span>
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="jc-drawer-kpis" aria-label="Synthèse abonnements du client">
            <div>
              <span>Accès actifs / prévus</span>
              <strong>{activeSubCount}</strong>
            </div>
            <div>
              <span>À traiter</span>
              <strong>{attentionSubCount}</strong>
            </div>
            <div>
              <span>Prochaine échéance</span>
              <strong className="jc-mono-num">{nearestEnd ?? '—'}</strong>
            </div>
            <div>
              <span>Total abonnements</span>
              <strong>{subs.length}</strong>
            </div>
          </div>

          <div>
            <h4 className="jc-drawer-subhead">
              <CalendarClock size={15} aria-hidden="true" />
              <span>Abonnements actifs et expirés ({subs.length})</span>
            </h4>
            {subs.length > 0 ? (
              <div className="manager-list">
                {subs.map((sub) => {
                  const waSub = subscriptionWhatsAppLink(
                    state.customer?.phone,
                    state.customer?.name ?? '',
                    sub.label,
                    sub.ends_on,
                    state.today
                  );
                  const progress = computePeriodProgress(
                    sub.starts_on,
                    sub.ends_on,
                    state.today,
                    sub.rawStatus
                  );
                  return (
                    <article key={sub.id}>
                      <div className="jc-period-head">
                        <strong>{sub.label}</strong>
                        <StatusBadge tone={sub.tone}>{sub.statusLabel}</StatusBadge>
                      </div>
                      <span className="jc-mono-num">
                        {sub.starts_on ?? '—'} → {sub.ends_on ?? '—'} · {sub.source}
                      </span>
                      {progress && (
                        <div className="jc-period-meter" aria-label={progress.label}>
                          <div className="jc-period-track" aria-hidden="true">
                            <span
                              className={`jc-period-fill is-${progress.tone}`}
                              style={{ width: `${progress.percentElapsed}%` }}
                            />
                          </div>
                          <small className={`jc-period-meter-label is-${progress.tone}`}>
                            {progress.label}
                          </small>
                        </div>
                      )}
                      <div className="manager-line">
                        {sub.v2Id && onOpenSubscription && (
                          <button
                            type="button"
                            onClick={() => onOpenSubscription(sub.v2Id!, state.customer?.name)}
                          >
                            <span>Gérer l’abonnement</span>
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        )}
                        {waSub && (
                          <a
                            className="manager-action-link"
                            href={waSub}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>Rappel WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title="Aucun abonnement associé à ce client."
                description={
                  v2Owner && !state.customer.archived_at && !state.customer.trashed_at && onNewSubscription
                    ? 'Créez son premier abonnement directement depuis cette fiche.'
                    : undefined
                }
                action={
                  v2Owner && !state.customer.archived_at && !state.customer.trashed_at && onNewSubscription ? (
                    <button
                      type="button"
                      className="jc-v2-primary"
                      onClick={() => onNewSubscription(state.customer!)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Créer un abonnement</span>
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>

          {v2Owner && (onCustomerAction || onArchiveClient) && (
            <DangerZone
              title={
                state.customer.trashed_at
                  ? 'Client dans la corbeille'
                  : state.customer.archived_at
                    ? 'Client archivé'
                    : 'Archiver ou mettre à la corbeille'
              }
              description={
                state.customer.trashed_at
                  ? 'Restaurez cette fiche ou supprimez-la définitivement (irréversible, impossible si des abonnements ou commandes Store sont liés).'
                  : state.customer.archived_at
                    ? 'Cette fiche est conservée dans les archives. Vous pouvez la désarchiver ou la placer dans la corbeille.'
                    : 'L’archivage conserve la fiche dans l’historique. La corbeille permet ensuite une restauration ou une suppression définitive.'
              }
            >
              <div className="jc-bin-actions">
                {state.customer.trashed_at ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onCustomerAction?.(state.customer!, 'restore')}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Restaurer le client</span>
                    </button>
                    <button
                      type="button"
                      className="jc-v2-danger-solid"
                      onClick={() => onCustomerAction?.(state.customer!, 'purge')}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Supprimer définitivement le client</span>
                    </button>
                  </>
                ) : state.customer.archived_at ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onCustomerAction
                          ? onCustomerAction(state.customer!, 'unarchive')
                          : onArchiveClient?.(state.customer!)
                      }
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Désarchiver le client</span>
                    </button>
                    {onCustomerAction && (
                      <button
                        type="button"
                        className="jc-v2-danger"
                        onClick={() => onCustomerAction(state.customer!, 'trash')}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Mettre à la corbeille</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onCustomerAction
                          ? onCustomerAction(state.customer!, 'archive')
                          : onArchiveClient?.(state.customer!)
                      }
                    >
                      <Archive size={14} aria-hidden="true" />
                      <span>Archiver le client</span>
                    </button>
                    {onCustomerAction && (
                      <button
                        type="button"
                        className="jc-v2-danger"
                        onClick={() => onCustomerAction(state.customer!, 'trash')}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Mettre à la corbeille</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </DangerZone>
          )}
        </div>
      ) : null}
    </ManagerDrawer>
  );
}
