import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { commercialSummary, type CommercialSummary } from '../domain/settlements';

export function CommercialOverview({ client, revision }: {
  client: SupabaseClient;
  revision: number;
}) {
  const [data, setData] = useState<CommercialSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [tickCount, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    const tick = () => {
      if (document.visibilityState === 'visible') refresh(n => n + 1);
    };
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    void (async () => {
      try {
        const result = await client.rpc('jc_commercial_summary');
        const summary = commercialSummary(result.data);
        if (result.error || !summary) throw Error();
        if (live) { setData(summary); setFailed(false); }
      } catch {
        if (live) { setData(null); setFailed(true); }
      }
    })();
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, [client, revision, tickCount]);

  return (
    <section className="manager-priorities jc-commercial" aria-label="Bilan commercial">
      <div className="manager-priorities-head">
        <h2>Ventes et abonnements</h2>
      </div>
      {failed && <p role="alert">Bilan indisponible. Vérifiez les commandes et les règlements.</p>}
      {!data && !failed && <p role="status">Vérification des règlements…</p>}
      {data && <>
        <div className="manager-priorities-grid">
          <article className="manager-priority-tile">
            <span>Non réglées</span><strong>{data.requests + data.awaiting_payment}</strong>
            <small>{data.requests} à confirmer · {data.awaiting_payment} à régler</small>
          </article>
          <article className="manager-priority-tile">
            <span>Commandes payées</span><strong>{data.paid_orders}</strong>
            <small>Hors remboursements</small>
          </article>
          <article className="manager-priority-tile is-accent">
            <span>À livrer</span><strong>{data.to_deliver}</strong>
            <small>Déjà payées</small>
          </article>
          <article className="manager-priority-tile">
            <span>Abonnements actifs</span><strong>{data.active_store + data.active_manual}</strong>
            <small>{data.active_store} via commande · {data.active_manual} en saisie directe</small>
          </article>
        </div>
        {data.unverified > 0 && <p>Règlement à vérifier pour {data.unverified} accès en cours. Ces accès sont exclus du total payé.</p>}
        <details>
          <summary>Comment lire ces chiffres ?</summary>
          <p>Les commandes enregistrées comptent une seule fois après paiement intégral vérifié. Un message WhatsApp ou une capture seuls ne comptent jamais comme une vente.</p>
          <p>Un abonnement actif doit être payé, activé et en cours de validité. Les fiches manuelles réglées sont suivies séparément des commandes. Les renouvellements futurs attendent leur date de début.</p>
        </details>
      </>}
    </section>
  );
}
