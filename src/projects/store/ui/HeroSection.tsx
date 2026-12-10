import { ArrowRight, ArrowUpRight, Headphones, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SERVICES_DATA } from '../../../data/services';
import { BrandIconBadge } from '../../../components/ServiceIcons';

const featured = [
  { id: 'netflix', name: 'Netflix', topic: 'Films & séries' },
  { id: 'spotify', name: 'Spotify', topic: 'Musique' },
  { id: 'chatgpt', name: 'ChatGPT', topic: 'Intelligence artificielle' },
  { id: 'canva', name: 'Canva', topic: 'Création' },
];

export function HeroSection() {
  const { setSelectedServiceModal } = useApp();
  function searchOffer() { const field=document.getElementById('catalogue-search');field?.scrollIntoView({block:'center'});field?.focus({preventScroll:true}); }
  function exploreMusic() {
    window.dispatchEvent(new CustomEvent('jc:category', { detail: 'music' }));
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start' });
  }

  return (
    <section id="accueil" className="edition-opening" aria-labelledby="cover-title">
      <div className="store-shell">
        <div className="edition-cover">
          <div className="edition-cover-copy">
            <p className="edition-eyebrow"><span aria-hidden="true" />La boutique numérique</p>
            <h1 id="cover-title">Vos plateformes,<br /><em>votre univers.</em></h1>
            <p className="edition-intro">Abonnements numériques et accessoires : cinéma, musique, intelligence artificielle et création. Comparez les formules en FCFA, puis commandez avec JC Services.</p>
            <div className="edition-actions">
              <a href="#catalogue" className="edition-primary">Trouver mon abonnement <ArrowRight size={18} /></a>
              <button type="button" className="edition-text-link jc-search-shortcut" onClick={searchOffer}><Search size={16}/> Rechercher une offre</button>
            </div>
          </div>
          <div className="edition-portrait">
            <img src="/editorial/ecoute-1280.webp" srcSet="/editorial/ecoute-720.webp 720w, /editorial/ecoute-1280.webp 1280w" sizes="(max-width: 740px) 100vw, 48vw" fetchPriority="high" width="1280" height="848" alt="Une jeune femme en chemise ocre écoute de la musique au casque, les yeux fermés au soleil." />
            <button type="button" onClick={exploreMusic}><Headphones size={17} /> Explorer la musique <ArrowUpRight size={15} /></button>
          </div>
        </div>
        <div className="edition-featured" aria-label="Accès direct aux plateformes">
          {featured.map(({ id, name, topic }) => {
            const offer = SERVICES_DATA.find(s => s.id === id);
            return offer && <button key={id} type="button" aria-label={'Découvrir ' + name} onClick={() => setSelectedServiceModal(offer)}>
              <BrandIconBadge iconKey={offer.iconKey} size="md" />
              <span><small>{topic}</small><strong>{name}</strong></span>
              <ArrowUpRight size={17} />
            </button>;
          })}
        </div>
      </div>
    </section>
  );
}
