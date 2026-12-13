import { orderActions } from '../domain/settlements';
import { classifyProductFormula, productNatureLabel } from '../domain/saleClassification';
import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MessageCircle,
  Wallet,
  ShoppingBag,
  CalendarClock,
  ExternalLink,
  Archive,
  RotateCcw,
} from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import { remaining, subscriptionStatus } from '../domain/operationHelpers';
import { whatsappFollowup } from '../../../manager/whatsappFollowup';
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
import {
  clientWhatsAppLink,
  subscriptionWhatsAppLink,
} from '../domain/phase4Helpers';

type Order = {
  id: string;
  customer_id: string;
  status: string;
  total: number;
  created_at: string;
  jc_customers?: { name: string; phone: string } | null;
};

type Item = {
  months: number | null;
  id: string;
  product_name: string;
  duration: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type Payment = {
  id: string;
  order_id?: string;
  amount: number;
  method: string;
  reference: string;
  verified_at: string;
};

type CustomerSub = {
  id: string;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
  statusLabel: string;
  tone: StatusTone;
  source: string;
};

const labels: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  fulfilled: 'Livrée',
  cancelled: 'Annulée',
};

const orderTone = (status: string): StatusTone => {
  if (status === 'fulfilled') return 'ok';
  if (status === 'confirmed') return 'info';
  if (status === 'pending') return 'warn';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
};

const methodLabels: Record<string, string> = {
  wave: 'Wave',
  orange: 'Orange Money',
  moov: 'Moov Money',
  mtn: 'MTN MoMo',
  card: 'Carte',
  cash: 'Espèces',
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
  kind,
  id,
  onClose,
  onOrder,
  onPayment,
  onArchiveClient,
}: {
  client: SupabaseClient;
  role: StaffRole;
  kind: 'client' | 'order';
  id: string;
  onClose: () => void;
  onOrder: (id: string) => void;
  onPayment: (id: string) => void;
  onArchiveClient?: (c: { id: string; name: string; phone: string; archived_at?: string | null }) => void;
}) {
  const [state, setState] = useState<{
    customer?: { id: string; name: string; phone: string; archived_at?: string | null };
    orders?: Order[];
    clientPayments?: Payment[];
    clientSubscriptions?: CustomerSub[];
    clientBalance?: number | null;
    clientPaidTotal?: number;
    order?: Order;
    actions?: ReturnType<typeof orderActions>;
    items?: Item[];
    payments?: Payment[];
    balance?: number | null;
    count?: number | null;
  } | null>(null);
  const [error, setError] = useState(false);

  const v2Owner = role === 'owner' && (import.meta.env.VITE_MANAGER_V2 === 'true');

  useEffect(() => {
    let active = true;
    setState(null);
    setError(false);

    void (async () => {
      try {
        const a = await client.rpc('jc_my_role');
        if (a.error || a.data !== role) throw Error();

        if (kind === 'client') {
          const [c, o] = await Promise.all([
            client
              .from('jc_customers')
              .select(v2Owner ? 'id,name,phone,archived_at' : 'id,name,phone')
              .eq('id', id)
              .single(),
            client
              .from('jc_orders')
              .select('id,customer_id,status,total,created_at', { count: 'exact' })
              .eq('customer_id', id)
              .order('created_at', { ascending: false })
              .order('id')
              .limit(50),
          ]);
          if (c.error || o.error) throw Error();

          const orders = (o.data ?? []) as Order[];
          const orderIds = orders.map((x) => x.id);

          // Load already-authorized payments & subscriptions for this customer cleanly in parallel
          const [payRes, storeSubRes, v2SubRes] = await Promise.all([
            orderIds.length > 0 && role === 'owner'
              ? client
                  .from('jc_payments')
                  .select('id,order_id,amount,method,reference,verified_at', { count: 'exact' })
                  .in('order_id', orderIds)
                  .order('verified_at', { ascending: false })
                  .limit(200)
              : Promise.resolve({ data: [], error: null, count: 0 }),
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

          const clientPayments = (!payRes.error && Array.isArray(payRes.data)
            ? payRes.data
            : []) as Payment[];
          const paymentsComplete =
            !payRes.error &&
            (payRes.count == null || payRes.count === clientPayments.length) &&
            (o.count == null || o.count === orders.length);

          let clientBalance: number | null = null;
          if (role === 'owner' && paymentsComplete) {
            const confirmedOrders = orders.filter((x) => x.status === 'confirmed');
            let sumBalance = 0;
            let valid = true;
            for (const ord of confirmedOrders) {
              const ordPayments = clientPayments.filter((p) => p.order_id === ord.id);
              const rem = remaining(ord.total, ordPayments, ordPayments.length);
              if (rem === null) {
                valid = false;
                break;
              }
              sumBalance += rem;
            }
            if (valid) clientBalance = sumBalance;
          }

          const clientPaidTotal = clientPayments.reduce((acc, p) => acc + p.amount, 0);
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
                source: 'Registre V2',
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
              orders,
              clientPayments,
              clientSubscriptions: subs,
              clientBalance,
              clientPaidTotal,
              count: o.count,
            });
          }
        } else {
          const [o, i, p, settlement] = await Promise.all([
            client
              .from('jc_orders')
              .select('id,customer_id,status,total,created_at,jc_customers(name,phone)')
              .eq('id', id)
              .single(),
            client
              .from('jc_order_items')
              .select('id,product_name,duration,months,quantity,unit_price,line_total', { count: 'exact' })
              .eq('order_id', id)
              .order('id')
              .limit(50),
            client
              .from('jc_payments')
              .select('id,amount,method,reference,verified_at', { count: 'exact' })
              .eq('order_id', id)
              .order('verified_at', { ascending: false })
              .order('id')
              .limit(1000),
            role === 'owner' ? client.rpc('jc_order_settlements', { p_orders: [id] }) : null,
          ]);
          if (o.error || i.error || p.error || i.count !== i.data?.length) throw Error();
          const check = await client.rpc('jc_my_role');
          if (check.error || check.data !== role) throw Error();
          const order = o.data as unknown as Order;
          const payments = p.data ?? [];
          if (active) {
            setState({
              order,
              actions: orderActions(order, settlement?.data?.[id]),
              items: i.data ?? [],
              payments,
              balance: remaining(order.total, payments, p.count),
              count: p.count,
            });
          }
        }
      } catch {
        if (active) setError(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [client, role, kind, id, v2Owner]);

  const followup = state?.order
    ? role === 'owner' && state.order.status === 'confirmed' && !state.actions?.canPay
      ? null : whatsappFollowup(state.order.jc_customers?.phone, state.order, state.balance ?? null)
    : null;
  const waClient = state?.customer ? clientWhatsAppLink(state.customer.phone) : null;

  return (
    <ManagerDrawer
      ariaLabel={kind === 'client' ? 'Fiche client' : 'Détail de commande'}
      title={kind === 'client' ? 'Fiche client' : 'Détail de commande'}
      subtitle={
        state?.customer
          ? state.customer.name
          : state?.order
            ? `Commande ${state.order.id.slice(0, 8)} · ${state.order.jc_customers?.name ?? 'Client'}`
            : undefined
      }
      closeLabel="Fermer la fiche"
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
          <div className="jc-drawer-summary-card">
            <div className="jc-period-head">
              <h4>{state.customer.name}</h4>
              <StatusBadge tone={state.customer.archived_at ? 'neutral' : 'ok'}>
                {state.customer.archived_at ? 'Archivé' : 'Actif'}
              </StatusBadge>
            </div>
            <p className="jc-drawer-phone">{state.customer.phone || 'Téléphone non renseigné'}</p>
            <div className="manager-line">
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
          </div>

          <div className="jc-drawer-kpis">
            <div>
              <small>Commandes</small>
              <strong>{state.count ?? '—'}</strong>
            </div>
            <div>
              <small>Abonnements</small>
              <strong>{state.clientSubscriptions?.length ?? 0}</strong>
            </div>
            {role === 'owner' && (
              <>
                <div>
                  <small>Encaissé (vérifié)</small>
                  <strong>{formatFCFA(state.clientPaidTotal ?? 0)}</strong>
                </div>
                <div>
                  <small>Solde confirmé</small>
                  <strong>
                    {state.clientBalance == null
                      ? 'Non déterminé'
                      : formatFCFA(state.clientBalance)}
                  </strong>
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

          <div>
            <h4 className="jc-drawer-subhead">
              <ShoppingBag size={15} aria-hidden="true" />
              <span>Commandes ({state.count ?? '—'})</span>
            </h4>
            <p className="manager-footnote">50 dernières commandes maximum.</p>
            {state.orders && state.orders.length > 0 ? (
              <div className="manager-list">
                {state.orders.map((o) => (
                  <article key={o.id}>
                    <div className="jc-period-head">
                      <strong>{formatFCFA(o.total)}</strong>
                      <StatusBadge tone={orderTone(o.status)}>
                        {labels[o.status] ?? o.status}
                      </StatusBadge>
                    </div>
                    <span>
                      {o.created_at.slice(0, 10)} · Réf. {o.id.slice(0, 8)}
                    </span>
                    <button type="button" onClick={() => onOrder(o.id)}>
                      Voir la commande {o.id.slice(0, 8)}
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <p>Aucune commande.</p>
            )}
          </div>

          {role === 'owner' && (
            <div>
              <h4 className="jc-drawer-subhead">
                <Wallet size={15} aria-hidden="true" />
                <span>Règlements vérifiés ({state.clientPayments?.length ?? 0})</span>
              </h4>
              {state.clientPayments && state.clientPayments.length > 0 ? (
                <div className="manager-list">
                  {state.clientPayments.map((p) => (
                    <article key={p.id}>
                      <strong>
                        {formatFCFA(p.amount)} · {methodLabels[p.method] ?? p.method}
                      </strong>
                      <span>
                        {p.verified_at.slice(0, 10)} · Réf. {p.reference}
                      </span>
                    </article>
                  ))}
                </div>
              ) : (
                <p>Aucun règlement enregistré.</p>
              )}
            </div>
          )}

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
      ) : (
        state.order && (
          <div className="jc-drawer-stack">
            <div className="jc-drawer-summary-card">
              <div className="jc-period-head">
                <h4>Commande {state.order.id.slice(0, 8)}</h4>
                <StatusBadge tone={orderTone(state.order.status)}>
                  {labels[state.order.status] ?? state.order.status}
                </StatusBadge>
              </div>
              <p>
                {state.order.jc_customers?.name ?? 'Client'} ·{' '}
                {state.order.created_at.slice(0, 10)}
              </p>
              {role === 'owner' && <p className="jc-settlement-label">{state.actions?.label}</p>}
              <div className="manager-detail-totals">
                <div>
                  <small>Total</small>
                  <strong>{formatFCFA(state.order.total)}</strong>
                </div>
                <div>
                  <small>{state.actions?.refunded ? 'Montant remboursé' : 'Reste à payer'}</small>
                  <strong>
                    {state.actions?.refunded ? formatFCFA(state.actions.refunded)
                      : state.order.status === 'cancelled' ? 'Sans objet'
                      : state.balance == null ? 'Non déterminé' : formatFCFA(state.balance)}
                  </strong>
                </div>
              </div>
            </div>

            {followup && (
              <div className="manager-panel">
                <h4>Suivi WhatsApp</h4>
                <a
                  className="manager-action-link"
                  href={followup.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  <span>{followup.label}</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
                <p className="manager-footnote">
                  Le message est seulement préparé. Vérifiez le destinataire et le montant avant de
                  l’envoyer. Aucun paiement n’est déclenché.
                </p>
              </div>
            )}

            <div>
              <h4>Articles</h4>
              <div className="manager-list">
                {state.items?.map((i) => (
                  <article key={i.id}>
                    <strong>{i.product_name}</strong>
                    <span>{productNatureLabel(classifyProductFormula(i))}</span>
                    <span>
                      {i.duration} × {i.quantity} · {formatFCFA(i.unit_price)} / unité
                    </span>
                    <strong>{formatFCFA(i.line_total)}</strong>
                  </article>
                ))}
              </div>
            </div>

            <div>
              <h4>Règlements vérifiés</h4>
              <p className="manager-footnote">
                {state.count ?? '—'} règlement(s), 1 000 affichés maximum. Le solde est masqué si
                la liste est incomplète.
              </p>
              <div className="manager-list">
                {state.payments?.map((p) => (
                  <article key={p.id}>
                    <strong>
                      {formatFCFA(p.amount)} · {methodLabels[p.method] ?? p.method}
                    </strong>
                    <span>
                      {p.verified_at.slice(0, 10)} · {p.reference}
                    </span>
                  </article>
                ))}
              </div>
              {!state.payments?.length && <p>Aucun règlement.</p>}
            </div>

            {role === 'owner' &&
              state.actions?.canPay &&
              state.balance != null &&
              state.balance > 0 && (
                <button
                  type="button"
                  className="jc-v2-primary"
                  onClick={() => onPayment(state.order!.id)}
                >
                  <Wallet size={15} aria-hidden="true" />
                  <span>Enregistrer un règlement lié</span>
                </button>
              )}
          </div>
        )
      )}
    </ManagerDrawer>
  );
}
