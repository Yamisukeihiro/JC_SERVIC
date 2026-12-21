import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StaffRole } from '../../../manager/dashboard';
import type {
  CatalogueProduct,
  CataloguePrice,
  CatalogueCounts,
} from '../domain/catalogueReconciliation';
import { catalogueInventory } from '../domain/historicalCatalogue';
import { ManagerCatalogue } from './ManagerCatalogue';
import { ManagerHistoricalOfferEditor } from './ManagerHistoricalOfferEditor';
import { ManagerOfferPublication } from './ManagerOfferPublication';
import { ManagerCatalogueAdditions } from './ManagerCatalogueAdditions';
import { ManagerPromotions } from './ManagerPromotions';

type CatalogueView = 'active' | 'add' | 'promotions';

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
  const [savedNotice, setSavedNotice] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDialogElement>(null);
  const editingProduct = owner ? products.find(p => p.id === editingId) : undefined;
  const selectedId = editingProduct?.id;
  useEffect(() => {
    const dialog = editorRef.current;
    if (selectedId && dialog && !dialog.open) dialog.showModal();
  }, [selectedId]);

  const inventory = catalogueInventory(products, prices, counts);
  const { initialProducts: storeProducts, initialPrices: storePrices } = inventory;

  const tabs: { id: CatalogueView; label: string }[] = [
    { id: 'active', label: 'Toutes les offres' },
    { id: 'add', label: 'Ajouter une offre' },
    ...(!onOpenPromotions ? [{ id: 'promotions' as const, label: 'Campagnes promo' }] : []),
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
                setSavedNotice(false);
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
          <strong>{inventory.visiblePrices ?? '—'}</strong>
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

      {savedNotice && <p role="status" className="manager-catalogue-state is-match">Offre enregistrée. Retrouvez-la dans le catalogue.</p>}

      {view === 'active' && (
        <ManagerCatalogue
          products={storeProducts}
          prices={storePrices}
          counts={inventory.initialCounts}
          added={inventory.added}
          addedPrices={inventory.addedPrices}
          onEdit={owner ? setEditingId : undefined}
        />
      )}

      {owner && view === 'add' && (
        <ManagerCatalogueAdditions
          client={client}
          onCreated={async () => { await onCreated(); setSavedNotice(true); setView('active'); }}
        />
      )}

      {editingProduct && (
        <dialog ref={editorRef} className="jc-catalogue-editor" aria-label={'Modifier ' + editingProduct.name}
          onClose={event => {
            // La confirmation imbriquée se ferme aussi lors d’une annulation.
            if (event.target === event.currentTarget) setEditingId(null);
          }}>
          <div className="jc-catalogue-editor-head">
            <h2>{editingProduct.name}</h2>
            <button type="button" onClick={() => editorRef.current?.close()}>Fermer la fiche</button>
          </div>
          {editingProduct.id.startsWith('manager-') ? (
            <ManagerOfferPublication key={editingProduct.id} client={client}
              product={editingProduct} prices={inventory.addedPrices.filter(p => p.product_id === editingProduct.id)} onChanged={onCreated} />
          ) : (
            <ManagerHistoricalOfferEditor key={editingProduct.id} client={client}
              initialId={editingProduct.id} onChanged={onCreated} />
          )}
        </dialog>
      )}

      {owner && view === 'promotions' && (
        <ManagerPromotions client={client} products={products} prices={prices} />
      )}
    </section>
  );
}
