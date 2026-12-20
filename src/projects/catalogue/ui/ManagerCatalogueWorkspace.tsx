import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StaffRole } from '../../../manager/dashboard';
import type {
  CatalogueProduct,
  CataloguePrice,
  CatalogueCounts,
} from '../domain/catalogueReconciliation';
import { ManagerCatalogue } from './ManagerCatalogue';
import { ManagerPriceDrafts } from './ManagerPriceDrafts';
import { ManagerGroupedPriceDrafts } from './ManagerGroupedPriceDrafts';
import { ManagerHistoricalOfferEditor } from './ManagerHistoricalOfferEditor';
import { ManagerOfferPublication } from './ManagerOfferPublication';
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDialogElement>(null);
  const editingProduct = products.find(p => p.id === editingId);
  useEffect(() => {
    const dialog = editorRef.current;
    if (editingProduct && dialog && !dialog.open) dialog.showModal();
  }, [editingProduct]);
  const [query, setQuery] = useState('');
  const visibleProducts = products.filter(p => `${p.name} ${p.category}`.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));

  const storeProducts = products.filter((p) => !p.id.startsWith('manager-'));
  const storePrices = prices.filter((p) => !p.product_id.startsWith('manager-'));
  const storeCounts = {
    products:
      counts.products === null
        ? null
        : counts.products - (products.length - storeProducts.length),
    prices:
      counts.prices === null
        ? null
        : counts.prices - (prices.length - storePrices.length),
  };

  const managerAddedCount = products.length - storeProducts.length;

  const tabs: { id: CatalogueView; label: string }[] = [
    { id: 'active', label: `Catalogue (${products.length})` },
    {
      id: 'add',
      label:
        managerAddedCount > 0
          ? `Ajouter une offre (${managerAddedCount})`
          : 'Ajouter une offre',
    },
    { id: 'historical', label: `Offres historiques (${storeProducts.length})` },
    { id: 'promotions', label: 'Campagnes promo' },
    { id: 'advanced', label: 'Outils avancés & Archives' },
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

      {view === 'active' && (
        <>
          <section className="manager-panel" aria-label="Catalogue complet">
            <h3>Catalogue complet</h3>
            <p className="manager-footnote">{products.length} références chargées · {products.filter(p => p.active && p.availability === 'available').length} actives et disponibles en base</p>
            <label>Rechercher une offre<input value={query} onChange={e => setQuery(e.target.value)} /></label>
            {visibleProducts.length === 0 && <p role="status">Aucune offre trouvée.</p>}
            <div className="manager-list">
              {visibleProducts.map(p => (
                <article key={p.id} className="jc-offer-added-card">
                  <strong>{p.name}</strong>
                  <p className="manager-footnote">{p.category} · {prices.filter(q => q.product_id === p.id).length} formule(s)</p>
                  {owner && <button type="button" onClick={() => setEditingId(p.id)}>{editingId === p.id ? 'Fermer la fiche' : 'Modifier la fiche'}</button>}
                </article>
              ))}
            </div>
          </section>

        </>
      )}

      {owner && editingProduct && (
        <dialog ref={editorRef} aria-label={'Modifier ' + editingProduct.name}
          onClose={() => setEditingId(null)}
          className="jc-responsive-offer-editor">
          <style>{`
            .jc-responsive-offer-editor { position: fixed; inset: 0 0 0 auto; margin: 0; width: min(560px, 100vw); max-width: 100vw; height: 100dvh; max-height: 100dvh; box-sizing: border-box; overflow: auto; padding: 20px; border: 0; background: Canvas; color: CanvasText; }
            .jc-responsive-offer-editor::backdrop { background: rgba(0,0,0,.35); }
            @media (max-width: 767px) { .jc-responsive-offer-editor { width: 100vw; padding: 16px; } }
          `}</style>
          <div className="jc-sub-panel-head">
            <h3>Modifier {editingProduct.name}</h3>
            <button type="button" onClick={() => editorRef.current?.close()}>Fermer la fiche</button>
          </div>
          {editingProduct.id.startsWith('manager-') ?
            <ManagerOfferPublication key={editingProduct.id} client={client} product={editingProduct} onChanged={onCreated} /> :
            <ManagerHistoricalOfferEditor key={editingProduct.id} client={client} onChanged={onCreated} initialId={editingProduct.id} />}
        </dialog>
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
              <h3>Outils avancés &amp; Archives du catalogue</h3>
              <p className="manager-footnote">
                Workflows tarifaires historiques (brouillons privés et versions candidates immuables).
                Pour modifier une offre ou ajouter un service, utilisez le catalogue principal.
              </p>
            </div>
          </div>

          <details>
            <summary>Contrôle des références historiques</summary>
            <ManagerCatalogue products={storeProducts} prices={storePrices} counts={storeCounts} />
          </details>

          <details className="jc-advanced-disclosure" open>
            <summary>Ancien workflow tarifaire (brouillons groupés et individuels)</summary>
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
            <summary>Anciennes versions privées (instantanés candidats et export JSON)</summary>
            <div className="jc-advanced-disclosure-body">
              <ManagerCatalogueCandidates client={client} />
            </div>
          </details>
        </section>
      )}
    </section>
  );
}
