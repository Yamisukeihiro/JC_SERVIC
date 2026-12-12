import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Calculator, Download } from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import { validPeriod } from '../domain/finance';
import {
  parseProfitReport,
  buildProfitCsv,
  type ProfitReport,
} from '../domain/profitability';
import {
  financePeriodRange,
  type FinancePreset,
} from '../../manager/domain/phase4Helpers';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';

const money = (v: number | null) =>
  v === null ? 'Non confirmée' : formatFCFA(v);

const PRESETS: { id: FinancePreset; label: string }[] = [
  { id: 'month', label: 'Ce mois' },
  { id: '30d', label: '30 jours' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Année' },
];

export function ManagerProfitability({
  client,
  onDenied,
}: {
  client: SupabaseClient;
  onDenied: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');

  const alive = useRef(true);
  const lock = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const applyPreset = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    setFrom(range.from);
    setTo(range.to);
    setReport(null);
    setMessage('');
  };

  const isPresetActive = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    return range.from === from && range.to === to;
  };

  const read = async (download = false) => {
    if (lock.current || !validPeriod(from, to, today)) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setReport(null);
    try {
      const before = await client.rpc('jc_my_role');
      if (before.error || before.data !== 'owner') {
        if (alive.current) onDenied();
        return;
      }
      const q = await client.rpc('jc_profitability_report', {
        p_from: from,
        p_to: to,
      });
      if (q.error) throw Error();
      const next = parseProfitReport(q.data, from, to);
      const after = await client.rpc('jc_my_role');
      if (after.error || after.data !== 'owner') {
        if (alive.current) onDenied();
        return;
      }
      if (!alive.current) return;
      setReport(next);
      if (download) {
        const file = buildProfitCsv(next);
        const url = URL.createObjectURL(
          new Blob([file.content], { type: 'text/csv;charset=utf-8' })
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = file.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessageTone('success');
        setMessage('CSV privé préparé sur cet appareil.');
      }
    } catch {
      if (alive.current) {
        setMessageTone('error');
        setMessage(
          'Rapport indisponible. Vérifiez la migration, réduisez la période ou actualisez.'
        );
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  return (
    <section
      className="manager-panel jc-finance-profit"
      aria-label="Rapport de rentabilité"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h2>Rentabilité par produit</h2>
          <p className="manager-footnote">
            Commandes créées pendant la période UTC et livrées au moment du
            rapport. Les coûts sont évalués à la date de lecture, pas à la
            clôture historique. Maximum 3 000 lignes de vente, 366 jours. Les
            marges excluent les charges indirectes et les impôts.
          </p>
        </div>
      </div>

      <div className="jc-period-presets" role="group" aria-label="Périodes rapides de rentabilité">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={isPresetActive(p.id)}
            disabled={busy}
            onClick={() => applyPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="manager-filterbar">
        <label>
          Du (rentabilité)
          <input
            type="date"
            value={from}
            max={to}
            disabled={busy}
            onChange={(e) => {
              setFrom(e.target.value);
              setReport(null);
              setMessage('');
            }}
          />
        </label>
        <label>
          Au (rentabilité)
          <input
            type="date"
            value={to}
            min={from}
            max={today}
            disabled={busy}
            onChange={(e) => {
              setTo(e.target.value);
              setReport(null);
              setMessage('');
            }}
          />
        </label>
        <button
          type="button"
          className="jc-v2-primary"
          disabled={busy || !validPeriod(from, to, today)}
          onClick={() => void read()}
        >
          <Calculator size={15} aria-hidden="true" />
          Calculer la rentabilité
        </button>
        <button
          type="button"
          disabled={busy || !report}
          onClick={() => void read(true)}
        >
          <Download size={14} aria-hidden="true" />
          Exporter la rentabilité CSV
        </button>
      </div>

      {busy && <LoadingState label="Calcul du rapport de rentabilité…" rows={3} />}

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      {report && (
        <>
          <div className="manager-grid">
            <article className="manager-card">
              <p>Ventes livrées</p>
              <strong>{formatFCFA(report.revenue)}</strong>
            </article>
            <article className="manager-card">
              <p>Couverture des coûts</p>
              <strong>
                {report.coveredLines} / {report.lines}
              </strong>
            </article>
            <article className="manager-card jc-kpi-accent-ok">
              <p>Marge sur ventes couvertes</p>
              <strong>{money(report.coveredMargin)}</strong>
            </article>
            <article className="manager-card">
              <p>Marge totale confirmée</p>
              <strong>{money(report.grossMargin)}</strong>
            </article>
          </div>

          {report.lines > report.coveredLines && (
            <FeedbackBanner
              tone="warning"
              message={`Marge totale non certifiable : ${report.lines - report.coveredLines} ligne(s) sans coûts complets confirmés.`}
            />
          )}

          {!report.lines ? (
            <EmptyState
              title="Aucune ligne livrée dans cette cohorte"
              description="Essayez d’élargir la période ou sélectionnez un autre intervalle."
            />
          ) : (
            <div className="manager-catalogue-table">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Couverture</th>
                    <th className="jc-num">Ventes</th>
                    <th className="jc-num">Ventes couvertes</th>
                    <th className="jc-num">Coûts confirmés</th>
                    <th className="jc-num">Marge couverte</th>
                    <th className="jc-num">Marge totale</th>
                  </tr>
                </thead>
                <tbody>
                  {report.products.map((p) => (
                    <tr key={p.productId}>
                      <td>
                        <strong>{p.productName}</strong>
                      </td>
                      <td>
                        <StatusBadge
                          tone={p.coveredLines === p.lines ? 'ok' : 'warn'}
                        >
                          {p.coveredLines}/{p.lines}
                        </StatusBadge>
                      </td>
                      <td className="jc-num">{formatFCFA(p.revenue)}</td>
                      <td className="jc-num">{formatFCFA(p.coveredRevenue)}</td>
                      <td className="jc-num">{formatFCFA(p.coveredCost)}</td>
                      <td className="jc-num">{money(p.coveredMargin)}</td>
                      <td className="jc-num">
                        <strong>{money(p.grossMargin)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="manager-footnote">
            La marge sur ventes couvertes ne porte que sur les lignes attestées.
            Le CSV effectue un nouveau calcul au moment de l’export. Aucun
            bénéfice comptable ni solde bancaire n’est déduit.
          </p>
        </>
      )}
    </section>
  );
}
