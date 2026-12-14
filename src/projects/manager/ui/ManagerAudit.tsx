import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw } from 'lucide-react';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  SectionHeader,
  StatusBadge,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';

const actions: Record<string, string> = {
  'customer.created': 'Nouveau client enregistré',
  'order.created': 'Demande enregistrée, en attente de confirmation',
  'period.settled': 'Règlement complet confirmé pour la période',
  'period.unsettled': 'Confirmation du règlement complet retirée',
  'order.confirmed': 'Commande confirmée, paiement à contrôler',
  'order.fulfilled': 'Commande livrée',
  'order.cancelled': 'Commande annulée, aucune vente',
  'payment.manually_verified': 'Paiement vérifié manuellement',
  'subscription.activated': 'Abonnement activé',
  'subscription.renewal_order_created': 'Commande de renouvellement créée',
  'price_draft.group_prepared': 'Groupe tarifaire préparé',
  'price_draft.proposed': 'Brouillon tarifaire créé',
  'price_draft.discarded': 'Brouillon abandonné',
  'catalogue.candidate_created': 'Version candidate créée',
  'expense.recorded': 'Dépense enregistrée',
  'expense.voided': 'Erreur de dépense neutralisée',
};

const actionTone = (action: string): StatusTone => {
  if (action.includes('cancelled') || action.includes('discarded') || action.includes('voided')) {
    return 'warn';
  }
  if (
    action.includes('verified') ||
    action.includes('activated') ||
    action.includes('fulfilled') ||
    action.includes('confirmed')
  ) {
    return 'ok';
  }
  return 'info';
};

type Entry = {
  id: string;
  actor: string;
  action: string;
  entity_id: string;
  created_at: string;
};

export function ManagerAudit({ client }: { client: SupabaseClient }) {
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState('');
  const [data, setData] = useState<Entry[]>([]);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    setBusy(true);
    setError(false);
    setData([]);
    setCount(null);
    void (async () => {
      try {
        const a = await client.rpc('jc_my_role');
        if (a.error || a.data !== 'owner') throw Error();
        let q = client
          .from('jc_audit')
          .select('id,actor,action,entity_id,created_at', { count: 'exact' })
          .order('created_at', { ascending: false })
          .order('id')
          .range(page * 30, page * 30 + 29);
        if (filter) q = q.eq('action', filter);
        const r = await q;
        const b = await client.rpc('jc_my_role');
        if (r.error || b.error || b.data !== 'owner') throw Error();
        if (live) {
          setData(r.data ?? []);
          setCount(r.count);
        }
      } catch {
        if (live) setError(true);
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, page, filter, refresh]);

  return (
    <section className="manager-operations">
      <div className="manager-workspace">
        <SectionHeader
          eyebrow="Traçabilité propriétaire"
          title="Journal des opérations"
          subtitle="Historique réel, en lecture seule, réservé au propriétaire."
          actions={
            <button type="button" disabled={busy} onClick={() => setRefresh((x) => x + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> Actualiser le journal
            </button>
          }
        />

        <div className="jc-office-toolbar">
          <label>
            Type d’opération
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Toutes les opérations</option>
              {Object.entries(actions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>

        {busy ? (
          <LoadingState label="Chargement du journal…" rows={5} />
        ) : error ? (
          <FeedbackBanner tone="error" message="Journal indisponible." />
        ) : (
          <>
            <p className="jc-results-meta">
              <span>
                <strong>{count ?? '—'}</strong> opération(s)
              </span>
            </p>
            {!data.length ? (
              <EmptyState title="Aucune opération à afficher." />
            ) : (
              <div className="jc-data-table">
                <div className="jc-table-head jc-audit-cols" aria-hidden="true">
                  <span>Opération</span>
                  <span>Date (Ouagadougou)</span>
                  <span>Référence</span>
                  <span>Membre</span>
                </div>
                <div className="manager-list">
                  {data.map((r) => (
                    <article key={r.id} className="jc-table-row jc-audit-cols">
                      <div className="jc-cell-main">
                        <StatusBadge tone={actionTone(r.action)}>
                          {actions[r.action] ?? "Autre opération"}
                        </StatusBadge>
                        {!actions[r.action] && <small>{r.action}</small>}
                      </div>
                      <div className="jc-cell-dates">
                        <span className="jc-cell-label">Date (Ouagadougou)</span>
                        <span>{new Date(r.created_at).toLocaleString('fr-BF', { timeZone: 'Africa/Ouagadougou' })}</span>
                      </div>
                      <div className="jc-cell-meta">
                        <span className="jc-cell-label">Référence</span>
                        <span className="jc-mono">Réf. {r.entity_id.slice(0, 8)}</span>
                      </div>
                      <div className="jc-cell-meta">
                        <span className="jc-cell-label">Membre</span>
                        <span className="jc-mono">Membre {r.actor.slice(0, 8)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        <div className="jc-pagination-bar">
          <button disabled={busy || page === 0} onClick={() => setPage((p) => p - 1)}>
            Précédente
          </button>
          <span>Page {page + 1}</span>
          <button
            disabled={busy || count === null || (page + 1) * 30 >= count}
            onClick={() => setPage((p) => p + 1)}
          >
            Suivante
          </button>
        </div>
      </div>
    </section>
  );
}
