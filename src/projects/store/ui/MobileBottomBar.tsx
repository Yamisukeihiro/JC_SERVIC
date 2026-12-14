import { trackStoreEvent } from '../domain/analytics';
import React from 'react';
import { Home, Grid2X2, ShoppingBag, MessageCircle } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { whatsappUrl } from '../../../config/business';

export const MobileBottomBar: React.FC = () => {
  const { cartCount, setIsCartOpen } = useApp();

  return (
    <nav className="store-mobile-bar" aria-label="Navigation rapide">
      <a href="#accueil">
        <Home size={20} aria-hidden="true" />
        <span>Accueil</span>
      </a>
      <a href="#catalogue" onClick={() => window.dispatchEvent(new Event('jc:catalogue'))}>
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
