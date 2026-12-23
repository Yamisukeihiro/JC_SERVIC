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
} from 'lucide-react';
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

type CustomerSub = {
  id: string;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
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
  onClose,
  onArchiveClient,
  onCustomerUpdated,
}: {
  client: SupabaseClient;
  role: StaffRole;
  id: string;
  onClose: () => void;
  onArchiveClient?: (c: {
    id: string;
    name: string;
    phone: string;
    archived_at?: string | null;
  }) => void;
  onCustomerUpdated?: () => void;
}) {
  const [state, setState] = useState<{
    customer?: { id: string; name: string; phone: string; archived_at?: string | null };
    clientSubscriptions?: CustomerSub[];
  } | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [editNotice, setEditNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null
  );

  const v2Owner = role === 'owner' && import.meta.env.VITE_MANAGER_V2 === 'true';

  useEffect(() => {
    let active = true;
    setState(null);
    setError(false);

    void (async () => {
      try {
        const a = await client.rpc('jc_my_role');
        if (a.error || a.data !== role) throw Error();

        const [c, storeSubRes, v2SubRes] = await Promise.all([
          client
            .from('jc_customers')
            .select(v2Owner ? 'id,name,phone,archived_at' : 'id,name,phone')
            .eq('id', id)
            .single(),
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
        const todayIso = new Date().toISOString().slice(0, 10);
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
              label: row.historical_label,
              starts_on: row.starts_on,
              ends_on: row.ends_on,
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
              statusLabel: st,
              tone,
              source: 'Boutique',
            });
          }
        }

        if (active) {
          setState({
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
                <p className="jc-drawer-phone">
                  {state.customer.phone || 'Téléphone non renseigné'}
                </p>
                <div className="manager-line">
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

          <div>
            <h4 className="jc-drawer-subhead">
              <CalendarClock size={15} aria-hidden="true" />
              <span>Abonnements actifs et expirés ({state.clientSubscriptions?.length ?? 0})</span>
            </h4>
            {state.clientSubscriptions && state.clientSubscriptions.length > 0 ? (
              <div className="manager-list">
                {state.clientSubscriptions.map((sub) => {
                  const waSub = subscriptionWhatsAppLink(
                    state.customer?.phone,
                    state.customer?.name ?? '',
                    sub.label,
                    sub.ends_on
                  );
                  return (
                    <article key={sub.id}>
                      <div className="jc-period-head">
                        <strong>{sub.label}</strong>
                        <StatusBadge tone={sub.tone}>{sub.statusLabel}</StatusBadge>
                      </div>
                      <span>
                        {sub.starts_on ?? '—'} → {sub.ends_on ?? '—'} · {sub.source}
                      </span>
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
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState title="Aucun abonnement associé à ce client." />
            )}
          </div>

          {v2Owner && onArchiveClient && (
            <DangerZone
              title={state.customer.archived_at ? 'Restauration du client' : 'Archivage du client'}
              description={
                state.customer.archived_at
                  ? 'Réintègre ce client dans la liste courante des clients.'
                  : 'Retire ce client de la liste courante. Les clients liés à des commandes Store ou à des abonnements ouverts ne peuvent pas être archivés.'
              }
            >
              <button
                type="button"
                className={state.customer.archived_at ? '' : 'jc-v2-danger'}
                onClick={() => onArchiveClient(state.customer!)}
              >
                {state.customer.archived_at ? (
                  <RotateCcw size={14} aria-hidden="true" />
                ) : (
                  <Archive size={14} aria-hidden="true" />
                )}
                <span>
                  {state.customer.archived_at ? 'Restaurer le client' : 'Supprimer le client'}
                </span>
              </button>
            </DangerZone>
          )}
        </div>
      ) : null}
    </ManagerDrawer>
  );
}
