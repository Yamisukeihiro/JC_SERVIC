import React, { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
} from 'lucide-react';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import {
  buildMonthlyRenewalsCalendar,
  shiftYearMonth,
  type CalendarPriceInput,
  type CalendarProductInput,
  type CalendarSubscriptionInput,
} from '../domain/renewalsCalendar';

interface RenewalsCalendarViewProps {
  client: SupabaseClient;
  revision: number;
  onOpenSubscription: (id: string) => void;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

const MONTH_NAMES_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Sous 7 j',
  expired: 'Expiré',
  pending_activation: 'À activer',
  planned: 'Planifié',
};

function toneForStatus(status: string): StatusTone {
  if (status === 'active') return 'ok';
  if (status === 'due_soon' || status === 'pending_activation') return 'warn';
  if (status === 'expired') return 'danger';
  if (status === 'planned') return 'info';
  return 'neutral';
}

function formatFcfa(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR')} FCFA`;
}

function formatDayHeading(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
}

export function RenewalsCalendarView({
  client,
  revision,
  onOpenSubscription,
}: RenewalsCalendarViewProps) {
  const [rows, setRows] = useState<CalendarSubscriptionInput[]>([]);
  const [products, setProducts] = useState<CalendarProductInput[]>([]);
  const [prices, setPrices] = useState<CalendarPriceInput[]>([]);
  const [today, setToday] = useState(() => new Date().toISOString().slice(0, 10));
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  });
  const [selectedIso, setSelectedIso] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');

    void (async () => {
      try {
        const [prodRes, priceRes] = await Promise.all([
          client.from('jc_products').select('id,name'),
          client.from('jc_prices').select('product_id,duration,unit_price,months'),
        ]);

        const collected: CalendarSubscriptionInput[] = [];
        let offset = 0;
        let serverToday = new Date().toISOString().slice(0, 10);
        const maxRows = 2400;

        while (collected.length < maxRows) {
          const res = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: offset,
            p_customer: null,
          });
          if (res.error) throw new Error(res.error.message || 'Load failed');
          const payload = res.data as {
            today?: string;
            count?: number;
            rows?: CalendarSubscriptionInput[];
          } | null;
          if (payload?.today && /^\d{4}-\d{2}-\d{2}$/.test(payload.today)) {
            serverToday = payload.today;
          }
          const chunk = Array.isArray(payload?.rows) ? payload.rows : [];
          collected.push(...chunk);
          const total = typeof payload?.count === 'number' ? payload.count : collected.length;
          if (chunk.length < 30 || collected.length >= total) break;
          offset += 30;
        }

        if (live) {
          setToday(serverToday);
          setRows(collected);
          setProducts((prodRes.data as CalendarProductInput[]) ?? []);
          setPrices((priceRes.data as CalendarPriceInput[]) ?? []);
          setSelectedIso((prev) => prev || serverToday);
        }
      } catch {
        if (live) {
          setError('Impossible de charger le calendrier des échéances. Réessayez.');
        }
      } finally {
        if (live) setLoading(false);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, revision, refreshTick]);

  const calendar = useMemo(
    () =>
      buildMonthlyRenewalsCalendar(
        rows,
        cursor.year,
        cursor.month,
        products,
        prices,
        today
      ),
    [rows, cursor.year, cursor.month, products, prices, today]
  );

  const effectiveSelectedIso = useMemo(() => {
    if (selectedIso && calendar.cells.some((c) => c.iso === selectedIso)) {
      return selectedIso;
    }
    const todayCell = calendar.cells.find((c) => c.isToday && c.inCurrentMonth);
    if (todayCell) return todayCell.iso;
    const firstWithItems = calendar.cells.find(
      (c) => c.inCurrentMonth && c.items.length > 0
    );
    if (firstWithItems) return firstWithItems.iso;
    return calendar.cells.find((c) => c.inCurrentMonth)?.iso ?? today;
  }, [calendar.cells, selectedIso, today]);

  const selectedItems = calendar.byDate.get(effectiveSelectedIso) ?? [];
  const selectedDayTotal = selectedItems.reduce((sum, x) => sum + x.estimatedPriceXof, 0);

  const goToday = () => {
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    setCursor({ year: y, month: m });
    setSelectedIso(today);
  };

  return (
    <div className="jc-calendar-view" aria-label="Calendrier mensuel des échéances">
      {error && <FeedbackBanner tone="error" message={error} />}

      {/* 4-column hairline KPI strip */}
      <div className="jc-shared-kpi-strip" role="region" aria-label="Synthèse mensuelle des renouvellements">
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Échéances du mois</span>
          <strong className="jc-shared-kpi-value">{loading ? '—' : calendar.monthCount}</strong>
          <small className="jc-shared-kpi-sub">
            {loading
              ? 'Analyse…'
              : `${calendar.monthUniqueCustomers} client${calendar.monthUniqueCustomers > 1 ? 's' : ''} concerné${calendar.monthUniqueCustomers > 1 ? 's' : ''}`}
          </small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Valeur à renouveler</span>
          <strong className="jc-shared-kpi-value">
            {loading ? '—' : formatFcfa(calendar.monthRenewalValueXof)}
          </strong>
          <small className="jc-shared-kpi-sub">Estimation selon tarifs catalogue</small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Pic du mois</span>
          <strong className="jc-shared-kpi-value">
            {loading
              ? '—'
              : calendar.peakDay
                ? `${calendar.peakDay.count} échéance${calendar.peakDay.count > 1 ? 's' : ''}`
                : 'Aucune'}
          </strong>
          <small className="jc-shared-kpi-sub">
            {loading
              ? '—'
              : calendar.peakDay
                ? `Le ${calendar.peakDay.iso.slice(8, 10)}/${calendar.peakDay.iso.slice(5, 7)} · ${formatFcfa(calendar.peakDay.totalValueXof)}`
                : 'Mois calme'}
          </small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">7 prochains jours</span>
          <strong className="jc-shared-kpi-value">{loading ? '—' : calendar.next7DaysCount}</strong>
          <small className="jc-shared-kpi-sub">
            {loading ? '—' : formatFcfa(calendar.next7DaysValueXof)}
          </small>
        </div>
      </div>

      {/* Month navigation toolbar */}
      <div className="jc-calendar-toolbar">
        <div className="jc-calendar-nav">
          <button
            type="button"
            aria-label="Mois précédent"
            onClick={() => setCursor((c) => shiftYearMonth(c.year, c.month, -1))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <h3 className="jc-calendar-month-title">
            <CalendarDays size={16} aria-hidden="true" />
            <span>
              {MONTH_NAMES_FR[cursor.month - 1]} {cursor.year}
            </span>
          </h3>
          <button
            type="button"
            aria-label="Mois suivant"
            onClick={() => setCursor((c) => shiftYearMonth(c.year, c.month, 1))}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="manager-line">
          <button type="button" onClick={goToday}>
            Aujourd’hui
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshTick((t) => t + 1)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Chargement du calendrier des échéances…" />
      ) : (
        <>
          <div className="jc-calendar-grid-wrap">
            <div className="jc-calendar-weekdays" aria-hidden="true">
              {WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="jc-calendar-grid" role="grid" aria-label="Jours du mois">
              {calendar.cells.map((cell) => {
                const isSelected = cell.iso === effectiveSelectedIso;
                const hasItems = cell.items.length > 0;
                const cls = [
                  'jc-calendar-cell',
                  !cell.inCurrentMonth && 'is-outside',
                  cell.isToday && 'is-today',
                  isSelected && 'is-selected',
                  hasItems && 'has-items',
                  hasItems && cell.isPast && 'is-past-due',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    className={cls}
                    aria-pressed={isSelected}
                    aria-label={`${cell.iso}, ${cell.items.length} échéance${cell.items.length > 1 ? 's' : ''}`}
                    onClick={() => setSelectedIso(cell.iso)}
                  >
                    <span className="jc-calendar-day-num">{cell.dayNumber}</span>
                    {hasItems && (
                      <div className="jc-calendar-day-stats">
                        <strong className="jc-calendar-day-count">
                          {cell.items.length} échéance{cell.items.length > 1 ? 's' : ''}
                        </strong>
                        {cell.totalValueXof > 0 && (
                          <small className="jc-calendar-day-val">
                            {formatFcfa(cell.totalValueXof)}
                          </small>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected day details */}
          <section className="jc-calendar-day-detail" aria-label="Détail de la journée sélectionnée">
            <header className="jc-calendar-detail-head">
              <div>
                <h4>{formatDayHeading(effectiveSelectedIso)}</h4>
                <p>
                  {selectedItems.length > 0
                    ? `${selectedItems.length} abonnement${selectedItems.length > 1 ? 's' : ''} à échéance · Valeur estimée : ${formatFcfa(selectedDayTotal)}`
                    : 'Aucune échéance prévue à cette date.'}
                </p>
              </div>
            </header>

            {selectedItems.length === 0 ? (
              <EmptyState
                title="Journée libre"
                description="Sélectionnez un jour marqué dans le calendrier pour voir les clients à renouveler."
              />
            ) : (
              <div className="jc-shared-members-wrap">
                <table className="jc-shared-members-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Service / formule</th>
                      <th>Statut</th>
                      <th className="is-num">Tarif estimé</th>
                      <th className="is-num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedItems.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.customerName}</strong>
                          <small>{item.phone || 'Sans numéro'}</small>
                        </td>
                        <td>{item.serviceLabel}</td>
                        <td>
                          <StatusBadge tone={toneForStatus(item.status)}>
                            {STATUS_LABELS[item.status] ?? item.status}
                          </StatusBadge>
                        </td>
                        <td className="is-num">
                          {item.estimatedPriceXof > 0 ? formatFcfa(item.estimatedPriceXof) : '—'}
                        </td>
                        <td className="is-num">
                          <button
                            type="button"
                            className="jc-shared-open-btn"
                            onClick={() => onOpenSubscription(item.id)}
                          >
                            <Eye size={13} aria-hidden="true" />
                            <span>Fiche</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
