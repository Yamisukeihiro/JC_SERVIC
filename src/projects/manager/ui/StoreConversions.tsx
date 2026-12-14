import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeActivationRate,
  computeRequestTransformationRate,
  parseStoreCohort,
} from '../../store/domain/conversionMetrics';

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
      {rate == null ? <span>{empty}</span> : (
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
      <summary>Conversion des demandes de paiement</summary>
      {open && <>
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
            {data.requests === 0 ? <p>Aucune demande de paiement direct sur cette période.</p> : <>
              <p>Demandes reçues <b>{data.requests}</b> · Avec justificatif <b>{data.proofs}</b></p>
              <div className="jc-rates">
                <Rate label="Demandes intégralement payées" count={data.paid} total={data.requests}
                  rate={computeRequestTransformationRate({ cohortRequests: data.requests, verifiedPaidRequests: data.paid }).ratePercent}
                  empty="Aucune demande" />
                <Rate label="Abonnements payés puis activés" count={data.activated} total={data.subscriptions}
                  rate={computeActivationRate({ paidSubscriptions: data.subscriptions, activatedSubscriptions: data.activated }).ratePercent}
                  empty="Aucun abonnement payé" />
              </div>
            </>}
          </>}
        <p>Seules les demandes de paiement direct enregistrées dans la base sont suivies, essais compris. Les paiements remboursés, même en partie, sont exclus du total payé.</p>
        <p>Un clic WhatsApp ne suffit pas à identifier un acheteur. Le taux de conversion des visiteurs reste indisponible.</p>
      </>}
    </details>
  );
}
