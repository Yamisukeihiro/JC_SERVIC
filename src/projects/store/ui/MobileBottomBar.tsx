import { trackStoreEvent } from '../domain/analytics';
import React, { useEffect, useState } from 'react';
import { Home, Grid2X2, ShoppingBag, MessageCircle } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { whatsappUrl } from '../../../config/business';

export const MobileBottomBar: React.FC = () => {
  const { cartCount, setIsCartOpen } = useApp();

  const [current, setCurrent] = useState<string>();

  useEffect(() => {
    // Follow the section under the sticky header, including ordinary scrolling.
    if (typeof IntersectionObserver === 'undefined') return;
    const sections = ['accueil', 'catalogue'].map(id => document.getElementById(id));
    let observer: IntersectionObserver;
    const observe = () => {
      observer?.disconnect();
      // Keep a narrow band just below the header even after rotation.
      const bottom = Math.max(0, window.innerHeight - 97);
      observer = new IntersectionObserver(() => {
        const visible = sections.find(section => {
          const rect = section?.getBoundingClientRect();
          return rect && rect.top <= 96 && rect.bottom > 96;
        });
        setCurrent(visible?.id);
      }, { rootMargin: `-96px 0px -${bottom}px 0px` });
      for (const section of sections) if (section) observer.observe(section);
    };
    observe();
    window.addEventListener('resize', observe);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', observe);
    };
  }, []);

  return (
    <nav className="store-mobile-bar" aria-label="Navigation rapide">
      <a href="#accueil" aria-current={current === 'accueil' ? 'location' : undefined}>
        <Home size={20} aria-hidden="true" />
        <span>Accueil</span>
      </a>
      <a href="#catalogue" aria-current={current === 'catalogue' ? 'location' : undefined} onClick={() => window.dispatchEvent(new Event('jc:catalogue'))}>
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
        onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'mobile_bar' })}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={20} aria-hidden="true" />
        <span>WhatsApp</span>
      </a>
    </nav>
  );
};
