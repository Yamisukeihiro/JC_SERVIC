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
import { ManagerDiscountPricing } from './ManagerDiscountPricing';
import { ManagerHistoricalOfferEditor } from './ManagerHistoricalOfferEditor';
import { ManagerCatalogueAdditions } from './ManagerCatalogueAdditions';
import { ManagerPromotions } from './ManagerPromotions';
import { StoreSyncBar } from './StoreSyncBar';

type CatalogueView = 'active' | 'discounts' | 'add' | 'historical' | 'promotions';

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
    { id: 'discounts', label: 'Remises 3 & 6 mois' },
    { id: 'historical', label: 'Modifier les offres initiales' },
    { id: 'add', label: 'Ajouter une offre' },
    { id: 'promotions', label: 'Campagnes promo' },
  ];

  return (
    <section className="jc-catalogue-workspace">
      <StoreSyncBar client={client} scope="catalogue" onSync={onCreated} />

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

      <div
        className="manager-catalogue-summary"
        role="group"
        aria-label="Totaux du catalogue"
        aria-live="polite"
      >
        <article>
          <span>Offres au total</span>
          <strong>{counts.products ?? '—'}</strong>
        </article>
        <article>
          <span>Tarifs au total</span>
          <strong>{counts.prices ?? '—'}</strong>
        </article>
        <article>
          <span>Ajouts publiés</span>
          <strong>{inventory.published ?? '—'}</strong>
        </article>
        <article>
          <span>Ajouts non publiés</span>
          <strong>{inventory.unpublished ?? '—'}</strong>
        </article>
      </div>

      {view === 'active' && (
        <ManagerCatalogue
          products={storeProducts}
          prices={storePrices}
          counts={inventory.initialCounts}
          added={inventory.added}
          addedPrices={inventory.addedPrices}
        />
      )}

      {owner && view === 'discounts' && (
        <ManagerDiscountPricing client={client} onChanged={onCreated} />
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
    </section>
  );
}
