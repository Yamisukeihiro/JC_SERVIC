import {
  computeMetricDelta,
  type CustomerStatsSnapshot,
} from './customerStatistics.ts';

export type Upcoming = {
  within_one_day: number;
  within_three_days: number;
  within_seven_days: number;
};

// Le tableau de bord retourne des seuils cumulatifs. Chaque échéance appartient à une seule tranche.
export function expiryBuckets(upcoming: Upcoming, dueSoon: number) {
  const { within_one_day: one, within_three_days: three, within_seven_days: seven } = upcoming;
  if (![one, three, seven].every(n => Number.isSafeInteger(n) && n >= 0)
    || one > three || three > seven || seven !== dueSoon) return null;
  return [
    { label: 'Demain', value: one },
    { label: 'Dans 2 à 3 jours', value: three - one },
    { label: 'Dans 4 à 7 jours', value: seven - three },
  ];
}

function shiftMonth(month: string, offset: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

// Le mois de décembre peut apparaître dans deux réponses. La réponse courante fait foi.
export function customerActivityWindow(
  today: string,
  current: CustomerStatsSnapshot,
  previous: CustomerStatsSnapshot | null
) {
  const end = today.slice(0, 7);
  const rows = new Map([...(previous?.months ?? []), ...current.months].map(m => [m.month, m]));
  const points = Array.from({ length: 6 }, (_, index) => {
    const month = shiftMonth(end, index - 5);
    const data = rows.get(month) ?? null;
    const before = rows.get(shiftMonth(month, -1));
    const change = data ? computeMetricDelta(data.customers, before?.customers) : null;
    return { month, data, change };
  });
  return points;
}
