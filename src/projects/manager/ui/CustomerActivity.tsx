import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowUpRight } from 'lucide-react';
import { parseCustomerStatisticsSnapshot } from '../domain/customerStatistics';
import { customerActivityWindow } from '../domain/subscriptionDashboard';

type Points = ReturnType<typeof customerActivityWindow>;
const number = (n: number) => n.toLocaleString('fr-FR');
const monthLabel = (month: string, short = false) =>
  new Date(month + '-01T00:00:00Z').toLocaleDateString('fr-FR', {
    month: short ? 'short' : 'long',
    year: short ? undefined : 'numeric',
    timeZone: 'UTC',
  });

export function CustomerActivity({ client, today, revision, onOpen }: {
  client: SupabaseClient;
  today: string;
  revision: number;
  onOpen: (month: string) => void;
}) {
  const [points, setPoints] = useState<Points | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    let live = true;
    const year = Number(today.slice(0, 4));
    const read = async (target: number) => {
      const response = await client.rpc('jc_customer_statistics_v2', { p_year: target });
      return response.error ? null : parseCustomerStatisticsSnapshot(response.data, target);
    };
    // La réponse courante inclut décembre précédent. En début d’année, compléter les six mois.
    const needPrevious = Number(today.slice(5, 7)) <= 5 && year > 2000;
    void Promise.all([read(year), needPrevious ? read(year - 1).catch(() => null) : null])
      .then(([current, previous]) => {
        if (!live) return;
        if (!current) throw Error();
        const next = customerActivityWindow(today, current, previous);
        if (!next[5].data) throw Error();
        setPoints(next);
        setFailed(false);
      })
      .catch(() => {
        if (live) { setPoints(null); setFailed(true); }
      });
    return () => { live = false; };
  }, [client, today, revision, retry]);

  const point = points?.find(p => p.month === selected && p.data) ?? points?.[5];
  const peak = Math.max(1, ...(points ?? []).map(p => p.data?.customers ?? 0));
  const change = point?.change?.diff;
  const partial = points?.some(p => !p.data);
  const reload = () => { setFailed(false); setRetry(n => n + 1); };

  return (
    <section className="jc-client-activity" aria-label="Évolution de la clientèle">
      <div className="jc-activity-head">
        <h3>Clients sur six mois</h3>
        {point && (
          <button type="button" onClick={() => onOpen(point.month)}>
            Voir les statistiques <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {failed ? (
        <div role="alert">Chiffres clients indisponibles. <button type="button" onClick={reload}>Réessayer</button></div>
      ) : !points || !point?.data ? (
        <p role="status">Chargement des chiffres clients…</p>
      ) : (
        <>
          <div className="jc-activity-body">
            <div className="jc-activity-readout" aria-live="polite" aria-atomic="true">
              <div className="jc-activity-total">
                <strong>{number(point.data.customers)}</strong>
                <span>{point.data.customers > 1 ? 'clients' : 'client'} en {monthLabel(point.month)}</span>
              </div>
              <p className="jc-activity-delta">
                {change == null ? 'Comparaison indisponible'
                  : change === 0 ? 'Stable par rapport au mois précédent'
                  : `${change > 0 ? '+' : '−'}${number(Math.abs(change))} par rapport au mois précédent`}
              </p>
              <dl>
                <div><dt>Nouveaux</dt><dd>{number(point.data.new_customers)}</dd></div>
                <div><dt>Ont renouvelé</dt><dd>{number(point.data.renewed)}</dd></div>
                <div><dt>Couverts</dt><dd>{number(point.data.covered)}</dd></div>
              </dl>
            </div>
            <div className="jc-activity-chart" role="group" aria-label="Choisir un mois du bilan">
              {points.map(p => (
                <button
                  type="button"
                  key={p.month}
                  disabled={!p.data}
                  aria-label={monthLabel(p.month) + (p.data ? ', ' + number(p.data.customers) +
                    (p.data.customers > 1 ? ' clients' : ' client') : ', indisponible')}
                  aria-pressed={p.month === point.month}
                  onClick={() => setSelected(p.month)}
                >
                  <strong>{p.data ? number(p.data.customers) : '—'}</strong>
                  <span className="jc-activity-track" aria-hidden="true">
                    <i style={{ height: ((p.data?.customers ?? 0) / peak * 100) + '%' }} />
                  </span>
                  <span>{monthLabel(p.month, true).replace('.', '')}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="jc-activity-note">
            Chaque client qui démarre ou renouvelle est compté une fois par mois.
            Les clients couverts ont eu un accès actif pendant le mois.
          </p>
          {partial && <div role="status">Historique incomplet. <button type="button" onClick={reload}>Réessayer</button></div>}
        </>
      )}
    </section>
  );
}
