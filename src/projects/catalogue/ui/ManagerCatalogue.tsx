import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import {
  PUBLIC_CATALOGUE_PATH,
  verifyPublicCatalogue,
} from '../../../domain/publicCatalogue';
import { formatFCFA } from '../../../data/services';
import {
  reconcileCatalogue,
  type CatalogueProduct,
  type CataloguePrice,
  type CatalogueCounts,
} from '../domain/catalogueReconciliation';
import {
  EmptyState,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';

type Filter =
  | 'all'
  | 'differences'
  | 'pending'
  | 'available'
  | 'unavailable'
  | 'unknown';

const labels: Record<string, string> = {
  unknown: 'À confirmer',
  available: 'Disponible',
  unavailable: 'Indisponible',
};

export function ManagerCatalogue({
  products,
  prices,
  counts,
}: {
  products: CatalogueProduct[];
  prices: CataloguePrice[];
  counts: CatalogueCounts;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [version, setVersion] = useState<{
    state: 'loading' | 'failed' | 'verified';
    hash?: string;
  }>({ state: 'loading' });
  const [retryVersion, setRetryVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setVersion({ state: 'loading' });
    void (async () => {
      try {
        const response = await fetch(PUBLIC_CATALOGUE_PATH, {
          cache: 'no-store',
          credentials: 'same-origin',
          redirect: 'error',
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const raw = await response.text();
        if (raw.length > 128000) throw Error();
        const snapshot = await verifyPublicCatalogue(JSON.parse(raw));
        if (active) setVersion({ state: 'verified', hash: snapshot.version });
      } catch {
        if (active) setVersion({ state: 'failed' });
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [retryVersion]);

  const report = useMemo(
    () => reconcileCatalogue(products, prices, counts),
    [products, prices, counts]
  );

  const rows = report.rows.filter(
    (r) =>
      [r.name, r.id, r.category]
        .join(' ')
        .toLocaleLowerCase('fr')
        .includes(query.trim().toLocaleLowerCase('fr')) &&
      (filter === 'all' ||
        (filter === 'differences'
          ? r.differences.length > 0
          : filter === 'pending'
            ? !r.reviewApproved
            : r.product?.availability === filter))
  );

  return (
    <section
      className="manager-catalogue"
      aria-labelledby="manager-catalogue-title"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3 id="manager-catalogue-title">Contrôle du catalogue actif</h3>
          <p className="manager-footnote">
            Lecture seule. Les 26 offres historiques et leurs 66 tarifs affichés en
            boutique sont comparés en continu aux données Supabase.
          </p>
        </div>
        <StatusBadge tone={report.parity ? 'ok' : 'warn'}>
          {report.parity
            ? 'Concordant'
            : !report.complete
              ? 'Contrôle incomplet'
              : 'Écarts détectés'}
        </StatusBadge>
      </div>

      <div className="manager-catalogue-summary">
        <article>
          <span>Références en base</span>
          <strong>
            {report.observedProducts ?? '—'} / {report.expectedProducts}
          </strong>
        </article>
        <article>
          <span>Tarifs en base</span>
          <strong>
            {report.observedPrices ?? '—'} / {report.expectedPrices}
          </strong>
        </article>
        <article>
          <span>Tarifs concordants</span>
          <strong>
            {report.matchedPrices} / {report.expectedPrices}
          </strong>
        </article>
        <article>
          <span>Revues commerciales validées</span>
          <strong>
            {report.approvedCount} / {report.expectedProducts}
          </strong>
        </article>
      </div>

      <p
        role="status"
        className={
          'manager-catalogue-state ' +
          (report.parity ? 'is-match' : 'is-review')
        }
      >
        {report.parity
          ? 'Catalogue et tarifs concordants'
          : !report.complete
            ? 'Contrôle incomplet : résultat non certifiable'
            : 'Écarts détectés : synchronisation non validée'}
        .
      </p>

      {(!report.complete ||
        report.extraProducts.length > 0 ||
        report.extraPrices.length > 0 ||
        report.duplicateProducts > 0 ||
        report.duplicatePrices > 0) && (
        <p className="manager-footnote">
          Références supplémentaires : {report.extraProducts.length} · Formules
          supplémentaires : {report.extraPrices.length} · Doublons :{' '}
          {report.duplicateProducts + report.duplicatePrices}. Les résultats
          incomplets ne doivent pas être publiés.
        </p>
      )}

      <div className="manager-panel jc-store-version-card">
        <div className="jc-sub-panel-head">
          <div>
            <h4>
              <ShieldCheck size={15} aria-hidden="true" /> Version du Store déployé
            </h4>
            <p role="status" className="jc-store-version-status">
              {version.state === 'loading'
                ? 'Vérification de l’instantané Store…'
                : version.state === 'failed'
                  ? 'Version Store non certifiée : fichier absent, inaccessible ou différent.'
                  : 'Instantané Store vérifié : ' + version.hash?.slice(0, 12)}
            </p>
            <p className="manager-footnote">
              {version.state === 'verified' && report.parity
                ? 'Les tarifs de cette compilation, du Store et de la base concordent.'
                : 'Concordance complète non attestée.'}{' '}
              Contrôle en lecture seule, sans autorisation de publication.
            </p>
          </div>
          <button
            type="button"
            disabled={version.state === 'loading'}
            onClick={() => setRetryVersion((n) => n + 1)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Vérifier la version Store
          </button>
        </div>
      </div>

      <div className="manager-catalogue-filters manager-form">
        <label>
          Rechercher une référence
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Netflix, Canva, ChatGPT…"
          />
        </label>
        <label>
          Filtrer les références
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            <option value="all">Toutes</option>
            <option value="differences">Écarts de catalogue</option>
            <option value="pending">Revue commerciale en attente</option>
            <option value="available">Disponibles</option>
            <option value="unavailable">Indisponibles</option>
            <option value="unknown">Disponibilité à confirmer</option>
          </select>
        </label>
      </div>

      <p className="manager-footnote">{rows.length} référence(s) affichée(s).</p>

      {rows.length === 0 ? (
        <EmptyState
          title="Aucune référence ne correspond aux filtres"
          description="Modifiez votre recherche ou réinitialisez le filtre pour afficher les 26 offres."
        />
      ) : (
        <div className="manager-list">
          {rows.map((r) => (
            <details className="manager-catalogue-detail" key={r.id}>
              <summary>
                <span>
                  <strong>{r.name}</strong>
                  <small>
                    {r.id} · {r.reviewLabel}
                  </small>
                </span>
                <span className="jc-catalogue-summary-right">
                  <strong>{formatFCFA(r.basePrice)}</strong>
                  <small>
                    {r.product
                      ? labels[r.product.availability] ?? 'État inconnu'
                      : 'Absente de la base'}{' '}
                    · {r.product?.active === false ? 'Désactivée' : 'Lecture seule'}
                  </small>
                </span>
              </summary>
              {r.differences.length > 0 && (
                <ul className="manager-catalogue-differences">
                  {r.differences.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
              <div className="manager-catalogue-table">
                <table>
                  <thead>
                    <tr>
                      <th>Formule</th>
                      <th className="jc-num">Boutique</th>
                      <th className="jc-num">Base</th>
                      <th>Contrôle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.formulas.map((o) => (
                      <tr key={o.duration}>
                        <td>{o.duration}</td>
                        <td className="jc-num">{formatFCFA(o.expectedPrice)}</td>
                        <td className="jc-num">
                          {o.actual ? formatFCFA(o.actual.unit_price) : 'Absente'}
                        </td>
                        <td>
                          <StatusBadge tone={o.matches ? 'ok' : 'warn'}>
                            {o.matches ? 'Concordant' : 'Écart'}
                            {o.actual?.active === false ? ' · Inactif' : ''}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
      )}

      {report.extraProducts.length > 0 && (
        <div className="jc-catalogue-extras">
          <h4>Références hors catalogue</h4>
          {report.extraProducts.map((p) => (
            <p key={p.id}>
              {p.id} — {p.name}
            </p>
          ))}
        </div>
      )}
      {report.extraPrices.length > 0 && (
        <div className="jc-catalogue-extras">
          <h4>Formules hors catalogue</h4>
          {report.extraPrices.map((p, i) => (
            <p key={i}>
              {p.product_id} — {p.duration} — {formatFCFA(p.unit_price)}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
