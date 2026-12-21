import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, ArrowUpRight } from 'lucide-react';
import './customer-statistics.css';

type Month = { month: string; customers: number; new_customers: number; renewed: number; covered: number };
type Snapshot = { today: string; year: number; months: Month[] };
const number = (n: number) => n.toLocaleString('fr-FR');
const monthName = (id: string, short = false) => new Intl.DateTimeFormat('fr-FR', {
  month: short ? 'short' : 'long', timeZone: 'UTC',
}).format(new Date(id + '-01T00:00:00Z'));
function valid(data: unknown, year: number): data is Snapshot {
  if (!data || typeof data !== 'object') return false;
  const s = data as Snapshot;
  return s.year === year && typeof s.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.today)
    && Array.isArray(s.months) && s.months.length >= 2 && s.months.length <= 13
    && s.months.every(m => m && typeof m.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month)
      && [m.customers,m.new_customers,m.renewed,m.covered].every(n => Number.isSafeInteger(n) && n >= 0))
    && new Set(s.months.map(m => m.month)).size === s.months.length;
}

export function CustomerStatistics({ client, compact = false, onOpen }: {
  client: SupabaseClient; compact?: boolean; onOpen?: () => void;
}) {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let live = true;
    setSnapshot(null);
    setFailed(false);
    void (async () => {
      try {
        const r = await client.rpc('jc_customer_statistics_v2', { p_year: year });
        if (r.error || !valid(r.data, year)) throw Error();
        if (live) setSnapshot(r.data);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [client, year, revision]);

  const months = snapshot?.year === year
    ? snapshot.months.filter(m => m.month.startsWith(year + '-')) : [];
  const selectedId = year + '-' + String(month).padStart(2, '0');
  const selected = months.find(m => m.month === selectedId);
  const previous = snapshot?.year === year && selected
    ? snapshot.months[snapshot.months.findIndex(m => m.month === selectedId) - 1] : undefined;
  const growth = previous && selected && previous.customers > 0
    ? (selected.customers - previous.customers) / previous.customers * 100 : null;
  const maximum = Math.max(1, ...months.map(m => m.customers));

  return (
    <section className="manager-panel jc-customer-stats" aria-label={compact ? 'Résumé des statistiques clients' : 'Statistiques mensuelles des clients'}>
      <div className="jc-customer-stats-head">
        <div>
          <h2>{compact ? 'Clients ce mois-ci' : 'Clientèle mensuelle'}</h2>
          {compact && <p>{selected ? <strong className="jc-customer-stats-count">{number(selected.customers)}</strong> : '—'}</p>}
          {!compact && <p>Clients distincts du registre des abonnements V2.</p>}
        </div>
        {compact ? <button type="button" onClick={onOpen}>Voir les statistiques <ArrowUpRight size={15} aria-hidden="true" /></button>
          : <button type="button" onClick={() => refresh(n => n+1)}><RefreshCw size={15} aria-hidden="true" /> Actualiser</button>}
      </div>
      {failed && <p role="alert">Statistiques indisponibles. {compact ? <button type="button" onClick={() => refresh(n => n+1)}>Réessayer</button> : 'Actualisez pour réessayer.'}</p>}
      {!snapshot && !failed && <p role="status">Chargement des statistiques…</p>}
      {!compact && <>
        <div className="manager-form jc-customer-stats-filters">
          <label>Année
            <select value={year} onChange={e => {
              const next = Number(e.target.value);
              setSnapshot(null);
              setYear(next);
              setMonth(m => next === currentYear ? Math.min(m, currentMonth) : m);
            }}>
              {Array.from({length: Math.max(1, currentYear-1999)}, (_,i) => currentYear-i).map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label>Mois
            <select value={String(month).padStart(2,'0')} onChange={e => setMonth(Number(e.target.value))}>
              {Array.from({length: year === currentYear ? currentMonth : 12}, (_,i) => i+1).map(m => {
                const value = String(m).padStart(2,'0');
                return <option key={m} value={value}>{monthName(year+'-'+value)}</option>;
              })}
            </select>
          </label>
        </div>
        {selected && <>
          <div className="jc-customer-stats-kpis">
            {[
              ['Clients du mois', selected.customers], ['Nouveaux clients', selected.new_customers],
              ['Clients couverts (estim.)', selected.covered], ['Clients ayant renouvelé', selected.renewed],
            ].map(([label, value]) => <div className="manager-card" key={label}>
              <span>{label}</span><strong>{number(Number(value))}</strong>
            </div>)}
          </div>
          <p className="jc-customer-stats-comparison">
            {growth === null ? 'Évolution non calculable : aucun client le mois précédent.'
              : (growth > 0 ? '+' : '') + growth.toLocaleString('fr-FR',{maximumFractionDigits:1}) + ' % par rapport au mois précédent.'}
            {year === currentYear && month === currentMonth && ' Mois en cours (provisoire).'}
          </p>
          <h3>Évolution des clients par mois · {year}</h3>
          <ul className="jc-customer-stats-bars" aria-label="Nombre de clients par mois">
            {months.map(m => <li key={m.month} className={m.month===selectedId?'is-selected':undefined}>
              <button type="button" aria-pressed={m.month===selectedId} onClick={() => setMonth(Number(m.month.slice(5)))}>
                <span>{monthName(m.month,true)}</span>
                <span className="jc-customer-stats-track" aria-hidden="true"><span style={{width: (m.customers/maximum*100)+'%'}} /></span>
                <strong>{number(m.customers)}</strong>
              </button>
            </li>)}
          </ul>
          <details className="jc-customer-stats-method">
            <summary>Comment sont calculés les indicateurs ?</summary>
            <p>Clients du mois : périodes débutant pendant le mois, y compris les renouvellements. Nouveaux : première période connue du client. Renouvellements : période liée à une précédente. Clients couverts : au moins une période activée chevauchant le mois (estimation ; ne reconstitue pas les suspensions historiques). Les périodes annulées et futures ne sont pas incluses. L’historique archivé reste compté. Chaque client est compté une seule fois par indicateur, même avec plusieurs abonnements. Les données peuvent évoluer après correction de dates ou import.</p>
          </details>
        </>}
      </>}
    </section>
  );
}
