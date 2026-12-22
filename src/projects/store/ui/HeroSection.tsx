import { useMemo, useSyncExternalStore } from 'react';
import { trackStoreEvent } from '../domain/analytics';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import type { ServiceCategory } from '../../../types';
import {
  ArrowRight,
  ArrowUpRight,
  Headphones,
  Search,
  ShieldCheck,
  BadgeCheck,
  MessageCircle,
  Tag,
  Compass,
  Wallet,
} from 'lucide-react';
import { activePromotionsSummary, STORE_BUDGET_TIERS } from '../domain/storeCatalogue';
import { formatFCFA } from '../../../data/services';
import { baseUnitPriceFor, durationOptions, whatsappOnly } from '../../../domain/catalogue';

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
    () => false
  );
}
export function HeroSection() {
  return useMobileStore() ? <MobileHome /> : <DesktopHome />;
}

function MobileHome() {
  return (
    <section id="accueil" className="v5-home store-shell" aria-labelledby="cover-title">
      <div className="v5-hero">
        <img
          src="/editorial/ecoute-720.webp"
          alt="Une jeune femme écoute de la musique au casque au soleil."
          fetchPriority="high"
          width="720"
          height="477"
        />
        <div className="v5-hero-content">
          <p className="v5-hero-kicker">JC Services · Burkina Faso</p>
          <h1 id="cover-title">
            Vos plateformes,
            <br />
            <em>votre univers.</em>
          </h1>
          <p className="v5-hero-lead">
            Streaming, IA et logiciels en FCFA, confirmés sur WhatsApp.
          </p>
          <a
            href="#catalogue"
            className="v5-hero-cta"
            aria-label="Explorer le catalogue"
            onClick={() =>
              window.dispatchEvent(new CustomEvent('jc:catalogue', { detail: { source: 'hero' } }))
            }
          >
            Parcourir les offres <ArrowRight size={17} aria-hidden />
          </a>
        </div>
      </div>
      <p className="v54-mobile-note">
        <MessageCircle size={16} aria-hidden /> Tarifs en FCFA · Sans prélèvement automatique
      </p>
    </section>
  );
}

const featured = [
  { id: 'netflix', name: 'Netflix' },
  { id: 'spotify', name: 'Spotify' },
  { id: 'chatgpt', name: 'ChatGPT' },
  { id: 'canva', name: 'Canva' },
];

function pricePeriod(label: string) {
  if (label === '1 mois') return 'mois';
  if (label === '1 an (365 jours)' || label === '1 an') return 'an';
  return label.split(' (')[0];
}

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
  const { setSelectedServiceModal, catalogue, catalogueCanOrder } = useApp();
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
              Streaming, IA et logiciels en FCFA. Choisissez une offre et finalisez votre commande sur WhatsApp.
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
            </div>
            <ul className="v54-assurances">
              <li>
                <Wallet size={18} aria-hidden /> Prix en FCFA
              </li>
              <li>
                <ShieldCheck size={18} aria-hidden /> Sans prélèvement automatique
              </li>
              <li>
                <BadgeCheck size={18} aria-hidden /> Assistance sur WhatsApp
              </li>
            </ul>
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
            {activePromos.length > 0 ? (
              <a href="#promotions">
                <Tag size={16} aria-hidden /> Voir les promotions <ArrowUpRight size={15} aria-hidden />
              </a>
            ) : (
              <button type="button" onClick={() => exploreCategory('music')}>
                <Headphones size={16} aria-hidden /> Explorer la musique{' '}
                <ArrowUpRight size={15} aria-hidden />
              </button>
            )}
          </div>
        </div>

        <div className="edition-featured" aria-label="Accès direct aux plateformes">
          {featured.map(({ id, name }) => {
            const offer = catalogue.find((s) => s.id === id);
            if (!offer || offer.availability === 'unavailable') return null;
            const option = durationOptions(offer)[0];
            const canQuote = catalogueCanOrder && option && !whatsappOnly(offer);
            return (
              <button
                key={id}
                type="button"
                aria-label={'Découvrir ' + name}
                aria-describedby={'featured-price-' + id}
                onClick={() => {
                  trackStoreEvent('click_hero_featured', { offer_id: id });
                  setSelectedServiceModal(offer, option?.label);
                }}
              >
                <BrandIconBadge iconKey={offer.iconKey} logoUrl={offer.logoUrl} size="md" />
                <span>
                  <strong>{id === 'chatgpt' ? 'ChatGPT · partagé' : offer.name}</strong>
                  <small id={'featured-price-' + id}>
                    {canQuote
                      ? formatFCFA(baseUnitPriceFor(offer)) + ' / ' + pricePeriod(option.label)
                      : 'Voir les formules'}
                  </small>
                </span>
                <ArrowUpRight size={16} aria-hidden />
              </button>
            );
          })}
        </div>

        <div className="v54-shortcuts">
          <div role="group" aria-label="Budgets">
            <span>
              <Wallet size={17} aria-hidden /> Budgets
            </span>
            {STORE_BUDGET_TIERS.map(({ max, label }) => (
              <button key={max} type="button" aria-label={label} onClick={() => exploreBudget(max)}>
                ≤ {formatFCFA(max)}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Univers">
            <span>
              <Compass size={17} aria-hidden /> Univers
            </span>
            {universeShortcuts.map(({ id, label }) => (
              <button key={id} type="button" onClick={() => exploreCategory(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
