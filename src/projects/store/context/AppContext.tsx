import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { Service, CartItem, PaymentMethodId } from '../../../types';
import {createManagerClient} from '../../manager/domain/client';
import {parseDynamicCatalogue} from '../domain/dynamicCatalogue';
import { SERVICES_DATA } from '../../../data/services';
import { addCartItem, cartTotals, makeCartItem, restoreCart, serializeCart, updateCartQuantity } from '../../../domain/cart';
import { resolveDuration } from '../../../domain/catalogue';
import { readStorage, writeStorage } from '../../../domain/storage';

interface AppContextType {
  catalogue: Service[];
  catalogueStatus: 'loading'|'ready'|'unavailable';
  isDarkMode: boolean;
  toggleDarkMode: () => void;
  cart: CartItem[];
  addToCart: (service: Service, duration?: string) => void;
  removeFromCart: (serviceId: string, duration?: string) => void;
  updateQuantity: (serviceId: string, duration: string, delta: number) => void;
  clearCart: () => void;
  cartCount: number;
  cartTotal: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  selectedPayment: PaymentMethodId | null;
  setSelectedPayment: (method: PaymentMethodId | null) => void;
  selectedServiceModal: Service | null;
  setSelectedServiceModal: (service: Service | null, duration?: string) => void;
  initialProductDuration: string | undefined;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Dark Mode State with persistence and initial check
  const [isDarkMode, setIsDarkMode] = useState(() => readStorage('jc_theme') === 'dark');

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
      writeStorage('jc_theme', 'dark');
      document.body.style.backgroundColor = 'var(--bg-main)';
      document.body.style.color = 'var(--text-main)';
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
      writeStorage('jc_theme', 'light');
      document.body.style.backgroundColor = 'var(--bg-main)';
      document.body.style.color = 'var(--text-main)';
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  const [catalogue,setCatalogue]=useState<Service[]>(SERVICES_DATA);
  const [catalogueStatus,setCatalogueStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
  const initialCart=useRef(readStorage('jc_cart'));
  const cartTouched=useRef(false);
  // 2. Cart State
  const [cart, setCart] = useState<CartItem[]>(() => restoreCart(readStorage('jc_cart'), SERVICES_DATA));
  useEffect(() => {if(catalogueStatus==='ready'||cartTouched.current)writeStorage('jc_cart',serializeCart(cart));}, [cart,catalogueStatus]);

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<PaymentMethodId | null>(null);
  const [selectedServiceModal, setProduct] = useState<Service | null>(()=>{const id=new URLSearchParams(window.location.search).get('offre');return SERVICES_DATA.find(s=>s.id===id)??null});
  const [initialProductDuration, setInitialProductDuration] = useState<string>(()=>{const params=new URLSearchParams(window.location.search);const service=SERVICES_DATA.find(s=>s.id===params.get('offre'));return service?resolveDuration(service,params.get('duree')??undefined)?.label??'':''});
  const setSelectedServiceModal = (service: Service | null, duration?: string) => {setInitialProductDuration(duration??'');setProduct(service);const url=new URL(window.location.href);if(url.searchParams.has('offre')){url.searchParams.delete('offre');url.searchParams.delete('duree');window.history.replaceState(null,'',url.pathname+url.search+url.hash)}};

  useEffect(()=>{
    const client=createManagerClient(false);let live=true;const controller=new AbortController();
    if(!client){setCatalogueStatus('unavailable');return;}
    const timer=window.setTimeout(()=>controller.abort(),8000);
    void(async()=>{try{const r=await client.rpc('jc_public_manager_offers_v2').abortSignal(controller.signal);if(r.error)throw Error();const extra=parseDynamicCatalogue(r.data);if(!live)return;const all=[...SERVICES_DATA,...extra];setCatalogue(all);if(!cartTouched.current)setCart(restoreCart(initialCart.current,all));const params=new URLSearchParams(window.location.search);const entry=extra.find(s=>s.id===params.get('offre'));if(entry){setProduct(entry);setInitialProductDuration(resolveDuration(entry,params.get('duree')??undefined)?.label??'')}setCatalogueStatus('ready')}catch{if(live)setCatalogueStatus('unavailable')}finally{window.clearTimeout(timer)}})();
    return()=>{live=false;controller.abort();window.clearTimeout(timer)};
  },[]);
    // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => {
        setToastMessage(null);
      }, 3200);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  const addToCart = (service: Service, duration?: string) => {
    const canonical = catalogue.find(candidate => candidate.id === service.id);
    const item = canonical && makeCartItem(canonical, duration);
    if (!item) return;
    cartTouched.current=true;
    setCart(prev => addCartItem(prev, item));
    showToast(`"${item.service.name}" ajouté à votre panier`);
  };

  const removeFromCart = (serviceId: string, duration?: string) => {
    cartTouched.current=true;
    setCart((prev) =>
      prev.filter(
        (item) => !(item.service.id === serviceId && (!duration || item.selectedDuration === duration))
      )
    );
  };

  const updateQuantity = (serviceId: string, duration: string, delta: number) => {
    cartTouched.current=true;
    setCart(prev => updateCartQuantity(prev, serviceId, duration, delta));
  };

  const clearCart = () => {
    cartTouched.current=true;
    setCart([]);
  };

  const { count: cartCount, amount: cartTotal } = cartTotals(cart);

  return (
    <AppContext.Provider
      value={{
        catalogue,catalogueStatus,
        isDarkMode,
        toggleDarkMode,
        cart,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        cartCount,
        cartTotal,
        isCartOpen,
        setIsCartOpen,
        selectedPayment,
        setSelectedPayment,
        selectedServiceModal,
        initialProductDuration,
        setSelectedServiceModal,
        toastMessage,
        showToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
