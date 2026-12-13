import { useMemo } from 'react';
import { ArrowRight, ArrowUpRight, Headphones, Search, Sparkles, Tag } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { activePromotionsSummary, STORE_BUDGET_TIERS } from '../domain/storeCatalogue';
import type { ServiceCategory } from '../../../types';

import { useStoreMobile } from './MobileBottomBar';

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

export function HeroSection() {
  const mobile = useStoreMobile();
  const { catalogue } = useApp();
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
            {mobile ? (
              <>
                <p className="edition-intro">Comparez les abonnements, logiciels et accessoires en FCFA.</p>
                <div className="edition-actions">
                  <a href="#catalogue" className="edition-primary">
                    Explorer le catalogue <ArrowRight size={17} aria-hidden="true" />
                  </a>
                </div>
              </>
            ) : (
              <>
                <p className="edition-intro">
                  Comparez les abonnements, logiciels et accessoires en FCFA.
                </p>
                <div className="edition-actions">
                  <a href="#catalogue" className="edition-primary">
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
                    <a
                      href="#promotions"
                      className="edition-text-link !text-[var(--jc-amber-text)]"
                    >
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
              </>
            )}
          </div>
          <div className="edition-portrait">
            <img
              src="/editorial/ecoute-1280.webp"
              srcSet="/editorial/ecoute-720.webp 720w, /editorial/ecoute-1280.webp 1280w"
              sizes="(max-width: 740px) 100vw, 48vw"
              fetchPriority="high"
              width="1280"
              height="848"
              alt="Une jeune femme en chemise ocre écoute de la musique au casque, les yeux fermés au soleil."
            />
            {!mobile && (
              <button type="button" onClick={() => exploreCategory('music')}>
                <Headphones size={16} aria-hidden="true" /> Explorer la musique{' '}
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {!mobile && (
          <>
            <FeaturedServices />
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
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--jc-amber)] hover:text-[var(--jc-amber-text)] text-xs font-semibold text-[var(--text-main)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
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
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--jc-amber)] font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-main)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export function FeaturedServices({ onChoose }: { onChoose?: () => void }) {
  const { catalogue, setSelectedServiceModal } = useApp();
  return (
    <div className="edition-featured" aria-label="Accès direct aux plateformes">
      {featured.map(({ id, name, topic }) => {
        const offer = catalogue.find((s) => s.id === id);
        return (
          offer && (
            <button
              key={id}
              type="button"
              aria-label={'Découvrir ' + name}
              onClick={() => {
                onChoose?.();
                setSelectedServiceModal(offer);
              }}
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
  );
}
