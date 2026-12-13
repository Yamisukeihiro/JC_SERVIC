import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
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
  Info,
  Plus,
  Ellipsis,
  ChevronUp,
  Clapperboard,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { promotionFor } from '../../../domain/catalogue';
import { formatFCFA } from '../../../data/services';
import { CATEGORIES, type SortOrder } from '../../../domain/catalogueSearch';
import {
  browseStore,
  complementaryServices,
  defaultFilters,
  collectionList,
  durationFilters,
  familyOf,
  readIdList,
  rememberId,
  STORE_BUDGET_TIERS,
  type StoreFilters,
  type DurationFilter,
} from '../../../domain/storeCatalogue';
import { readStorage, writeStorage } from '../../../domain/storage';
import type { ServiceCategory } from '../../../types';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { useStoreMobile } from './MobileBottomBar';
import { FeaturedServices } from './HeroSection';
import { PromotionsSection } from './PromotionsSection';
import { CompareCatalogue } from './CompareCatalogue';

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

const phoneCategories = [
  ['streaming', 'Films & TV', Clapperboard],
  ['music', 'Musique', Headphones],
  ['ai', 'IA', Sparkles],
  ['design', 'Création', PenTool],
  ['accessories', 'Accessoires', Package],
  ['storage', 'Stockage', Cloud],
  ['office', 'Bureautique', Laptop],
  ['training', 'Formation', GraduationCap],
  ['packs', 'Packs', Layers],
  ['other', 'Autres', Package],
] as const;

type PhoneCategoryProps = {
  available: Set<ServiceCategory>;
  current: ServiceCategory;
  select: (id: ServiceCategory) => void;
};

function PhoneCategories({ available, current, select }: PhoneCategoryProps) {
  const [expanded, setExpanded] = useState(false);
  const categories = phoneCategories.filter(([id]) => available.has(id));
  const buttons = categories.map(([id, label, Icon]) => (
    <button
      type="button"
      key={id}
      aria-pressed={current === id}
      onClick={() => {
        select(current === id ? 'all' : id);
        setExpanded(false);
      }}
    >
      <Icon size={21} aria-hidden />
      {label}
    </button>
  ));
  return (
    <div className="phone-categories" role="group" aria-label="Catégories du catalogue">
      {buttons.slice(0, 3)}
      {buttons.length > 3 && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronUp size={21} aria-hidden /> : <Grid2X2 size={21} aria-hidden />}
          {expanded ? 'Réduire' : 'Plus'}
        </button>
      )}
      {expanded && buttons.slice(3)}
    </div>
  );
}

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

export const CatalogueSection: React.FC = () => {
  const {
    setSelectedServiceModal,
    selectedServiceModal,
    addToCart,
    showToast,
    catalogue,
    catalogueStatus,
    catalogueCanOrder,
  } = useApp();
  const mobile = useStoreMobile();
  const [more, setMore] = useState<string | null>(null);
  const allowed = useMemo(() => [...new Set(catalogue.map((s) => familyOf(s).id))], [catalogue]);
  const [filter, setFilter] = useState<StoreFilters>(defaultFilters);
  const [limit, setLimit] = useState(8);
  const [filters, setFilters] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const [favorites, setFavorites] = useState(() =>
    readIdList(readStorage('jc_favorites'), allowed),
  );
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
    if (mobile) {
      update({ category, collection: 'all', query: '' });
      setFilters(false);
      return;
    }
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
      if (groups.some((c) => c.id === category)) selectCategory(category);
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
    window.addEventListener('jc:category', categoryHandler);
    window.addEventListener('jc:budget', budgetHandler);
    window.addEventListener('jc:promotions', promosHandler);
    return () => {
      window.removeEventListener('jc:category', categoryHandler);
      window.removeEventListener('jc:budget', budgetHandler);
      window.removeEventListener('jc:promotions', promosHandler);
    };
  }, [mobile]);

  const results = useMemo(
    () => browseStore(catalogue, { ...filter, favorites }),
    [filter, favorites, catalogue],
  );

  const suggestions = useMemo(
    () =>
      filter.query.trim()
        ? browseStore(catalogue, { ...defaultFilters, query: filter.query }).slice(0, 6)
        : [],
    [filter.query, catalogue],
  );

  const recommendations = useMemo(() => {
    const anchorIds = recent.length > 0 ? recent : favorites;
    if (anchorIds.length === 0) return [];
    const anchors = anchorIds
      .map((id) => catalogue.find((s) => familyOf(s).id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    return complementaryServices(catalogue, anchors, 3);
  }, [catalogue, recent, favorites]);

  const fallbackSuggestions = useMemo(() => complementaryServices(catalogue, [], 3), [catalogue]);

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
            label:
              collectionList.find((c) => c.id === filter.collection)?.title ?? filter.collection,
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

  const sortControl = (
    <label className={mobile ? 'store-filter-field' : undefined}>
      Trier
      <select value={filter.sort} onChange={(e) => update({ sort: e.target.value as SortOrder })}>
        <option value="default">Par défaut</option>
        <option value="price-asc">Prix croissant</option>
        <option value="price-desc">Prix décroissant</option>
        <option value="name">Nom A–Z</option>
      </select>
    </label>
  );
  const scrollToFilters = () => {
    requestAnimationFrame(() => {
      document.querySelector('.phone-catalogue-heading')?.scrollIntoView({ block: 'start' });
    });
  };
  const filterToggle = (
    <button
      type="button"
      className="store-filter-toggle store-action store-action-outline"
      aria-expanded={filters}
      aria-controls="store-categories"
      onClick={() => {
        setFilters((v) => !v);
        if (mobile && !filters) scrollToFilters();
      }}
    >
      <SlidersHorizontal size={17} aria-hidden="true" />
      <span>Filtres{visibleFilters.length > 0 ? ` (${visibleFilters.length})` : ''}</span>
    </button>
  );
  const applyFilters = () => {
    setFilters(false);
    if (mobile) {
      const toggle = document.querySelector<HTMLButtonElement>('.store-filter-toggle');
      toggle?.focus({ preventScroll: true });
      scrollToFilters();
    }
  };

  return (
    <section id="catalogue" className="store-section store-catalogue">
      <div className="store-shell">
        {!mobile && (
          <div className="store-section-heading">
            <div>
              <p className="store-overline">Abonnements &amp; accessoires</p>
              <h2>Explorez le catalogue.</h2>
              <p>
                {catalogue.length} offres, regroupées en {allowed.length} fiches. Comparez les
                durées et tarifs en FCFA.
              </p>
            </div>
            <a className="edition-text-link" href="/offres/">
              Toutes les fiches <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
        )}

        {catalogueStatus === 'unavailable' && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-[var(--jc-warn-border)] bg-[var(--jc-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--jc-warn-fg)]"
          >
            Catalogue actualisé indisponible. Les références de compilation sont consultables à
            titre indicatif, mais les commandes sont désactivées.
          </p>
        )}

        {!mobile && (
          <div className="store-collections" aria-label="Collections thématiques">
            {collectionList.map((c) => {
              const Icon = collectionIcons[c.id];
              return (
                <button
                  type="button"
                  key={c.id}
                  className={'store-collection collection-' + c.id}
                  aria-pressed={filter.collection === c.id}
                  onClick={() =>
                    update({
                      collection: filter.collection === c.id ? 'all' : c.id,
                      category: 'all',
                      query: '',
                      favoritesOnly: false,
                      budget: null,
                      duration: 'all',
                    })
                  }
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
        )}

        <div className="store-search-row">
          <div
            className="store-search-wrap"
            onMouseDown={
              mobile
                ? (e) => {
                    if ((e.target as HTMLElement).closest('.store-suggestions button'))
                      e.preventDefault();
                  }
                : undefined
            }
          >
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
                enterKeyHint="search"
                placeholder={
                  mobile ? 'Rechercher un service…' : 'Rechercher Netflix, Canva, ChatGPT, AirPods…'
                }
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
                              {formatFCFA(g.first.price)}
                            </span>
                          </>
                        ) : (
                          formatFCFA(g.first.price)
                        )}
                      </span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}

            {suggest && !filter.query.trim() && mobile && (
              <div
                className="store-suggestions phone-suggestions"
                onBlur={(e) => {
                  if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setSuggest(false);
                }}
              >
                <FeaturedServices onChoose={() => setSuggest(false)} />
                <button
                  type="button"
                  onClick={() => {
                    update({ query: 'AirPods' });
                    setSuggest(false);
                  }}
                >
                  <Headphones size={18} aria-hidden /> AirPods
                </button>
              </div>
            )}

            {suggest && !filter.query.trim() && !mobile && (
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

          {!mobile && filterToggle}
        </div>

        {mobile && (
          <>
            {!filter.query.trim() && !filters && (
              <>
                <PromotionsSection compact />
                <PhoneCategories
                  available={new Set(catalogue.map((s) => s.category))}
                  current={filter.category}
                  select={selectCategory}
                />
              </>
            )}
            <div className="phone-catalogue-heading">
              <h2>Catalogue</h2>
              {filterToggle}
            </div>
          </>
        )}

        <div className="store-catalogue-layout">
          <aside
            id="store-categories"
            className={'store-categories ' + (filters ? 'is-open' : '')}
            aria-label="Filtres du catalogue"
          >
            {!mobile && (
              <>
                <h3>Les univers</h3>
                {groups
                  .filter((c) => c.id !== 'other' || catalogue.some((s) => s.category === 'other'))
                  .map((c) => {
                    const Icon = icons[c.id];
                    const count =
                      c.id === 'all'
                        ? allowed.length
                        : new Set(
                            catalogue.filter((s) => s.category === c.id).map((s) => familyOf(s).id),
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
              </>
            )}
            <div className="store-filter-controls">
              {mobile ? (
                <>
                  {sortControl}
                  <label className="store-filter-field">
                    Catégorie
                    <select
                      value={filter.category}
                      onChange={(e) =>
                        update({ category: e.target.value as ServiceCategory, collection: 'all' })
                      }
                    >
                      {groups
                        .filter((c) => c.id === 'all' || catalogue.some((s) => s.category === c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="store-filter-field">
                    Collection
                    <select
                      value={filter.collection}
                      onChange={(e) =>
                        update({
                          collection: e.target.value as StoreFilters['collection'],
                          category: 'all',
                        })
                      }
                    >
                      <option value="all">Toutes les collections</option>
                      {collectionList.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="store-favorites-filter">
                    <input
                      type="checkbox"
                      checked={filter.favoritesOnly}
                      onChange={(e) => update({ favoritesOnly: e.target.checked })}
                    />
                    Mes favoris ({favorites.length})
                  </label>
                </>
              ) : (
                <h3>Affiner les résultats</h3>
              )}
              <label className="store-favorites-filter">
                <input
                  type="checkbox"
                  checked={!!filter.promotionsOnly}
                  onChange={(e) => update({ promotionsOnly: e.target.checked })}
                />{' '}
                Promotions en cours
              </label>
              <label className="store-filter-field">
                Budget maximum
                <select
                  value={filter.budget ?? ''}
                  onChange={(e) =>
                    update({ budget: e.target.value ? Number(e.target.value) : null })
                  }
                >
                  <option value="">Sans limite</option>
                  {[2000, 2500, 5000, 10000, 15000, 25000, 50000, 70000].map((n) => (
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
                      {mobile && id === 'all' ? 'Toutes' : label}
                    </option>
                  ))}
                </select>
              </label>

              {mobile && (
                <>
                  <button
                    type="button"
                    className="store-action store-action-outline"
                    onClick={() => setCompareOpen(true)}
                  >
                    <Scale size={17} aria-hidden /> Comparer ({compare.length}/3)
                  </button>
                  {active && (
                    <button type="button" className="store-reset" onClick={reset}>
                      Tout effacer
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={applyFilters}
                className="store-filter-apply store-action store-action-dark"
              >
                Voir les résultats ({results.length})
              </button>
            </div>
          </aside>

          <div className="min-w-0">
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

              {!mobile && sortControl}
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

            {(!mobile || compare.length > 0 || (filter.favoritesOnly && favorites.length > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="store-compare-strip !mb-0">
                  {!mobile && (
                    <button
                      type="button"
                      className="store-action store-action-outline"
                      aria-pressed={!!filter.promotionsOnly}
                      onClick={() => update({ promotionsOnly: !filter.promotionsOnly })}
                    >
                      Promotions
                    </button>
                  )}
                  {(!mobile || compare.length > 0) && (
                    <button
                      type="button"
                      className="store-action store-action-outline"
                      onClick={() => setCompareOpen(true)}
                    >
                      <Scale size={16} aria-hidden="true" /> Comparer ({compare.length}/3)
                    </button>
                  )}
                  {!mobile && (
                    <>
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
                        <span>Favoris</span> <span aria-hidden="true">({favorites.length})</span>
                      </button>
                      {STORE_BUDGET_TIERS.map((tier) => (
                        <button
                          key={tier.max}
                          type="button"
                          className="store-action store-action-outline store-budget-shortcut tabular-nums"
                          aria-pressed={filter.budget === tier.max}
                          onClick={() =>
                            update({ budget: filter.budget === tier.max ? null : tier.max })
                          }
                        >
                          ≤ {formatFCFA(tier.max)}
                        </button>
                      ))}
                    </>
                  )}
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

                <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Info
                    size={14}
                    className="shrink-0 text-[var(--jc-amber-text)]"
                    aria-hidden="true"
                  />
                  <span>Disponibilité et modalités confirmées avant règlement.</span>
                </p>
              </div>
            )}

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
                    ? Math.max(
                        1,
                        Math.round(((promo.regularPrice - promo.price) / promo.regularPrice) * 100),
                      )
                    : 0;
                  const isFav = favorites.includes(g.id);
                  const isCompared = compare.includes(s.id);
                  const canQuickAdd = catalogueCanOrder && s.availability !== 'unavailable';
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
                          <span className="absolute left-2.5 top-2.5 rounded-md bg-[var(--jc-forest-deep)] text-[#f6cb75] px-2 py-0.5 text-[11px] font-extrabold font-mono tabular-nums shadow-sm">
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
                        {!mobile && (
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1">
                            <span className="store-product-type !mb-0">
                              {groups.find((c) => c.id === s.category)?.label}
                            </span>
                            {g.variantCount > 1 && (
                              <span className="text-[11px] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0">
                                {g.matches.length} variante{g.matches.length > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          className="store-product-name"
                          onClick={() => setSelectedServiceModal(s, g.first.option.label)}
                        >
                          {g.title}
                        </button>

                        {!mobile && (
                          <p className="store-product-account line-clamp-2">
                            {g.matches.length > 1 ? g.description : s.description}
                          </p>
                        )}

                        <div className="pt-2 border-t border-[var(--border-subtle)] mt-auto">
                          <div className="store-product-price">
                            {g.matches.length > 1 && <small>À partir de</small>}
                            {promo && (
                              <small>
                                <s>{formatFCFA(promo.regularPrice)}</s>
                              </small>
                            )}
                            <strong className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]">
                              {formatFCFA(g.first.price)}
                            </strong>
                            <small>/ {g.first.option.label}</small>
                          </div>

                          {promo && (
                            <p className="text-xs font-semibold text-[var(--jc-amber-text)] mt-1">
                              {promo.promotionName} · −
                              {formatFCFA(promo.regularPrice - promo.price)}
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
                            Voir l’offre {!mobile && <ArrowRight size={15} aria-hidden="true" />}
                          </button>
                          {mobile ? (
                            <button
                              type="button"
                              className="phone-more"
                              aria-label={'Autres actions pour ' + g.title}
                              aria-expanded={more === g.id}
                              onClick={() => setMore(more === g.id ? null : g.id)}
                            >
                              <Ellipsis size={20} aria-hidden />
                            </button>
                          ) : (
                            canQuickAdd && (
                              <button
                                type="button"
                                aria-label={'Ajouter ' + g.title + ' au panier'}
                                title={'Ajouter au panier (' + g.first.option.label + ')'}
                                onClick={() => addToCart(s, g.first.option.label)}
                                className="min-w-[44px] min-h-[44px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] hover:border-[var(--jc-amber)] hover:bg-[var(--bg-elevated)] text-[var(--text-main)] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                              >
                                <Plus size={17} aria-hidden="true" />
                              </button>
                            )
                          )}
                        </div>

                        {mobile && more === g.id && canQuickAdd && (
                          <button
                            type="button"
                            className="phone-quick"
                            onClick={() => {
                              addToCart(s, g.first.option.label);
                              setMore(null);
                            }}
                          >
                            Ajouter au panier · {g.first.option.label}
                          </button>
                        )}
                        {(!mobile || more === g.id || isCompared) && (
                          <label className="store-compare-check">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => toggleCompare(s.id)}
                            />
                            <span>Comparer</span>
                          </label>
                        )}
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
                        {rec.duration} · {formatFCFA(rec.basePrice)}
                      </span>
                    </span>
                    <ArrowRight
                      size={15}
                      className="shrink-0 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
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
