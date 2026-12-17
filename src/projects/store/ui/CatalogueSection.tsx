import { whatsappOnly } from '../../../domain/catalogue';
import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  Plus,
  Ellipsis,
  X,
  ArrowRight,
  ArrowUpRight,
  SlidersHorizontal,
  Grid2X2,
  Play,
  Headphones,
  Sparkles,
  PenTool,
  Package,
  Cloud,
  GraduationCap,
  Laptop,
  Layers,
  Heart,
  Scale,
  Clock,

} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { promotionFor } from '../../../domain/catalogue';
import { formatFCFA } from '../../../data/services';
import { CATEGORIES, type SortOrder } from '../../../domain/catalogueSearch';
import {
  activePromotionsSummary,
  browseStore,
  comparablePrices,
  complementaryServices,
  defaultFilters,
  collectionList,
  durationFilters,
  familyOf,
  readIdList,
  rememberId,
  type StoreFilters,
  type DurationFilter,
} from '../../../domain/storeCatalogue';
import { readStorage, writeStorage } from '../../../domain/storage';
import type { ServiceCategory } from '../../../types';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { CompareCatalogue } from './CompareCatalogue';
import {trackStoreEvent} from '../domain/analytics';

import type { Service } from '../../../types';
import { MobileOffer, useMobileStore } from './HeroSection';
import { lockDialogScroll } from '../../../domain/dialogScroll';

const budgetOptions = [2000, 2500, 3000, 5000, 10000, 15000, 25000, 50000, 70000];
const icons = {
  all: Grid2X2,
  ai: Sparkles,
  design: PenTool,
  streaming: Play,
  music: Headphones,
  accessories: Package,
  storage: Cloud,
  training: GraduationCap,
  office: Laptop,
  packs: Layers,
  other: Package,
};

const collectionIcons = {
  entertainment: Play,
  creators: PenTool,
  students: GraduationCap,
  professional: Sparkles,
};

const order: ServiceCategory[] = [
  'all',
  'streaming',
  'music',
  'ai',
  'design',
  'accessories',
  'storage',
  'office',
  'training',
  'packs',
  'other',
];

const groups = order.map((id) => CATEGORIES.find((c) => c.id === id)!).filter(Boolean);

const QUICK_SEARCH_TERMS = ['Netflix', 'ChatGPT', 'Canva', 'Spotify', 'AirPods'] as const;

export function QuickAdd({ service, duration, className }: {
  service: Service;
  duration: string;
  className: string;
}) {
  const { cart, addToCart, isCartOpen, setIsCartOpen, catalogueCanOrder } = useApp();
  if (whatsappOnly(service)) return null;
  const inCart = cart.some(item => item.service.id === service.id && item.selectedDuration === duration);
  const label = duration.replace(/ \((?:365 jours|Remise|-\d+%)\)$/, '');
  return (
    <button
      type="button"
      className={'store-quick-add ' + className}
      aria-label={(inCart ? 'Voir dans le panier ' : 'Ajouter au panier ') + service.name + ' (' + duration + ')'}
      title={(inCart ? 'Voir dans le panier' : 'Ajouter au panier') + ' (' + duration + ')'}
      disabled={!catalogueCanOrder || isCartOpen || service.availability === 'unavailable'}
      onClick={() => {
        if (!inCart) addToCart(service, duration, true);
        setIsCartOpen(true);
      }}
    >
      {!inCart && <Plus size={15} aria-hidden />}
      {inCart ? 'Voir au panier' : 'Ajouter'} · {label}
    </button>
  );
}

export const CatalogueSection: React.FC = () => {
  const {
    setSelectedServiceModal,
    selectedServiceModal,

    showToast,
    catalogue,
    catalogueStatus,
    catalogueCanOrder,
  } = useApp();
  const allowed = useMemo(() => [...new Set(catalogue.map((s) => familyOf(s).id))], [catalogue]);
  const [filter, setFilter] = useState<StoreFilters>(defaultFilters);
  const hasPromotions = useMemo(() => activePromotionsSummary(catalogue).length > 0, [catalogue]);
  useEffect(() => {
    if (!hasPromotions && filter.promotionsOnly) {
      setFilter(old => ({ ...old, promotionsOnly: false }));
    }
  }, [hasPromotions, filter.promotionsOnly]);
  const [limit, setLimit] = useState(() => new URLSearchParams(window.location.search).get('catalogue') === 'tout' ? Number.POSITIVE_INFINITY : 8);
  const [filters, setFilters] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const [favorites, setFavorites] = useState(() => readIdList(readStorage('jc_favorites'), allowed));
  const [recent, setRecent] = useState(() => readIdList(readStorage('jc_recent'), allowed, 6));
  const [compare, setCompare] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    writeStorage('jc_favorites', JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    writeStorage('jc_recent', JSON.stringify(recent));
  }, [recent]);

  useEffect(() => {
    if (selectedServiceModal) {
      setRecent((old) => rememberId(old, familyOf(selectedServiceModal).id));
    }
  }, [selectedServiceModal]);

  const update = (patch: Partial<StoreFilters>) => {
    setFilter((old) => ({ ...old, ...patch }));
    setLimit(8);
  };

  const selectCategory = (category: ServiceCategory) => {
    trackStoreEvent('view_catalogue',{category});
    update({
      category,
      collection: 'all',
      query: '',
      favoritesOnly: false,
      budget: null,
      duration: 'all',
    });
    setFilters(false);
  };

  useEffect(() => {
    const categoryHandler = (e: Event) => {
      const category = (e as CustomEvent).detail;
      if (groups.some((c) => c.id === category)) {
        selectCategory(category);
        update({ promotionsOnly: false });
      }
    };
    const budgetHandler = (e: Event) => {
      const budget = (e as CustomEvent).detail;
      if (typeof budget === 'number') {
        update({
          category: 'all',
          collection: 'all',
          query: '',
          favoritesOnly: false,
          promotionsOnly: false,
          duration: 'all',
          budget,
        });
        setFilters(false);
      }
    };
    const promosHandler = () => {
      update({
        category: 'all',
        collection: 'all',
        query: '',
        favoritesOnly: false,
        budget: null,
        duration: 'all',
        promotionsOnly: true,
      });
      setFilters(false);
    };
    const catalogueHandler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const fromHome = detail?.source === 'hero';
      const query = fromHome && typeof detail.query === 'string' ? detail.query : '';
      trackStoreEvent('view_catalogue',{source:fromHome ? 'hero' : 'navigation'});
      setFilter({ ...defaultFilters, query });
      setLimit(8);
      setFilters(fromHome && detail.filters === true);
      setSuggest(false);
    };
    window.addEventListener('jc:catalogue', catalogueHandler);
    window.addEventListener('jc:category', categoryHandler);
    window.addEventListener('jc:budget', budgetHandler);
    window.addEventListener('jc:promotions', promosHandler);
    return () => {
      window.removeEventListener('jc:catalogue', catalogueHandler);
      window.removeEventListener('jc:category', categoryHandler);
      window.removeEventListener('jc:budget', budgetHandler);
      window.removeEventListener('jc:promotions', promosHandler);
    };
  }, []);

  const results = useMemo(
    () => browseStore(catalogue, { ...filter, favorites }),
    [filter, favorites, catalogue]
  );

  const suggestions = useMemo(
    () =>
      filter.query.trim()
        ? browseStore(catalogue, { ...defaultFilters, query: filter.query }).slice(0, 6)
        : [],
    [filter.query, catalogue]
  );

  const recommendations = useMemo(() => {
    const anchorIds = recent.length > 0 ? recent : favorites;
    if (anchorIds.length === 0) return [];
    const anchors = anchorIds
      .map((id) => catalogue.find((s) => familyOf(s).id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    return complementaryServices(catalogue, anchors, 3);
  }, [catalogue, recent, favorites]);

  const fallbackSuggestions = useMemo(
    () => complementaryServices(catalogue, [], 3),
    [catalogue]
  );

  const toggleFavorite = (id: string) =>
    setFavorites((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));

  const toggleCompare = (id: string) => {
    if (compare.includes(id)) setCompare((old) => old.filter((x) => x !== id));
    else if (compare.length < 3) setCompare((old) => [...old, id]);
    else showToast('Le comparateur accepte trois offres au maximum.');
  };

  const reset = () => {
    setFilter(defaultFilters);
    setLimit(8);
  };

  const visibleFilters = [
    ...(filter.category !== 'all'
      ? [
          {
            label: groups.find((c) => c.id === filter.category)?.label ?? filter.category,
            clear: () => update({ category: 'all' }),
          },
        ]
      : []),
    ...(filter.collection !== 'all'
      ? [
          {
            label: collectionList.find((c) => c.id === filter.collection)?.title ?? filter.collection,
            clear: () => update({ collection: 'all' }),
          },
        ]
      : []),
    ...(filter.budget !== null
      ? [{ label: 'Max. ' + formatFCFA(filter.budget), clear: () => update({ budget: null }) }]
      : []),
    ...(filter.duration !== 'all'
      ? [
          {
            label: durationFilters.find(([id]) => id === filter.duration)?.[1] ?? filter.duration,
            clear: () => update({ duration: 'all' }),
          },
        ]
      : []),
    ...(filter.promotionsOnly
      ? [{ label: 'Promotions', clear: () => update({ promotionsOnly: false }) }]
      : []),
    ...(filter.favoritesOnly
      ? [{ label: 'Favoris', clear: () => update({ favoritesOnly: false }) }]
      : []),
  ];

  const active =
    filter.category !== 'all' ||
    filter.collection !== 'all' ||
    Boolean(filter.query) ||
    filter.sort !== 'default' ||
    filter.duration !== 'all' ||
    filter.budget !== null ||
    filter.favoritesOnly ||
    Boolean(filter.promotionsOnly);

  const mobile = useMobileStore();
  const [expanded, setExpanded] = useState<string>();
  const rail = React.useRef<HTMLDivElement>(null);
  const modal = React.useRef<HTMLDialogElement>(null);
  // The Store renders asynchronously, after the browser's initial anchor lookup.
  const pendingAnchor = React.useRef(mobile && window.location.hash === '#catalogue');
  useEffect(() => {
    if (!pendingAnchor.current || catalogueStatus === 'loading') return;
    const frame = requestAnimationFrame(() => {
      pendingAnchor.current = false;
      if (mobile && window.location.hash === '#catalogue') {
        document.getElementById('catalogue')?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [catalogueStatus, mobile]);

  useEffect(() => {
    if (!mobile || !filters || !modal.current) return;
    const dialog = modal.current;
    const unlock = lockDialogScroll();
    dialog.showModal();
    return () => {
      dialog.close();
      unlock();
    };
  }, [mobile, filters]);
  useEffect(() => {
    setExpanded(undefined);
    const chips = rail.current;
    const current = chips?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (chips && current) {
      const edge = current.getBoundingClientRect(),
        bounds = chips.getBoundingClientRect();
      if (edge.left < bounds.left || edge.right > bounds.right) {
        chips.scrollLeft += edge.left - bounds.left - 5;
      }
    }
  }, [filter]);

  const count = results.reduce((n, g) => n + g.matches.length, 0);
  const totalLabel = count + ' offre' + (count === 1 ? '' : 's');
  const categories = groups.filter((c) => c.id === 'all' || catalogue.some((s) => s.category === c.id));
  const compactLabels: Partial<Record<ServiceCategory, string>> = {
    all: 'Tout',
    ai: 'IA',
    storage: 'Stockage',
    music: 'Musique & social',
  };
  // The active category already has its own selected button on the rail.
  const extraFilters = filter.category === 'all' ? visibleFilters : visibleFilters.slice(1);
  const chooseCategory = (category: ServiceCategory) => {
    trackStoreEvent('view_catalogue', { category });
    update({ category, collection: 'all' });
    setFilters(false);
  };
  const mobileCatalogue = mobile && (
    <div className="v5-catalogue">
      <div className="v5-heading">
        <h2>Catalogue</h2>
        {active ? (
          <button type="button" onClick={reset}>
            Réinitialiser
          </button>
        ) : (
          <button type="button" onClick={() => update({ favoritesOnly: true })}>
            <Heart size={17} aria-hidden />
            Favoris{favorites.length ? ' (' + favorites.length + ')' : ''}
          </button>
        )}
      </div>
      <div className="v5-search">
        <Search size={20} aria-hidden />
        <input
          id="catalogue-search"
          type="search"
          autoComplete="off"
          aria-label="Rechercher dans le catalogue"
          placeholder="Netflix, Spotify, ChatGPT…"
          value={filter.query}
          onChange={(e) => update({ query: e.target.value })}
        />
        {filter.query && (
          <button
            type="button"
            aria-label="Effacer la recherche"
            onClick={() => {
              update({ query: '' });
              document.getElementById('catalogue-search')?.focus();
            }}
          >
            <X size={18} />
          </button>
        )}
        <button
          type="button"
          className="v5-filter-button"
          aria-label="Affiner la recherche"
          aria-haspopup="dialog"
          aria-expanded={filters}
          onClick={() => setFilters(true)}
        >
          <SlidersHorizontal size={20} />
        </button>
      </div>
      <div className="v5-chips no-scrollbar" ref={rail} role="group" aria-label="Univers">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter.category === c.id && filter.collection === 'all'}
            onClick={() => chooseCategory(c.id)}
          >
            {compactLabels[c.id] ?? c.label}
          </button>
        ))}
        {hasPromotions && (
          <button
            type="button"
            aria-pressed={!!filter.promotionsOnly}
            onClick={() => update({ promotionsOnly: !filter.promotionsOnly })}
          >
            Promotions
          </button>
        )}
      </div>
      <div className="v5-heading v5-count" id="catalogue-results">
        <p role="status">
          <span className="sr-only">
            {results.length} fiche{results.length === 1 ? '' : 's'} ·{' '}
          </span>
          {totalLabel}
        </p>
        {compare.length > 0 && (
          <button type="button" onClick={() => setCompareOpen(true)}>
            <Scale size={16} aria-hidden />
            Comparer ({compare.length})
          </button>
        )}
        <button type="button" aria-haspopup="dialog" onClick={() => setFilters(true)}>
          <SlidersHorizontal size={16} aria-hidden />
          Filtres{extraFilters.length > 0 ? ' (' + extraFilters.length + ')' : ''}
        </button>
      </div>
      {extraFilters.length > 0 && (
        <div className="jc-active-filters" aria-label="Filtres actifs">
          {extraFilters.map((f) => (
            <button
              type="button"
              key={f.label}
              aria-label={'Retirer le filtre ' + f.label}
              onClick={f.clear}
            >
              {f.label}
              <X size={14} aria-hidden />
            </button>
          ))}
          {filter.favoritesOnly && favorites.length > 0 && (
            <button type="button" onClick={() => setFavorites([])}>
              Vider les favoris
            </button>
          )}
        </div>
      )}
      {!catalogueCanOrder ? (
        <p role="alert">
          {catalogueStatus === 'loading'
            ? 'Vérification des offres…'
            : 'Catalogue indisponible. Actualisez la page pour réessayer.'}
        </p>
      ) : results.length === 0 ? (
        <div className="v5-no-results">
          <p>
            {filter.favoritesOnly && !favorites.length
              ? 'Ouvrez le menu ⋯ d’une offre pour l’ajouter à vos favoris.'
              : 'Aucune offre trouvée.'}
          </p>
          <button type="button" onClick={reset}>
            Voir toutes les offres
          </button>
        </div>
      ) : (
        <div className="v5-list">
          {results.map((g) => {
            const s = g.first.service;
            const isFav = favorites.includes(g.id);
            const selected = compare.includes(s.id);
            const showActions = expanded === g.id;
            const quick = !whatsappOnly(s) && g.variantCount === 1 && s.availability !== 'unavailable';
            return (
              <article key={g.id} className="store-product v5-entry">
                <MobileOffer group={g} inCatalogue />
                <button
                  className="v5-more"
                  type="button"
                  aria-label={'Options pour ' + g.title}
                  aria-expanded={showActions}
                  onClick={() => setExpanded(showActions ? undefined : g.id)}
                >
                  <Ellipsis size={20} aria-hidden />
                </button>
                {quick ? (
                  <QuickAdd className="v55-action" service={s} duration={g.first.option.label} />
                ) : !whatsappOnly(s) && s.availability !== 'unavailable' && (
                  <button type="button" className="v55-action" onClick={() => setSelectedServiceModal(s, g.first.option.label)}>
                    Choisir une variante <ArrowRight size={15} aria-hidden />
                  </button>
                )}
                {showActions && (
                  <div className="v5-tools">
                    <button type="button" aria-pressed={isFav} onClick={() => toggleFavorite(g.id)}>
                      <Heart size={16} fill={isFav ? 'currentColor' : 'none'} aria-hidden />
                      Favori
                    </button>
                    <button type="button" aria-pressed={selected} onClick={() => toggleCompare(s.id)}>
                      <Scale size={16} aria-hidden />
                      Comparer
                    </button>
                    {selected && (
                      <button type="button" onClick={() => setCompareOpen(true)}>
                        Voir le comparatif
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {filters && (
        <dialog
          ref={modal}
          id="store-categories"
          className="v5-filters is-open"
          aria-labelledby="v5-filter-title"
          onCancel={() => setFilters(false)}
        >
          <div className="v5-heading">
            <h2 id="v5-filter-title">Filtrer les offres</h2>
            <button type="button" aria-label="Fermer les filtres" onClick={() => setFilters(false)}>
              <X size={20} />
            </button>
          </div>
          <label>
            Budget maximum
            <select
              value={filter.budget ?? ''}
              onChange={(e) => update({ budget: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Tous les budgets</option>
              {budgetOptions.map((n) => (
                <option value={n} key={n}>
                  {formatFCFA(n)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trier par
            <select value={filter.sort} onChange={(e) => update({ sort: e.target.value as SortOrder })}>
              <option value="default">Sélection JC Store</option>
              <option value="price-asc">Prix croissant</option>
              <option value="price-desc">Prix décroissant</option>
              <option value="name">Nom A–Z</option>
            </select>
          </label>
          <label>
            Durée / unité
            <select
              value={filter.duration}
              onChange={(e) => update({ duration: e.target.value as DurationFilter })}
            >
              {durationFilters.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="v5-pills">
            {hasPromotions && (
              <button
                type="button"
                aria-pressed={!!filter.promotionsOnly}
                onClick={() => update({ promotionsOnly: !filter.promotionsOnly })}
              >
                Promotions en cours
              </button>
            )}
            <button
              type="button"
              aria-pressed={filter.favoritesOnly}
              onClick={() => update({ favoritesOnly: !filter.favoritesOnly })}
            >
              Mes favoris
            </button>
          </div>
          <h3>Univers</h3>
          <div className="v5-pills">
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                aria-pressed={filter.category === c.id && filter.collection === 'all'}
                onClick={() => chooseCategory(c.id)}
              >
                {c.label}{' '}
                {c.id === 'all' ? catalogue.length : catalogue.filter((s) => s.category === c.id).length}
              </button>
            ))}
          </div>
          <h3>Collections</h3>
          <div className="v5-pills">
            {collectionList.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={filter.collection === c.id}
                onClick={() => {
                  update({ collection: filter.collection === c.id ? 'all' : c.id, category: 'all' });
                  setFilters(false);
                }}
              >
                {c.title}
              </button>
            ))}
          </div>
          <div className="v5-apply">
            <button type="button" onClick={reset}>
              Tout effacer
            </button>
            <button type="button" onClick={() => setFilters(false)}>
              Voir {totalLabel}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );

  return (
    <section id="catalogue" className={mobile ? "v5-catalogue-section" : "store-section store-catalogue"}>
      <div className="store-shell">
        {mobile ? mobileCatalogue : <>
        <div className="store-section-heading">
          <div>
            <h2>Explorez le catalogue.</h2>
          </div>
          <button
            type="button"
            className="edition-text-link cursor-pointer"
            onClick={() => {
              setFilter(defaultFilters);
              setLimit(Number.POSITIVE_INFINITY);
              trackStoreEvent('view_catalogue',{source:'all_offers'});
              setFilters(false);
              setSuggest(false);
              requestAnimationFrame(() => document.getElementById('catalogue-results')?.scrollIntoView({ block: 'start', behavior: 'instant' }));
            }}
          >
            Toutes les fiches <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        </div>

        {catalogueStatus === 'unavailable' && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-[var(--jc-warn-border)] bg-[var(--jc-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--jc-warn-fg)]"
          >
            Catalogue actualisé indisponible. Les références de compilation sont consultables à
            titre indicatif, mais les commandes sont désactivées.
          </p>
        )}

        <div className="store-search-row">
          <div className="store-search-wrap">
            <div className="store-search">
              <Search size={20} aria-hidden="true" />
              <input
                id="catalogue-search"
                aria-label="Rechercher dans le catalogue"
                autoComplete="off"
                type="search"
                value={filter.query}
                onFocus={() => setSuggest(true)}
                onBlur={(e) => {
                  if (!e.currentTarget.parentElement?.parentElement?.contains(e.relatedTarget)) {
                    setSuggest(false);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || e.key === 'Enter') {
                    e.preventDefault();
                    setSuggest(false);
                  }
                }}
                onChange={(e) => {
                  update({ query: e.target.value });
                  setSuggest(true);
                }}
                placeholder="Rechercher"
              />
              {filter.query && (
                <button
                  type="button"
                  className="store-icon"
                  aria-label="Effacer la recherche"
                  onClick={() => {
                    update({ query: '' });
                    setSuggest(false);
                  }}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              )}
            </div>

            {suggest && suggestions.length > 0 && (
              <div
                className="store-suggestions"
                onBlur={(e) => {
                  if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setSuggest(false);
                }}
              >
                {suggestions.map((g) => {
                  const promo = promotionFor(g.first.service, g.first.option);
                  return (
                    <button
                      type="button"
                      key={g.id}
                      onClick={() => {
                        setSuggest(false);
                        setSelectedServiceModal(g.first.service, g.first.option.label);
                      }}
                    >
                      <BrandIconBadge
                        iconKey={g.first.service.iconKey}
                        logoUrl={g.first.service.logoUrl}
                        size="sm"
                      />
                      <span className="truncate">{g.title}</span>
                      <span className="text-xs font-bold tabular-nums text-[var(--text-muted)] shrink-0">
                        {promo ? (
                          <>
                            <s className="mr-1.5 opacity-60">{formatFCFA(promo.regularPrice)}</s>
                            <span className="text-[var(--jc-amber-text)]">
                              {whatsappOnly(g.first.service) ? 'Sur WhatsApp' : formatFCFA(g.first.price)}
                            </span>
                          </>
                        ) : (
                          whatsappOnly(g.first.service) ? 'Sur WhatsApp' : formatFCFA(g.first.price)
                        )}
                      </span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}

            {suggest && !filter.query.trim() && (
              <div
                className="store-suggestions"
                onBlur={(e) => {
                  if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setSuggest(false);
                }}
              >
                <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Recherches fréquentes
                </div>
                <div className="flex flex-wrap gap-1.5 px-2 pb-2">
                  {QUICK_SEARCH_TERMS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      className="!w-auto !px-3 !py-1.5 text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--jc-amber)] rounded-lg"
                      onClick={() => {
                        update({ query: term });
                        setSuggest(false);
                      }}
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="store-filter-toggle store-action store-action-outline"
            aria-expanded={filters}
            aria-controls="store-categories"
            onClick={() => setFilters((v) => !v)}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            <span>Filtres{visibleFilters.length > 0 ? ` (${visibleFilters.length})` : ''}</span>
          </button>
        </div>

        <details className="store-discovery">
          <summary>Collections thématiques</summary>
          <div id="store-collections" className="store-collections" aria-label="Collections thématiques">
            {collectionList.map((c) => {
              const Icon = collectionIcons[c.id];
              return (
                <button
                  type="button"
                  key={c.id}
                  className={'store-collection collection-' + c.id}
                  aria-pressed={filter.collection === c.id}
                  onClick={() => {
                    update({
                      collection: filter.collection === c.id ? 'all' : c.id,
                      category: 'all',
                      query: '',
                      favoritesOnly: false,
                      budget: null,
                      duration: 'all',
                    });
                    setFilters(false);
                  }}
                >
                  <Icon size={23} aria-hidden="true" />
                  <span>
                    <strong>{c.title}</strong>
                    <small>{c.description}</small>
                  </span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </details>
        <div className="store-catalogue-layout">
          <aside
            id="store-categories"
            className={'store-categories ' + (filters ? 'is-open' : '')}
            aria-label="Filtres du catalogue"
          >
            <h3>Les univers</h3>
            {groups
              .filter((c) => c.id !== 'other' || catalogue.some((s) => s.category === 'other'))
              .map((c) => {
                const Icon = icons[c.id];
                const count =
                  c.id === 'all'
                    ? allowed.length
                    : new Set(
                        catalogue
                          .filter((s) => s.category === c.id)
                          .map((s) => familyOf(s).id)
                      ).size;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={filter.category === c.id && filter.collection === 'all'}
                    onClick={() => selectCategory(c.id)}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span>{c.label}</span>
                    <small>{count}</small>
                  </button>
                );
              })}

            <div className="store-filter-controls">
              <h3>Affiner les résultats</h3>
              {hasPromotions && (
                <label className="store-favorites-filter">
                  <input
                    type="checkbox"
                    checked={!!filter.promotionsOnly}
                    onChange={(e) => update({ promotionsOnly: e.target.checked })}
                  />{' '}
                  Promotions en cours
                </label>
              )}
              <label className="store-filter-field">
                Budget maximum
                <select
                  value={filter.budget ?? ''}
                  onChange={(e) => update({ budget: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Sans limite</option>
                  {budgetOptions.map((n) => (
                    <option key={n} value={n}>
                      {formatFCFA(n)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="store-filter-field">
                Durée / unité
                <select
                  value={filter.duration}
                  onChange={(e) => update({ duration: e.target.value as DurationFilter })}
                >
                  {durationFilters.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => setFilters(false)}
                className="store-filter-apply store-action store-action-dark"
              >
                Voir les résultats ({results.length})
              </button>
            </div>
          </aside>

          <div id="catalogue-results" className="min-w-0 scroll-mt-28">
            <div className="store-results">
              <div className="flex items-center gap-3 flex-wrap">
                <p role="status">
                  <strong>{results.length}</strong> fiche{results.length === 1 ? '' : 's'} ·{' '}
                  {results.reduce((n, g) => n + g.matches.length, 0)} offres
                </p>
                {active && (
                  <button type="button" onClick={reset} className="store-reset">
                    Réinitialiser
                  </button>
                )}
              </div>

              <label>
                Trier
                <select
                  value={filter.sort}
                  onChange={(e) => update({ sort: e.target.value as SortOrder })}
                >
                  <option value="default">Par défaut</option>
                  <option value="price-asc">Prix croissant</option>
                  <option value="price-desc">Prix décroissant</option>
                  <option value="name">Nom A–Z</option>
                </select>
              </label>
            </div>

            {visibleFilters.length > 0 && (
              <div className="jc-active-filters" aria-label="Filtres actifs">
                {visibleFilters.map((f) => (
                  <button
                    type="button"
                    key={f.label}
                    aria-label={'Retirer le filtre ' + f.label}
                    onClick={f.clear}
                  >
                    {f.label}
                    <X size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="store-compare-strip !mb-0">
                {hasPromotions && (
                  <button
                    type="button"
                    className="store-action store-action-outline"
                    aria-pressed={!!filter.promotionsOnly}
                    onClick={() => update({ promotionsOnly: !filter.promotionsOnly })}
                  >
                    Promotions
                  </button>
                )}
                <button
                  type="button"
                  className={'store-action store-action-outline' + (compare.length ? '' : ' store-compare-empty')}
                  onClick={() => setCompareOpen(true)}
                >
                  <Scale size={16} aria-hidden="true" /> Comparer ({compare.length}/3)
                </button>
                <button
                  type="button"
                  className="store-action store-action-outline"
                  aria-pressed={filter.favoritesOnly}
                  onClick={() => update({ favoritesOnly: !filter.favoritesOnly })}
                >
                  <Heart
                    size={15}
                    aria-hidden="true"
                    fill={filter.favoritesOnly ? 'currentColor' : 'none'}
                  />{' '}
                  <span>Favoris</span>{' '}
                  <span aria-hidden="true">({favorites.length})</span>
                </button>
                {compare.length > 0 && (
                  <button type="button" className="store-reset" onClick={() => setCompare([])}>
                    Effacer la sélection
                  </button>
                )}
                {filter.favoritesOnly && favorites.length > 0 && (
                  <button type="button" className="store-reset" onClick={() => setFavorites([])}>
                    Vider les favoris
                  </button>
                )}
              </div>
            </div>

            {!results.length ? (
              <div className="store-empty">
                <Search size={30} aria-hidden="true" />
                <h3>Aucune offre trouvée</h3>
                <p>Essayez un autre budget, une durée ou un mot-clé.</p>
                <button type="button" onClick={reset} className="store-action store-action-dark">
                  Tout afficher
                </button>
                {fallbackSuggestions.length > 0 && (
                  <div className="w-full pt-4 mt-2 border-t border-[var(--border-subtle)] text-left">
                    <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      À découvrir dans le catalogue
                    </p>
                    <div className="grid sm:grid-cols-3 gap-2">
                      {fallbackSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedServiceModal(s)}
                          className="store-related hover:border-[var(--jc-amber)] transition-colors"
                        >
                          <BrandIconBadge iconKey={s.iconKey} logoUrl={s.logoUrl} size="sm" />
                          <span className="font-semibold truncate">{familyOf(s).title}</span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="store-product-grid">
                {results.slice(0, limit).map((g) => {
                  const s = g.first.service;
                  const promo = promotionFor(s, g.first.option);
                  const promoPct = promo
                    ? Math.max(1, Math.round(((promo.regularPrice - promo.price) / promo.regularPrice) * 100))
                    : 0;
                  const isFav = favorites.includes(g.id);
                  const isCompared = compare.includes(s.id);
                  const canQuickAdd = catalogueCanOrder && !whatsappOnly(s) && g.variantCount === 1 && s.availability !== 'unavailable';
                  return (
                    <article key={g.id} className="store-product">
                      <div className={'store-product-art art-' + s.iconKey}>
                        <button
                          type="button"
                          className="store-card-open"
                          aria-label={'Voir les détails de ' + g.title}
                          onClick={() => setSelectedServiceModal(s, g.first.option.label)}
                        >
                          <span className="store-art-mark">
                            <BrandIconBadge iconKey={s.iconKey} logoUrl={s.logoUrl} size="xl" />
                          </span>
                        </button>
                        {promo && (
                          <span className="store-discount absolute left-2.5 top-2.5 rounded-md bg-[var(--jc-forest-deep)] text-[#f6cb75] px-2 py-0.5 text-[11px] font-extrabold font-mono tabular-nums shadow-sm">
                            −{promoPct}%
                          </span>
                        )}
                        <button
                          type="button"
                          className="store-card-heart"
                          aria-label={
                            (isFav ? 'Retirer des favoris ' : 'Ajouter aux favoris ') + g.title
                          }
                          aria-pressed={isFav}
                          onClick={() => toggleFavorite(g.id)}
                        >
                          <Heart
                            size={17}
                            aria-hidden="true"
                            fill={isFav ? 'currentColor' : 'none'}
                          />
                        </button>
                      </div>

                      <div className="store-product-info">
                        <div className="store-product-meta flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1">
                          <span className="store-product-type !mb-0">
                            {groups.find((c) => c.id === s.category)?.label}
                          </span>
                          {g.variantCount > 1 && (
                            <span className="text-[11px] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0">
                              {g.matches.length} variante{g.matches.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          className="store-product-name"
                          onClick={() => setSelectedServiceModal(s, g.first.option.label)}
                        >
                          {g.title}
                        </button>

                        <p className="store-product-account line-clamp-2">
                          {g.matches.length > 1 ? g.description : s.description}
                        </p>

                        <div className="store-product-rate pt-2 border-t border-[var(--border-subtle)] mt-auto">
                          <div className="store-product-price">
                            {comparablePrices(g) && <small>À partir de</small>}
                            {promo && (
                              <small>
                                <s>{formatFCFA(promo.regularPrice)}</s>
                              </small>
                            )}
                            <strong className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]">
                              {whatsappOnly(g.first.service) ? 'Sur WhatsApp' : formatFCFA(g.first.price)}
                            </strong>
                            {!whatsappOnly(s) && <small>/ {g.first.option.label}</small>}
                          </div>

                          {promo && (
                            <p className="text-xs font-semibold text-[var(--jc-amber-text)] mt-1">
                              {promo.promotionName} · −{formatFCFA(promo.regularPrice - promo.price)}
                            </p>
                          )}

                          {s.availability === 'unavailable' && (
                            <p className="text-[11px] font-semibold text-[var(--jc-danger-fg)] mt-1">
                              Momentanément indisponible
                            </p>
                          )}
                        </div>

                        <div className="store-product-actions">
                          <button
                            type="button"
                            className="store-action store-action-dark"
                            onClick={() => setSelectedServiceModal(s, g.first.option.label)}
                          >
                            {g.variantCount > 1 ? 'Choisir' : 'Voir l’offre'} <ArrowRight size={15} aria-hidden="true" />
                          </button>
                          {canQuickAdd && (
                            <QuickAdd className="store-action store-action-outline" service={s} duration={g.first.option.label} />
                          )}
                        </div>

                        <label className="store-compare-check">
                          <input
                            type="checkbox"
                            checked={isCompared}
                            onChange={() => toggleCompare(s.id)}
                          />
                          <span>Comparer</span>
                        </label>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {results.length > limit && (
              <div className="store-more">
                <p>
                  {Math.min(limit, results.length)} fiches affichées sur {results.length}
                </p>
                <button
                  type="button"
                  className="store-action store-action-outline"
                  onClick={() => setLimit((n) => n + 8)}
                >
                  Afficher plus d’offres <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        </>}
        {recent.length > 0 && (
          <div className="store-recent">
            <h3>
              <Clock size={18} aria-hidden="true" /> Récemment consultés
            </h3>
            <div>
              {recent.map((id) => {
                const s = catalogue.find((x) => familyOf(x).id === id);
                return (
                  s && (
                    <button key={id} type="button" onClick={() => setSelectedServiceModal(s)}>
                      <BrandIconBadge iconKey={s.iconKey} logoUrl={s.logoUrl} size="md" />
                      <span>{familyOf(s).title}</span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  )
                );
              })}
            </div>
            <button type="button" className="store-reset" onClick={() => setRecent([])}>
              Effacer l’historique
            </button>
          </div>
        )}

        {recommendations.length > 0 && (
          <div className="mt-6 pt-5 border-t border-[var(--border-subtle)]">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-3">
              Offres complémentaires selon vos centres d’intérêt
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {recommendations.map((rec) => {
                const fam = familyOf(rec);
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelectedServiceModal(rec)}
                    className="store-related min-h-[56px] hover:border-[var(--jc-amber)] transition-colors"
                  >
                    <BrandIconBadge iconKey={rec.iconKey} logoUrl={rec.logoUrl} size="md" />
                    <span className="min-w-0">
                      <span className="block font-bold text-sm truncate">{fam.title}</span>
                      <span className="block text-[11px] text-[var(--text-muted)] truncate">
                        {whatsappOnly(rec) ? 'Sur WhatsApp' : rec.duration + ' · ' + formatFCFA(rec.basePrice)}
                      </span>
                    </span>
                    <ArrowRight size={15} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <CompareCatalogue
          ids={compare}
          setIds={setCompare}
          open={compareOpen}
          onClose={() => setCompareOpen(false)}
        />
      </div>
    </section>
  );
};
