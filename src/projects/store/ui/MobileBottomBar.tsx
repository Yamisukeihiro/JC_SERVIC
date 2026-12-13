import React, { useSyncExternalStore } from 'react';
import { Home, Grid2X2, ShoppingBag, MessageCircle } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { whatsappUrl } from '../../../config/business';

// Keep the same breakpoint as the existing Store bottom bar.
const phones = window.matchMedia('(max-width: 700px)');
function subscribe(notify: () => void) {
  phones.addEventListener('change', notify);
  return () => phones.removeEventListener('change', notify);
}
const matches = () => phones.matches;
export function useStoreMobile() {
  return useSyncExternalStore(subscribe, matches);
}

export const MobileBottomBar: React.FC = () => {
  const { cartCount, setIsCartOpen } = useApp();

  return (
    <nav className="store-mobile-bar" aria-label="Navigation rapide">
      <a href="#accueil">
        <Home size={20} aria-hidden="true" />
        <span>Accueil</span>
      </a>
      <a href="#catalogue">
        <Grid2X2 size={20} aria-hidden="true" />
        <span>Catalogue</span>
      </a>
      <button
        type="button"
        aria-label={`Ouvrir le panier (${cartCount} article${cartCount > 1 ? 's' : ''})`}
        onClick={() => setIsCartOpen(true)}
      >
        <span className="store-mobile-bag">
          <ShoppingBag size={20} aria-hidden="true" />
          {cartCount > 0 && <b>{cartCount}</b>}
        </span>
        <span>Panier</span>
      </button>
      <a
        href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={20} aria-hidden="true" />
        <span>WhatsApp</span>
      </a>
    </nav>
  );
};
