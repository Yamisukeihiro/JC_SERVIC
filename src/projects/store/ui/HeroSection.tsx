import { useMemo, useState, useSyncExternalStore } from 'react';
import { trackStoreEvent } from '../domain/analytics';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import type { ServiceCategory } from '../../../types';
import {
  ArrowRight,
  ArrowUpRight,
  Headphones,
  Search,
  Sparkles,
  Tag,
  BookOpen,
  ChevronRight,
  Cloud,
  Compass,
  Film,
  LayoutGrid,
  Palette,
  Smartphone,
  SlidersHorizontal,
  Wallet,
  ArrowLeft,
} from 'lucide-react';
import {
  activePromotionsSummary,
  STORE_BUDGET_TIERS,
  browseStore,
  defaultFilters,
  type StoreGroup,
} from '../domain/storeCatalogue';
import { formatFCFA } from '../../../data/services';
import { promotionFor } from '../../../domain/catalogue';

const mobileQuery = '(max-width: 700px)';
function subscribeMobile(notify: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}
export function useMobileStore() {
  return useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  );
}
export function HeroSection() {
  return useMobileStore() ? <MobileHome /> : <DesktopHome />;
}

const modes = [
  { name: 'Sélection', heading: 'Nos essentiels', icon: LayoutGrid },
  { name: 'Budget', heading: 'Votre budget', icon: Wallet },
  { name: 'Besoin', heading: 'Quel est votre besoin ?', icon: Compass },
];
const limits = [2000, 3000, 5000, 10000, 15000, 25000];
const needs: { label: string; categories: ServiceCategory[]; icon: typeof Film }[] = [
  { label: 'Regarder des films', categories: ['streaming'], icon: Film },
  { label: 'Écouter de la musique', categories: ['music'], icon: Headphones },
  { label: 'Étudier ou travailler', categories: ['ai', 'training', 'office'], icon: BookOpen },
  { label: 'Créer des visuels', categories: ['design'], icon: Palette },
  { label: 'Stocker et protéger', categories: ['storage'], icon: Cloud },
  { label: 'Trouver des accessoires', categories: ['accessories'], icon: Smartphone },
];
const essentials = ['netflix', 'spotify', 'chatgpt', 'canva', 'prime', 'capcut'];
const labels: Record<string, [string, string]> = {
  netflix: ['Netflix', 'Premium UHD 4K'],
  spotify: ['Spotify', 'Premium'],
  chatgpt: ['ChatGPT', 'Plus & Pro'],
  canva: ['Canva Pro', 'Éducation / Équipe'],
  prime: ['Prime Video', 'HD'],
  capcut: ['CapCut Pro', 'Montage vidéo'],
};

export function MobileOffer({
  group,
  inCatalogue = false,
}: {
  group: StoreGroup;
  inCatalogue?: boolean;
}) {
  const { setSelectedServiceModal } = useApp();
  const { service, option, price } = group.first;
  const [name, topic] = labels[group.id] ?? [group.title, ''];
  const sub = inCatalogue && group.matches.length > 1 ? group.matches.length + ' variantes' : topic;
  const priceId = (inCatalogue ? 'catalogue-price-' : 'v5-price-') + group.id;
  const period =
    option.label === '1 mois'
      ? '/ mois'
      : option.label === '1 an (365 jours)'
        ? '/ an'
        : option.label;
  const promo = promotionFor(service, option);
  return (
    <button
      type="button"
      className="v5-offer"
      aria-label={inCatalogue ? 'Voir l’offre ' + group.title : 'Découvrir ' + name}
      aria-describedby={priceId}
      onClick={() => setSelectedServiceModal(service, option.label)}
    >
      <BrandIconBadge iconKey={service.iconKey} logoUrl={service.logoUrl} size="md" />
      <span>
        <strong>{name}</strong>
        {sub && <small>{sub}</small>}
        {inCatalogue && promo && <small className="v5-promo">{promo.promotionName}</small>}
        {service.availability === 'unavailable' && <small>Indisponible</small>}
      </span>
      <span className="v5-price" id={priceId}>
        {promo && (
          <small>
            <s>{formatFCFA(promo.regularPrice)}</s>
          </small>
        )}
        <strong>
          {group.matches.length > 1 && 'Dès '}
          {formatFCFA(price)}
        </strong>
        <small>{period}</small>
      </span>
      {!inCatalogue && <ChevronRight aria-hidden size={15} />}
    </button>
  );
}

function MobileHome() {
  const { catalogue, catalogueCanOrder, catalogueStatus } = useApp();
  const [mode, setMode] = useState(0);
  const [budget, setBudget] = useState<number | null>(null);
  const [need, setNeed] = useState<(typeof needs)[number]>();
  const [search, setSearch] = useState('');
  const query = search.trim();
  const available = useMemo(
    () => catalogue.filter((s) => s.availability !== 'unavailable'),
    [catalogue],
  );
  const results = useMemo(() => {
    const items =
      !query && need
        ? available.filter((s) => need.categories.includes(s.category) && s.iconKey !== 'snapchat')
        : available;
    const groups = browseStore(items, { ...defaultFilters, query, budget: query ? null : budget });
    if (query || budget || need) return groups;
    const picks = essentials.flatMap((id) => groups.filter((g) => g.id === id));
    return picks.length ? picks : groups.slice(0, 6);
  }, [available, query, budget, need]);
  const heading = query
    ? 'Résultats'
    : budget
      ? 'Jusqu’à ' + formatFCFA(budget)
      : (need?.label ?? modes[mode].heading);
  const choosing = !query && !budget && !need;
  const reset = (index: number) => {
    setMode(index);
    setSearch('');
    setNeed(undefined);
    setBudget(null);
  };
  function openCatalogue(action: 'search' | 'filters' | 'all') {
    window.dispatchEvent(
      new CustomEvent('jc:catalogue', {
        detail: {
          source: 'hero',
          query: action === 'all' ? '' : query,
          filters: action === 'filters',
        },
      }),
    );
    if (action === 'all') return;
    const node = document.querySelector<HTMLElement>(
      action === 'filters' ? '.v5-filter-button' : '#catalogue-search',
    );
    node?.focus({ preventScroll: true });
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  return (
    <section id="accueil" className="v5-home store-shell" aria-labelledby="cover-title">
      <div className="v5-hero">
        <img
          src="/editorial/ecoute-720.webp"
          alt=""
          fetchPriority="high"
          width="720"
          height="477"
        />
        <div>
          <p>JC Services · Burkina Faso</p>
          <h1 id="cover-title">
            Vos plateformes,
            <br />
            <em>votre univers.</em>
          </h1>
        </div>
      </div>
      <form
        className="v5-search"
        role="search"
        aria-label="Recherche rapide"
        onSubmit={(e) => {
          e.preventDefault();
          openCatalogue('search');
        }}
      >
        <button type="submit" aria-label="Rechercher une offre">
          <Search size={20} />
        </button>
        <input
          type="search"
          placeholder="Netflix, Spotify, ChatGPT…"
          aria-label="Rechercher une plateforme"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          type="button"
          aria-label="Ouvrir les filtres du catalogue"
          onClick={() => openCatalogue('filters')}
        >
          <SlidersHorizontal size={19} />
        </button>
      </form>
      <div className="v5-main">
        <div className="v5-modes" role="group" aria-label="Parcourir les offres">
          {modes.map(({ name, icon: Icon }, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={!query && mode === i}
              onClick={() => reset(i)}
            >
              <Icon size={16} aria-hidden />
              {name}
            </button>
          ))}
        </div>
        <div className="v5-heading">
          <h2 aria-live="polite">{heading}</h2>
          <a
            href="#catalogue"
            aria-label="Explorer le catalogue"
            onClick={() => openCatalogue('all')}
          >
            Tout voir <ArrowRight size={16} aria-hidden />
          </a>
        </div>
        {!choosing && (
          <button type="button" className="v5-back" onClick={() => reset(mode)}>
            <ArrowLeft size={16} aria-hidden />
            {query ? 'Effacer ma recherche' : budget ? 'Changer de budget' : 'Changer de besoin'}
          </button>
        )}
        {!catalogueCanOrder ? (
          <p role="status">
            {catalogueStatus === 'loading'
              ? 'Vérification des offres…'
              : 'Tarifs indisponibles. Actualisez la page pour réessayer.'}
          </p>
        ) : choosing && mode === 1 ? (
          <div className="v5-budgets">
            {limits.map((max) => {
              const count = browseStore(available, { ...defaultFilters, budget: max }).reduce(
                (sum, g) => sum + g.matches.length,
                0,
              );
              return (
                <button
                  key={max}
                  type="button"
                  onClick={() => {
                    trackStoreEvent('view_catalogue', { source: 'budget' });
                    setBudget(max);
                  }}
                >
                  <span>
                    Jusqu’à <ArrowUpRight size={16} aria-hidden />
                  </span>
                  <strong>{formatFCFA(max)}</strong>
                  <small>
                    {count} offre{count !== 1 && 's'}
                  </small>
                </button>
              );
            })}
          </div>
        ) : choosing && mode === 2 ? (
          <div className="v5-needs">
            {needs.map((item) => (
              <button key={item.label} type="button" onClick={() => setNeed(item)}>
                <span>
                  <item.icon size={20} aria-hidden />
                </span>
                {item.label}
                <ChevronRight size={17} aria-hidden />
              </button>
            ))}
          </div>
        ) : results.length ? (
          <div className="v5-list">
            {results.map((group) => (
              <MobileOffer key={group.id} group={group} />
            ))}
          </div>
        ) : (
          <p role="status">Aucune offre disponible. Essayez un autre choix.</p>
        )}
      </div>
    </section>
  );
}

const featured = [
  { id: 'netflix', name: 'Netflix', topic: 'Films & séries' },
  { id: 'spotify', name: 'Spotify', topic: 'Musique' },
  { id: 'chatgpt', name: 'ChatGPT', topic: 'Intelligence artificielle' },
  { id: 'canva', name: 'Canva', topic: 'Création' },
];

const universeShortcuts: { id: ServiceCategory; label: string }[] = [
  { id: 'streaming', label: 'Streaming' },
  { id: 'music', label: 'Musique' },
  { id: 'ai', label: 'IA' },
  { id: 'design', label: 'Création' },
  { id: 'office', label: 'Bureautique' },
  { id: 'storage', label: 'Stockage' },
  { id: 'accessories', label: 'Accessoires' },
];

function DesktopHome() {
  const { setSelectedServiceModal, catalogue } = useApp();
  const activePromos = useMemo(() => activePromotionsSummary(catalogue), [catalogue]);

  function searchOffer() {
    const field = document.getElementById('catalogue-search');
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  }

  function exploreCategory(category: ServiceCategory) {
    window.dispatchEvent(new CustomEvent('jc:category', { detail: category }));
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start' });
  }

  function exploreBudget(max: number) {
    trackStoreEvent('view_catalogue', { source: 'budget' });
    window.dispatchEvent(new CustomEvent('jc:budget', { detail: max }));
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start' });
  }

  return (
    <section id="accueil" className="edition-opening" aria-labelledby="cover-title">
      <div className="store-shell">
        <div className="edition-cover">
          <div className="edition-cover-copy">
            <p className="edition-eyebrow">
              <span aria-hidden="true" />
              JC Services · Burkina Faso
            </p>
            <h1 id="cover-title">
              Vos plateformes,
              <br />
              <em>votre univers.</em>
            </h1>
            <p className="edition-intro">
              Comparez les abonnements, logiciels et accessoires en FCFA.
            </p>
            <div className="edition-actions">
              <a
                href="#catalogue"
                className="edition-primary"
                onClick={() => trackStoreEvent('view_catalogue', { source: 'hero' })}
              >
                Explorer le catalogue <ArrowRight size={17} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="edition-text-link jc-search-shortcut"
                onClick={searchOffer}
              >
                <Search size={15} aria-hidden="true" /> Rechercher une offre
              </button>
              {activePromos.length > 0 && (
                <a href="#promotions" className="edition-text-link !text-[var(--jc-amber-text)]">
                  <Tag size={15} aria-hidden="true" /> {activePromos.length} promo
                  {activePromos.length > 1 ? 's' : ''} en cours
                </a>
              )}
            </div>
            <p className="edition-trust-line">
              <span>
                <strong>{catalogue.length} offres</strong> référencées en FCFA
              </span>
              <span aria-hidden="true">·</span>
              <span>Wave, Orange Money, Moov Money &amp; MTN MoMo</span>
              <span aria-hidden="true">·</span>
              <span>Vérification manuelle avant livraison</span>
            </p>
          </div>
          <div className="edition-portrait">
            <img
              src="/editorial/ecoute-1280.webp"
              srcSet="/editorial/ecoute-720.webp 720w, /editorial/ecoute-1280.webp 1280w"
              sizes="(max-width: 740px) 100vw, 48vw"
              decoding="async"
              fetchPriority="high"
              width="1280"
              height="848"
              alt="Une jeune femme en chemise ocre écoute de la musique au casque, les yeux fermés au soleil."
            />
            <button type="button" onClick={() => exploreCategory('music')}>
              <Headphones size={16} aria-hidden="true" /> Explorer la musique{' '}
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="edition-featured" aria-label="Accès direct aux plateformes">
          {featured.map(({ id, name, topic }) => {
            const offer = catalogue.find((s) => s.id === id);
            return (
              offer && (
                <button
                  key={id}
                  type="button"
                  aria-label={'Découvrir ' + name}
                  onClick={() => setSelectedServiceModal(offer)}
                >
                  <BrandIconBadge iconKey={offer.iconKey} logoUrl={offer.logoUrl} size="md" />
                  <span>
                    <small>{topic}</small>
                    <strong>{name}</strong>
                  </span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              )
            );
          })}
        </div>

        <div
          className="mt-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 py-3.5 border-b border-[var(--border-subtle)]"
          aria-label="Raccourcis par univers et budget"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto md:overflow-visible md:flex-wrap no-scrollbar pb-1 md:pb-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)] shrink-0 mr-1.5">
              Univers
            </span>
            {universeShortcuts.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => exploreCategory(u.id)}
                className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--jc-amber)] hover:text-[var(--jc-amber-text)] text-sm font-semibold text-[var(--text-main)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {u.label}
              </button>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-muted)] shrink-0 mr-1.5 inline-flex items-center gap-1">
              <Sparkles size={12} className="text-[var(--jc-amber)]" aria-hidden="true" />
              Budgets
            </span>
            {STORE_BUDGET_TIERS.map((tier) => (
              <button
                key={tier.max}
                type="button"
                onClick={() => exploreBudget(tier.max)}
                className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--jc-amber)] font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-main)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {tier.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
