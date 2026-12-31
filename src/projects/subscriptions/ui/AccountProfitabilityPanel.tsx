import React from 'react';
import { ArrowLeftRight, Calculator, Coins, Pencil, TrendingUp } from 'lucide-react';
import {
  PROFITABILITY_STATUS_LABELS,
  PROFITABILITY_STATUS_TONES,
  type AccountProfitability,
  type PortfolioProfitabilitySummary,
} from '../domain/accountProfitability';
import type { UnifiedEmailAccount } from '../domain/emailRegistry';
import { EmptyState, StatusBadge } from '../../../shared/ui/ManagerPrimitives';

function formatXof(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  const sign = amount < 0 ? '−' : '';
  return (
    sign +
    Math.abs(Math.round(amount))
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') +
    ' FCFA'
  );
}

function formatSignedXof(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  if (amount > 0) return '+' + formatXof(amount);
  return formatXof(amount);
}

function marginToneClass(value: number | null): string {
  if (value === null) return '';
  if (value > 0) return 'is-ok';
  if (value < 0) return 'is-danger';
  return '';
}

export function AccountProfitabilityPanel({
  profitability,
  accountsByKey,
  onEditAccount,
  onMigrateAccount,
  onOpenServiceCosts,
  onToggleExcludedMail,
}: {
  profitability: PortfolioProfitabilitySummary;
  accountsByKey: ReadonlyMap<string, UnifiedEmailAccount>;
  onEditAccount: (account: UnifiedEmailAccount) => void;
  onMigrateAccount: (account: UnifiedEmailAccount) => void;
  onOpenServiceCosts?: () => void;
  onToggleExcludedMail?: (email: string, serviceFamily: string) => void;
}) {
  if (profitability.accounts.length === 0 && profitability.byService.length === 0) {
    return (
      <EmptyState
        title="Aucune donnée de rentabilité disponible."
        description="Ajoutez des adresses e-mail avec leur coût mensuel fournisseur ou fixez un coût par service pour analyser vos marges."
      />
    );
  }

  return (
    <div className="jc-profit-board">
      <div
        className="jc-shared-kpi-strip"
        role="region"
        aria-label="Synthèse de la rentabilité mensuelle du parc"
      >
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Revenu mensuel estimé</span>
          <strong className="jc-shared-kpi-value jc-mono-num">
            {formatXof(profitability.totalMonthlyRevenueXof)}
          </strong>
          <small className="jc-shared-kpi-sub">
            {profitability.unpricedSeatCount > 0
              ? `${profitability.unpricedSeatCount} place${profitability.unpricedSeatCount > 1 ? 's' : ''} hors catalogue`
              : 'Hors offres annuelles'}
          </small>
        </div>

        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Coût mensuel parc</span>
          <strong className="jc-shared-kpi-value jc-mono-num">
            {profitability.costedAccountCount > 0
              ? formatXof(profitability.totalMonthlyCostXof)
              : 'Non saisi'}
          </strong>
          <small className="jc-shared-kpi-sub">
            {profitability.costedAccountCount} renseigné
            {profitability.costedAccountCount > 1 ? 's' : ''}
            {profitability.missingCostCount > 0
              ? ` · ${profitability.missingCostCount} sans coût`
              : ''}
          </small>
        </div>

        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Marge nette mensuelle</span>
          <strong
            className={`jc-shared-kpi-value jc-mono-num ${marginToneClass(
              profitability.totalNetMarginXof
            )}`}
          >
            {formatSignedXof(profitability.totalNetMarginXof)}
          </strong>
          <small className="jc-shared-kpi-sub">
            {profitability.globalMarginPercent !== null
              ? `${profitability.globalMarginPercent} % de marge estimée`
              : 'Renseignez les coûts fournisseurs'}
          </small>
        </div>

        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Comptes à optimiser</span>
          <strong
            className={`jc-shared-kpi-value ${
              profitability.deficitCount > 0 ? 'is-danger' : profitability.underfilledCount > 0 ? 'is-warn' : ''
            }`}
          >
            {profitability.underfilledCount}
          </strong>
          <small className="jc-shared-kpi-sub">
            {profitability.deficitCount} déficitaire{profitability.deficitCount > 1 ? 's' : ''} ·{' '}
            {profitability.profitableCount} rentable{profitability.profitableCount > 1 ? 's' : ''}
          </small>
        </div>
      </div>

      <section className="jc-profit-section" aria-label="Rentabilité par service">
        <div className="jc-profit-section-head">
          <div>
            <h3>
              <TrendingUp size={16} aria-hidden="true" />
              <span>Rentabilité par service</span>
            </h3>
            <p>
              Cumul des revenus mensuels estimés face aux coûts des comptes actifs et en réserve de chaque service.
            </p>
          </div>
          {onOpenServiceCosts && (
            <button type="button" onClick={onOpenServiceCosts}>
              <Coins size={14} aria-hidden="true" />
              <span>Coûts par service</span>
            </button>
          )}
        </div>
        <div className="jc-shared-members-wrap">
          <table className="jc-shared-members-table jc-profit-table">
            <thead>
              <tr>
                <th>Service</th>
                <th className="is-num">Comptes</th>
                <th className="is-num">Remplissage</th>
                <th className="is-num">Revenu / mois</th>
                <th className="is-num">Coût / mois</th>
                <th className="is-num">Marge nette</th>
                <th className="is-num">Taux</th>
              </tr>
            </thead>
            <tbody>
              {profitability.byService.map((row) => (
                <tr key={row.serviceFamily}>
                  <td>
                    <strong>{row.serviceFamily}</strong>
                    {(row.isDirectService ||
                      row.reserveCount > 0 ||
                      row.missingCostCount > 0 ||
                      row.billingMode === 'per_subscriber' ||
                      row.billingMode === 'per_subscriber_annual') && (
                      <small>
                        {[
                          row.isDirectService ? 'Sans mail' : '',
                          row.billingMode === 'per_subscriber_annual' &&
                          row.unitSupplierCostXof !== null &&
                          row.unitSupplierCostXof !== undefined
                            ? `${formatXof(row.unitSupplierCostXof)} / abonné / an`
                            : row.billingMode === 'per_subscriber' &&
                                row.unitSupplierCostXof !== null &&
                                row.unitSupplierCostXof !== undefined
                              ? `${formatXof(row.unitSupplierCostXof)} / abonné / mois`
                              : '',
                          row.reserveCount > 0
                            ? `${row.reserveCount} en réserve`
                            : '',
                          row.missingCostCount > 0
                            ? `${row.missingCostCount} coût manquant`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    )}
                  </td>
                  <td className="is-num jc-mono-num" data-label="Comptes">
                    {row.accountCount > 0 ? row.accountCount : 'Sans mail'}
                  </td>
                  <td className="is-num jc-mono-num" data-label="Remplissage">
                    {row.totalCapacity > 0
                      ? `${row.committedSeats}/${row.totalCapacity} (${row.occupancyPercent} %)`
                      : `${row.committedSeats} abonné${row.committedSeats > 1 ? 's' : ''}`}
                  </td>
                  <td className="is-num jc-mono-num" data-label="Revenu / mois">
                    {formatXof(row.monthlyRevenueXof)}
                  </td>
                  <td className="is-num jc-mono-num" data-label="Coût / mois">
                    {row.costedAccountCount > 0 ? formatXof(row.monthlyCostXof) : '—'}
                  </td>
                  <td
                    className={`is-num jc-mono-num jc-profit-val ${marginToneClass(row.netMarginXof)}`}
                    data-label="Marge nette"
                  >
                    {formatSignedXof(row.netMarginXof)}
                  </td>
                  <td
                    className={`is-num jc-mono-num ${marginToneClass(row.netMarginXof)}`}
                    data-label="Taux"
                  >
                    {row.marginPercent !== null ? `${row.marginPercent} %` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="jc-profit-section" aria-label="Rentabilité détaillée par adresse e-mail">
        <div className="jc-profit-section-head">
          <div>
            <h3>Détail par adresse e-mail</h3>
            <p>
              Les comptes déficitaires ou sans coût saisi apparaissent en premier pour faciliter vos arbitrages.
            </p>
          </div>
        </div>
        <div className="jc-shared-members-wrap">
          <table className="jc-shared-members-table jc-profit-table">
            <thead>
              <tr>
                <th>Adresse &amp; service</th>
                <th className="is-num">Places</th>
                <th className="is-num">Revenu/mois</th>
                <th className="is-num">Coût/mois</th>
                <th className="is-num">Marge</th>
                <th>État</th>
                <th className="is-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {profitability.accounts.map((item: AccountProfitability) => {
                const fullAccount = accountsByKey.get(item.key);
                const isExcluded = Boolean(item.excludedFromAccounting);
                return (
                  <tr
                    key={item.key}
                    className={[
                      item.profitabilityStatus === 'loss' && !isExcluded ? 'jc-profit-row-loss' : '',
                      isExcluded ? 'is-accounting-excluded' : '',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined}
                  >
                    <td>
                      <strong>{item.email}</strong>
                      <small>
                        {item.serviceFamily}
                        {isExcluded ? ' · Hors calculs (coût & revenus)' : ''}
                        {!isExcluded && item.breakEvenSeats !== null && item.breakEvenSeats > 0
                          ? ` · Seuil : ${item.breakEvenSeats} pl.`
                          : ''}
                      </small>
                    </td>
                    <td className="is-num jc-mono-num" data-label="Places">
                      {item.committedCount}/{item.capacity}
                      <small>{item.occupancyPercent} %</small>
                    </td>
                    <td className="is-num jc-mono-num" data-label="Revenu / mois">
                      {formatXof(item.monthlyRevenueXof)}
                      {item.potentialRevenueAtFullXof !== null &&
                        item.potentialRevenueAtFullXof > item.monthlyRevenueXof && (
                          <small>Max {formatXof(item.potentialRevenueAtFullXof)}</small>
                        )}
                    </td>
                    <td className="is-num jc-mono-num" data-label="Coût / mois">
                      {item.monthlyCostXof !== null ? formatXof(item.monthlyCostXof) : 'Non saisi'}
                      {item.costPerCapacitySeatXof !== null && (
                        <small>{formatXof(item.costPerCapacitySeatXof)} / pl.</small>
                      )}
                      {item.costSource === 'service' && (
                        <small className="jc-cost-source-note">tarif service</small>
                      )}
                    </td>
                    <td
                      className={`is-num jc-mono-num jc-profit-val ${marginToneClass(
                        item.netMarginXof
                      )}`}
                      data-label="Marge nette"
                    >
                      {formatSignedXof(item.netMarginXof)}
                      {item.marginPercent !== null && <small>{item.marginPercent} %</small>}
                    </td>
                    <td data-label="État">
                      <StatusBadge tone={PROFITABILITY_STATUS_TONES[item.profitabilityStatus]}>
                        {PROFITABILITY_STATUS_LABELS[item.profitabilityStatus]}
                      </StatusBadge>
                    </td>
                    <td className="is-num jc-profit-actions-cell">
                      <div className="jc-profit-row-actions">
                        {onToggleExcludedMail && (
                          <button
                            type="button"
                            className={`jc-shared-open-btn${isExcluded ? ' is-excluded-toggle' : ''}`}
                            aria-pressed={isExcluded}
                            aria-label={
                              isExcluded
                                ? `Réinclure ${item.email} dans les statistiques`
                                : `Exclure ${item.email} des statistiques`
                            }
                            onClick={() => onToggleExcludedMail(item.email, item.serviceFamily)}
                          >
                            <Calculator size={12} aria-hidden="true" />
                            <span>{isExcluded ? 'Réinclure' : 'Exclure'}</span>
                          </button>
                        )}
                        {fullAccount && (
                          <button
                            type="button"
                            className="jc-shared-open-btn"
                            aria-label={
                              item.monthlyCostXof === null
                                ? `Saisir le coût de ${item.email}`
                                : `Modifier le coût de ${item.email}`
                            }
                            onClick={() => onEditAccount(fullAccount)}
                          >
                            <Pencil size={12} aria-hidden="true" />
                            <span>{item.monthlyCostXof === null ? 'Coût' : 'Éditer'}</span>
                          </button>
                        )}
                        {fullAccount && fullAccount.members.length > 0 && (
                          <button
                            type="button"
                            className="jc-shared-open-btn"
                            aria-label={`Migrer les clients de ${item.email}`}
                            onClick={() => onMigrateAccount(fullAccount)}
                          >
                            <ArrowLeftRight size={12} aria-hidden="true" />
                            <span>Migrer</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="jc-results-hint">
        Les formules de 3 et 6 mois sont ramenées au mois. Pour les offres annuelles, la vente
        et l’achat par abonné comptent uniquement le mois du démarrage dans Statistiques.
        Les frais mensuels par compte restent déduits.
      </p>
    </div>
  );
}
