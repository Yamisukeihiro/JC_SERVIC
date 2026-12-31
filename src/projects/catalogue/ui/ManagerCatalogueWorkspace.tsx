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
import { ManagerDiscountPricing } from './ManagerDiscountPricing';
import { ManagerHistoricalOfferEditor } from './ManagerHistoricalOfferEditor';
import { ManagerOfferPublication } from './ManagerOfferPublication';
import { ManagerCatalogueAdditions } from './ManagerCatalogueAdditions';
import { FeedbackBanner } from '../../../shared/ui/ManagerPrimitives';
import { StoreSyncBar } from './StoreSyncBar';

const tabs = [
  { id: 'active', label: 'Toutes les offres' },
  { id: 'add', label: 'Ajouter une offre' },
  { id: 'discounts', label: 'Remises' },
] as const;
type CatalogueView = (typeof tabs)[number]['id'];

export function ManagerCatalogueWorkspace({
  client,
  role,
  products,
  prices,
  counts,
  onCreated,
}: {
  client: SupabaseClient;
  role: StaffRole;
  products: CatalogueProduct[];
  prices: CataloguePrice[];
  counts: CatalogueCounts;
  onCreated: () => Promise<void>;
}) {
  const [view, setView] = useState<CatalogueView>('active');
  const owner = role === 'owner';
  const [notice, setNotice] = useState('');
  const listButton = useRef<HTMLButtonElement>(null);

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

  const editOffer = (id: string) => {
    setNotice('');
    setEditingId(id);
  };

  const showCreatedOffer = async (name: string, published: boolean) => {
    await onCreated();
    setNotice(published
      ? `« ${name} » publiée sur JC Store.`
      : `« ${name} » enregistrée en brouillon dans JC Manager.`);
    setView((current) => current === 'add' ? 'active' : current);
  };

  useEffect(() => {
    if (notice && view === 'active') listButton.current?.focus();
  }, [notice, view]);

  return (
    <section className="jc-catalogue-workspace">
      <nav className="manager-tabs" aria-label="Vues du catalogue">
        {tabs
          .filter((t) => owner || t.id === 'active')
          .map((t) => (
            <button
              type="button"
              key={t.id}
              ref={t.id === 'active' ? listButton : undefined}
              aria-pressed={view === t.id}
              onClick={() => {
                setNotice('');
                setView(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
      </nav>

      {view === 'active' && (
        <>
          <FeedbackBanner tone="success" message={notice} onDismiss={() => setNotice('')} />
          <StoreSyncBar client={client} scope="catalogue" onSync={onCreated} />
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
          <ManagerCatalogue
            products={storeProducts}
            prices={storePrices}
            counts={inventory.initialCounts}
            added={inventory.added}
            addedPrices={inventory.addedPrices}
            onEdit={owner && inventory.complete ? editOffer : undefined}
          />
        </>
      )}

      {owner && view === 'discounts' && (
        <ManagerDiscountPricing client={client} onChanged={onCreated} />
      )}

      {owner && view === 'add' && (
        <ManagerCatalogueAdditions client={client} onCreated={showCreatedOffer} />
      )}

      {editingProduct && (
        <dialog
          ref={editorRef}
          className="jc-catalogue-editor"
          aria-label={'Modifier ' + editingProduct.name}
          onClose={(event) => {
            // Une confirmation imbriquée peut aussi se fermer.
            if (event.target === event.currentTarget) setEditingId(null);
          }}
        >
          <div className="jc-catalogue-editor-head">
            <h2>{editingProduct.name}</h2>
            <button type="button" onClick={() => editorRef.current?.close()}>
              Fermer la fiche
            </button>
          </div>
          {editingProduct.id.startsWith('manager-') ? (
            <ManagerOfferPublication
              key={editingProduct.id}
              client={client}
              product={editingProduct}
              prices={inventory.addedPrices.filter((p) => p.product_id === editingProduct.id)}
              onChanged={onCreated}
            />
          ) : (
            <ManagerHistoricalOfferEditor
              key={editingProduct.id}
              client={client}
              offerId={editingProduct.id}
              onChanged={onCreated}
            />
          )}
        </dialog>
      )}
    </section>
  );
}
