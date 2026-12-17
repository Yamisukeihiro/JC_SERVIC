import { catalogueId } from '../../../domain/publicOffer';
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { Service, CartItem, PaymentMethodId } from '../../../types';
import {createManagerClient} from '../../manager/domain/client';
import {parseHistoricalCatalogue,applyHistoricalCatalogue} from '../../catalogue/domain/historicalCatalogue';
import {parsePublicPromotions,applyPublicPromotions,nextPromotionExpiry} from '../domain/publicPromotions';
import {parseDynamicCatalogue} from '../domain/dynamicCatalogue';
import { SERVICES_DATA } from '../../../data/services';
import { addCartItem, cartTotals, makeCartItem, restoreCart, serializeCart, updateCartQuantity } from '../../../domain/cart';
import { resolveDuration } from '../../../domain/catalogue';
import { readStorage, writeStorage } from '../../../domain/storage';
import { trackStoreEvent } from '../domain/analytics';

import { useDirectMethods } from '../../payments/domain/useDirectCheckout';
import { directLabels } from '../../payments/domain/paymentLink';

interface AppContextType {
  verifyBasket: () => void;
  checkingBasket: boolean;
  directMethods: ReturnType<typeof useDirectMethods>;
  operatorNames: string;

  catalogue: Service[];
  catalogueStatus: 'loading'|'ready'|'unavailable';
  catalogueCanOrder:boolean;
  isDarkMode: boolean;
  toggleDarkMode: () => void;
  cart: CartItem[];
  addToCart: (service: Service, duration?: string, silent?: boolean) => void;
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
  const configured=Boolean(import.meta.env.VITE_SUPABASE_URL||import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
  const catalogueCanOrder=!configured||catalogueStatus==='ready';
  const initialCart=useRef(readStorage('jc_cart'));
  const cartTouched=useRef(false);
  const loadedOnce=useRef(false);
  const refreshCatalogue=useRef<()=>void>(()=>{});
  // 2. Cart State
  const [cart, setCart] = useState<CartItem[]>(() => restoreCart(readStorage('jc_cart'), SERVICES_DATA));
  useEffect(() => {if(catalogueCanOrder&&(catalogueStatus==='ready'||cartTouched.current))writeStorage('jc_cart',serializeCart(cart));}, [cart,catalogueStatus,catalogueCanOrder]);

  const [isCartOpen, setIsCartOpen] = useState(false);
  const directMethods = useDirectMethods(isCartOpen);
  const operatorNames = directMethods.methods.map(m => directLabels[m]).join(', ');
  const [selectedPayment, setSelectedPayment] = useState<PaymentMethodId | null>(null);
  useEffect(() => {
    if (!cart.length) setSelectedPayment(null);
  }, [cart.length]);
  const [checkingBasket, setCheckingBasket] = useState(false);
  const verifyBasket = React.useCallback(() => {
    if (!configured) return;
    setCheckingBasket(true);
    refreshCatalogue.current();
  }, [configured]);
  const [selectedServiceModal, setProduct] = useState<Service | null>(()=>{const id=catalogueId(new URLSearchParams(window.location.search).get('offre'));return SERVICES_DATA.find(s=>s.id===id)??null});
  const [initialProductDuration, setInitialProductDuration] = useState<string>(()=>{const params=new URLSearchParams(window.location.search);const service=SERVICES_DATA.find(s=>s.id===catalogueId(params.get('offre')));return service?resolveDuration(service,params.get('duree')??undefined)?.label??'':''});
  const setSelectedServiceModal = (service: Service | null, duration?: string) => {setInitialProductDuration(duration??'');setProduct(service);const url=new URL(window.location.href);if(url.searchParams.has('offre')){url.searchParams.delete('offre');url.searchParams.delete('duree');window.history.replaceState(null,'',url.pathname+url.search+url.hash)}};

  useEffect(()=>{
    const client=createManagerClient(false);let live=true,busy=false;let controller:AbortController|null=null;
    if(!client){setCatalogueStatus('unavailable');refreshCatalogue.current=()=>setCheckingBasket(false);return;}
    const load=async()=>{if(!live||busy)return;busy=true;const request=new AbortController();controller=request;const timeout=window.setTimeout(()=>request.abort(),8000);
      try{
        const [r,h,p]=await Promise.all([client.rpc('jc_public_manager_offers_v2').abortSignal(request.signal),client.rpc('jc_historical_catalogue_v3').abortSignal(request.signal),client.rpc('jc_public_promotions_v33').abortSignal(request.signal)]);
        if(r.error||h.error||p.error)throw Error();
        const extra=parseDynamicCatalogue(r.data),historical=applyHistoricalCatalogue(parseHistoricalCatalogue(h.data,SERVICES_DATA),SERVICES_DATA),regular=[...historical,...extra];
        const now=Date.now(),all=applyPublicPromotions(regular,parsePublicPromotions(p.data,regular,now),now);
        if(!live)return;
        const initial=!loadedOnce.current;loadedOnce.current=true;
        setCatalogue(old=>JSON.stringify(old)===JSON.stringify(all)?old:all);
        setCart(prev=>{const next=restoreCart(initial&&!cartTouched.current?initialCart.current:serializeCart(prev),all);return JSON.stringify(prev)===JSON.stringify(next)?prev:next});
        const params=new URLSearchParams(window.location.search),entry=all.find(s=>s.id===catalogueId(params.get('offre')));
        if(initial&&entry){setProduct(entry);setInitialProductDuration(resolveDuration(entry,params.get('duree')??undefined)?.label??'')}
        else setProduct(old=>{const next=old?all.find(s=>s.id===old.id)??null:null;return JSON.stringify(old)===JSON.stringify(next)?old:next});
        setCatalogueStatus('ready');
      }catch{if(live){setCatalogueStatus('unavailable');setCatalogue(old=>applyPublicPromotions(old,[],Date.now()));setCart(prev=>restoreCart(serializeCart(prev),applyPublicPromotions(prev.map(i=>i.service),[],Date.now())));setProduct(old=>old?applyPublicPromotions([old],[],Date.now())[0]:null)}}
      finally{busy=false;window.clearTimeout(timeout);if(live)setCheckingBasket(false)}
    };
    refreshCatalogue.current=()=>void load();void load();
    const interval=window.setInterval(()=>void load(),30000);
    const focus=()=>void load();window.addEventListener('focus',focus);
    return()=>{live=false;controller?.abort();window.clearInterval(interval);window.removeEventListener('focus',focus);refreshCatalogue.current=()=>{}};
  },[]);
  useEffect(()=>{
    const deadline=nextPromotionExpiry(catalogue);if(deadline===null)return;
    const expire=()=>{const now=Date.now();const remaining=catalogue.flatMap(s=>(s.promotions??[]).map(p=>({...p,productId:s.id}))).filter(p=>Date.parse(p.endsAt)>now);const next=applyPublicPromotions(catalogue,remaining,now);
      setCatalogue(next);setCart(prev=>restoreCart(serializeCart(prev),next));setProduct(old=>old?next.find(s=>s.id===old.id)??null:null);setCatalogueStatus('unavailable');refreshCatalogue.current()};
    const timer=window.setTimeout(expire,Math.min(2147483647,Math.max(0,deadline-Date.now())));
    return()=>window.clearTimeout(timer);
  },[catalogue]);
    // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  useEffect(() => {
    if (isCartOpen) setToastMessage(null);
  }, [isCartOpen]);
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

  const addToCart = (service: Service, duration?: string, silent = false) => {
    if(!catalogueCanOrder){showToast('Attendez la vérification du catalogue actualisé.');return;}
    const canonical = catalogue.find(candidate => candidate.id === service.id);
    const item = canonical && makeCartItem(canonical, duration);
    if (!item || !canonical || canonical.availability === 'unavailable') return;
    const deadline = nextPromotionExpiry([canonical]);
    if (deadline !== null && deadline <= Date.now()) {
      refreshCatalogue.current();
      showToast('La promotion a expiré. Vérifiez le nouveau tarif.');
      return;
    }
    cartTouched.current=true;
    setCart(prev => addCartItem(prev, item));
    trackStoreEvent('add_to_cart', {offer_id:item.service.id, duration:item.selectedDuration, quantity:1});
    if (!silent) showToast(`"${item.service.name}" ajouté à votre panier`);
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
        catalogue,catalogueStatus,catalogueCanOrder,directMethods,operatorNames,verifyBasket,checkingBasket,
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
