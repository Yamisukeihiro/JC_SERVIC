import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Home, Grid2X2, ShoppingBag, Headset } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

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
  const { cartCount, setIsCartOpen, isCartOpen } = useApp();
  const [area, setArea] = useState('accueil');
  useEffect(() => {
    const sections = ['assistance', 'catalogue'].map((id) => document.getElementById(id));
    const sync = () => {
      const current = sections.find((el) => el && el.getBoundingClientRect().top <= 90);
      setArea(current?.id ?? 'accueil');
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, []);
  const current = (id: string) => (!isCartOpen && area === id ? 'location' : undefined);

  return (
    <nav className="store-mobile-bar" aria-label="Navigation rapide">
      <a href="#accueil" aria-current={current('accueil')}>
        <Home size={20} aria-hidden="true" />
        <span>Accueil</span>
      </a>
      <a href="#catalogue" aria-current={current('catalogue')}>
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
      <a href="#assistance" aria-current={current('assistance')}>
        <Headset size={20} aria-hidden="true" />
        <span>Assistance</span>
      </a>
    </nav>
  );
};
