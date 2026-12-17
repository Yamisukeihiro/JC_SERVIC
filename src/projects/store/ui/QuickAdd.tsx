import { Plus } from 'lucide-react';
import type { Service } from '../../../types';
import { whatsappOnly } from '../../../domain/catalogue';
import { useApp } from '../context/AppContext';

export function QuickAdd({ service, duration, className }: {
  service: Service;
  duration: string;
  className: string;
}) {
  const { cart, addToCart, isCartOpen, setIsCartOpen, catalogueCanOrder } = useApp();
  if (whatsappOnly(service)) return null;
  const inCart = cart.some(item => item.service.id === service.id && item.selectedDuration === duration);
  const label = duration.replace(/ \((?:365 jours|Remise|-\d+%)\)$/, '');
  return (
    <button
      type="button"
      className={'store-quick-add ' + className}
      aria-label={(inCart ? 'Voir dans le panier ' : 'Ajouter au panier ') + service.name + ' (' + duration + ')'}
      title={(inCart ? 'Voir dans le panier' : 'Ajouter au panier') + ' (' + duration + ')'}
      disabled={!catalogueCanOrder || isCartOpen || service.availability === 'unavailable'}
      onClick={() => {
        if (!inCart) addToCart(service, duration, true);
        setIsCartOpen(true);
      }}
    >
      {!inCart && <Plus size={15} aria-hidden />}
      {inCart ? 'Voir au panier' : 'Ajouter'} · {label}
    </button>
  );
}
