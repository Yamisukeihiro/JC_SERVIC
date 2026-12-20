import React, { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StaffRole } from '../../../manager/dashboard';
import type {
  CatalogueProduct,
  CataloguePrice,
  CatalogueCounts,
} from '../domain/catalogueReconciliation';
import { catalogueInventory } from '../domain/historicalCatalogue';
import { ManagerCatalogue } from './ManagerCatalogue';
import { ManagerPriceDrafts } from './ManagerPriceDrafts';
import { ManagerGroupedPriceDrafts } from './ManagerGroupedPriceDrafts';
import { ManagerHistoricalOfferEditor } from './ManagerHistoricalOfferEditor';
import { ManagerCatalogueAdditions } from './ManagerCatalogueAdditions';
import { ManagerPromotions } from './ManagerPromotions';
import { ManagerCatalogueCandidates } from './ManagerCatalogueCandidates';

type CatalogueView = 'active' | 'add' | 'historical' | 'promotions' | 'advanced';

export function ManagerCatalogueWorkspace({
  client,
  role,
  products,
  prices,
  counts,
  onCreated,
  onOpenPromotions,
}: {
  client: SupabaseClient;
  role: StaffRole;
  products: CatalogueProduct[];
  prices: CataloguePrice[];
  counts: CatalogueCounts;
  onCreated: () => Promise<void>;
  onOpenPromotions?: () => void;
}) {
  const [view, setView] = useState<CatalogueView>('active');
  const owner = role === 'owner';

  const inventory = catalogueInventory(products, prices, counts);
  const { initialProducts: storeProducts, initialPrices: storePrices } = inventory;

  const tabs: { id: CatalogueView; label: string }[] = [
    { id: 'active', label: 'Toutes les offres' },
    { id: 'add', label: 'Ajouter une offre' },
    { id: 'historical', label: 'Modifier les offres initiales' },
    { id: 'promotions', label: 'Campagnes promo' },
    { id: 'advanced', label: 'Brouillons et archives' },
  ];

  return (
    <section className="jc-catalogue-workspace">
      <nav className="manager-tabs" aria-label="Vues du catalogue">
        {tabs
          .filter((t) => owner || t.id === 'active')
          .map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={view === t.id}
              onClick={() => {
                if (t.id === 'promotions' && onOpenPromotions) {
                  onOpenPromotions();
                  return;
                }
                setView(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
      </nav>

      {view !== 'advanced' && (
        <div className="manager-catalogue-summary" role="group" aria-label="Totaux du catalogue" aria-live="polite">
          <article><span>Offres au total</span><strong>{counts.products ?? '—'}</strong></article>
          <article><span>Tarifs au total</span><strong>{counts.prices ?? '—'}</strong></article>
          <article><span>Ajouts publiés</span><strong>{inventory.published ?? '—'}</strong></article>
          <article><span>Ajouts non publiés</span><strong>{inventory.unpublished ?? '—'}</strong></article>
        </div>
      )}

      {view === 'active' && (
        <ManagerCatalogue
          products={storeProducts}
          prices={storePrices}
          counts={inventory.initialCounts}
          added={inventory.added}
          addedPrices={inventory.addedPrices}
        />
      )}

      {owner && view === 'add' && (
        <ManagerCatalogueAdditions
          client={client}
          products={products}
          prices={prices}
          onCreated={onCreated}
        />
      )}

      {owner && view === 'historical' && (
        <ManagerHistoricalOfferEditor client={client} onChanged={onCreated} />
      )}

      {owner && view === 'promotions' && (
        <ManagerPromotions client={client} products={products} prices={prices} />
      )}

      {owner && view === 'advanced' && (
        <section className="manager-panel jc-catalogue-advanced" aria-label="Outils avancés et archives tarifaires">
          <div className="jc-sub-panel-head">
            <div>
              <h3>Brouillons et archives des offres initiales</h3>
              <p className="manager-footnote">
                Ces outils permettent de comparer des prix sans les publier. Pour modifier le prix
                en boutique, utilisez « Modifier les offres initiales ».
              </p>
            </div>
          </div>

          <details className="jc-advanced-disclosure">
            <summary>Préparer des tarifs en privé</summary>
            <div className="jc-advanced-disclosure-body">
              <ManagerGroupedPriceDrafts client={client} products={storeProducts} />
              <details className="jc-advanced-disclosure is-nested">
                <summary>Historique et édition individuelle par formule</summary>
                <div className="jc-advanced-disclosure-body">
                  <ManagerPriceDrafts
                    client={client}
                    products={storeProducts}
                    prices={storePrices}
                  />
                </div>
              </details>
            </div>
          </details>

          <details className="jc-advanced-disclosure">
            <summary>Comparer, archiver ou exporter une version privée</summary>
            <div className="jc-advanced-disclosure-body">
              <ManagerCatalogueCandidates client={client} />
            </div>
          </details>
        </section>
      )}
    </section>
  );
}
