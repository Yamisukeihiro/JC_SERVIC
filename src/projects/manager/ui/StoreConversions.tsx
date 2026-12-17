import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeActivationRate,
  computeRequestTransformationRate,
  parseStoreCohort,
} from '../../store/domain/conversionMetrics';

// Espace Umami protégé. Aucun script de suivi dans Manager.
const audienceUrl = 'https://cloud.umami.is/analytics/eu/websites/938bdccd-26ca-4c57-95ea-f5e7d06b766b';

const dateLabel = (iso: string) => new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric', month: 'short', timeZone: 'Africa/Ouagadougou',
}).format(new Date(iso));

function Rate({ label, rate, count, total, empty }: {
  label: string;
  rate: number | null;
  count: number;
  total: number;
  empty: string;
}) {
  return (
    <div className="jc-rate">
      <span>{label}</span>
      {rate == null ? <span>Données indisponibles · {count} sur {total} ({empty})</span> : (
        <>
          <strong>{rate.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</strong>
          <span>{count} sur {total}</span>
          <meter min={0} max={total} value={count} aria-label={label} />
        </>
      )}
    </div>
  );
}

export function StoreConversions({ client, revision }: { client: SupabaseClient; revision: number }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<1 | 7>(7);
  const [data, setData] = useState<ReturnType<typeof parseStoreCohort>>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    setData(null);
    void (async () => {
      try {
        const result = await client.rpc('jc_store_conversions', { p_days: days });
        const row = parseStoreCohort(result.data, days);
        if (result.error || !row) throw Error();
        if (live) setData(row);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [open, client, days, revision, retry]);

  return (
    <details className="manager-panel jc-conversions" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Statistiques de la boutique</summary>
      {open && <>
        <h3>Paiements directs</h3>
        <div className="manager-line">
          {([1, 7] as const).map(n => (
            <button key={n} type="button" aria-pressed={days === n} className={days === n ? 'jc-v2-primary' : ''}
              onClick={() => setDays(n)}>{n === 1 ? 'Aujourd’hui' : '7 derniers jours'}</button>
          ))}
        </div>
        {failed ? <div role="alert">Statistiques indisponibles. <button type="button" onClick={() => setRetry(v => v + 1)}>Réessayer</button></div>
          : !data ? <p role="status">Chargement des demandes…</p> : <>
            <p>Demandes créées {days === 1 ? 'le ' + dateLabel(data.to_day)
              : 'du ' + dateLabel(data.from_day) + ' au ' + dateLabel(data.to_day)} · Heure de Ouagadougou</p>
            {data.requests === 0 && <p>Aucune demande de paiement direct sur cette période.</p>}
            <p>Demandes <b>{data.requests}</b> · Avec justificatif <b>{data.proofs}</b> · Sans justificatif <b>{data.requests - data.proofs}</b></p>
              <div className="jc-rates">
                <Rate label="Demandes payées et vérifiées" count={data.paid} total={data.requests}
                  rate={computeRequestTransformationRate({ cohortRequests: data.requests, verifiedPaidRequests: data.paid }).ratePercent}
                  empty="Aucune demande" />
                <Rate label="Activations parmi les abonnements payés" count={data.activated} total={data.subscriptions}
                  rate={computeActivationRate({ paidSubscriptions: data.subscriptions, activatedSubscriptions: data.activated }).ratePercent}
                  empty="Aucun abonnement payé" />
              </div>
          </>}
        <p>Couverture limitée aux demandes de paiement direct. Les commandes WhatsApp seules sont exclues.</p>
        <p>Les demandes incluent les essais. Seuls les paiements intégraux vérifiés et sans remboursement comptent. Un reçu seul ne valide aucune vente.</p>
        <section className="jc-audience" aria-label="Audience de la boutique">
          <h3>Audience sur Umami</h3>
          <p>Pour mesurer l’intérêt, divisez le nombre de visiteurs distincts ayant ouvert WhatsApp par le nombre de visiteurs mesurés sur la même période. Un clic WhatsApp indique une intention. Sans lien entre visiteur et paiement, le taux de conversion des visiteurs reste inconnu.</p>
          <div className="manager-line">
            <a href={audienceUrl} target="_blank" rel="noopener noreferrer">Visiteurs et visites</a>
            <a href={audienceUrl + '/events'} target="_blank" rel="noopener noreferrer">Clics et paniers</a>
          </div>
        </section>
      </>}
    </details>
  );
}
