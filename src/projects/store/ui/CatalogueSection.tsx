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
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatFCFA } from '../../../data/services';
import { CATEGORIES, type SortOrder } from '../../../domain/catalogueSearch';
import {
  browseStore,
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

export const CatalogueSection: React.FC = () => {
  const { setSelectedServiceModal, selectedServiceModal, showToast, catalogue, catalogueStatus } =
    useApp();
  const allowed = useMemo(() => [...new Set(catalogue.map((s) => familyOf(s).id))], [catalogue]);
  const [filter, setFilter] = useState<StoreFilters>(defaultFilters);
  const [limit, setLimit] = useState(8);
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
    const handler = (e: Event) => {
      const category = (e as CustomEvent).detail;
      if (groups.some((c) => c.id === category)) selectCategory(category);
    };
    window.addEventListener('jc:category', handler);
    return () => window.removeEventListener('jc:category', handler);
  }, []);

  const results = useMemo(
    () => browseStore(catalogue, { ...filter, favorites }),
    [filter, favorites, catalogue]
  );

  const suggestions = useMemo(
    () =>
      filter.query.trim()
        ? browseStore(catalogue, { ...defaultFilters, query: filter.query }).slice(0, 5)
        : [],
    [filter.query, catalogue]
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
    filter.favoritesOnly;

  return (
    <section id="catalogue" className="store-section store-catalogue">
      <div className="store-shell">
        <div className="store-section-heading">
          <div>
            <p className="store-overline">Abonnements &amp; accessoires</p>
            <h2>Explorez le catalogue.</h2>
            <p>
              {catalogue.length} offres, regroupées en {allowed.length} fiches. Comparez les durées
              et tarifs en FCFA.
            </p>
          </div>
          <a className="edition-text-link" href="/offres/">
            Toutes les fiches <ArrowUpRight size={16} aria-hidden="true" />
          </a>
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
                placeholder="Rechercher Netflix, Canva, ChatGPT, AirPods…"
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
                {suggestions.map((g) => (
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
                    <span>{g.title}</span>
                    <span className="text-xs font-bold tabular-nums text-[var(--text-muted)]">
                      {formatFCFA(g.first.price)}
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                ))}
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
              <label className="store-filter-field">
                Budget maximum
                <select
                  value={filter.budget ?? ''}
                  onChange={(e) => update({ budget: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Sans limite</option>
                  {[2000, 5000, 10000, 15000, 25000, 50000, 70000].map((n) => (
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
                <button
                  type="button"
                  className="store-action store-action-outline"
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

              <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <Info size={14} className="shrink-0 text-[var(--jc-amber-text)]" aria-hidden="true" />
                <span>Disponibilité et modalités confirmées avant règlement.</span>
              </p>
            </div>

            {!results.length ? (
              <div className="store-empty">
                <Search size={30} aria-hidden="true" />
                <h3>Aucune offre trouvée</h3>
                <p>Essayez un autre budget, une durée ou un mot-clé.</p>
                <button type="button" onClick={reset} className="store-action store-action-dark">
                  Tout afficher
                </button>
              </div>
            ) : (
              <div className="store-product-grid">
                {results.slice(0, limit).map((g) => {
                  const s = g.first.service;
                  const isFav = favorites.includes(g.id);
                  const isCompared = compare.includes(s.id);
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

                        <div className="pt-2 border-t border-[var(--border-subtle)] mt-auto">
                          <div className="store-product-price">
                            {g.matches.length > 1 && <small>À partir de</small>}
                            <strong className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]">
                              {formatFCFA(g.first.price)}
                            </strong>
                            <small>/ {g.first.option.label}</small>
                          </div>

                          {s.availability === 'available' && (
                            <p className="text-[11px] font-semibold text-[var(--jc-ok-fg)] mt-1">
                              Disponible
                            </p>
                          )}
                          {s.availability === 'unavailable' && (
                            <p className="text-[11px] font-semibold text-[var(--jc-danger-fg)] mt-1">
                              Indisponible
                            </p>
                          )}
                        </div>

                        <div className="store-product-actions">
                          <button
                            type="button"
                            className="store-action store-action-dark"
                            onClick={() => setSelectedServiceModal(s, g.first.option.label)}
                          >
                            Voir l’offre <ArrowRight size={15} aria-hidden="true" />
                          </button>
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
