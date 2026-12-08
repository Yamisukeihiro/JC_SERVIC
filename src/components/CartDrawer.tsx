import React,{useEffect,useRef,useState} from 'react';
import {X,Trash2,Plus,Minus,ShoppingBag,ArrowRight,ArrowLeft,MessageCircle,Copy} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {BrandIconBadge} from './ServiceIcons';
import {PAYMENT_METHODS,formatFCFA} from '../data/services';
import {prepareOrder} from '../domain/checkout';
import {MAX_QUANTITY} from '../domain/cart';
import {lockDialogScroll} from '../domain/dialogScroll';
import {whatsappUrl} from '../config/business';

const paymentChoices = [
 { id: null, name: 'À convenir sur WhatsApp', iconKey: null },
 ...PAYMENT_METHODS,
];

export const CartDrawer:React.FC=()=>{
 const {isCartOpen,setIsCartOpen,cart,cartCount,cartTotal,removeFromCart,updateQuantity,clearCart,selectedPayment,setSelectedPayment}=useApp();
 const dialog=useRef<HTMLDialogElement>(null);
 const [step,setStep]=useState<'cart'|'review'>('cart');
 const [name,setName]=useState('');
 const [phone,setPhone]=useState('');
 const [confirmClear,setConfirmClear]=useState(false);
 const [copyStatus,setCopyStatus]=useState('');
 const message=prepareOrder(cart,selectedPayment,{name,phone});
 useEffect(()=>{
  const el=dialog.current;
  if(!isCartOpen){if(el?.open)el.close();setStep('cart');setConfirmClear(false);setCopyStatus('');setName('');setPhone('');setSelectedPayment(null);return}
  if(el&&!el.open)el.showModal();
  return lockDialogScroll();
 },[isCartOpen]);
 const close=()=>{dialog.current?.close();setIsCartOpen(false)};
 const copy=async()=>{if(!message)return;try{await navigator.clipboard.writeText(message);setCopyStatus('Message copié.')}catch{setCopyStatus('Copie indisponible : sélectionnez le message manuellement.')}};
 return <dialog ref={dialog} aria-labelledby="cart-title" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}} className="jc-cart-dialog bg-[var(--bg-card)] text-[var(--text-main)]">
 <div className="flex flex-col h-full min-h-0">
 <header className="flex items-center gap-3 p-4 sm:p-5 border-b border-[var(--border-subtle)]"><div className="rounded-xl bg-[#101331] text-[#FFB536] w-11 h-11 flex items-center justify-center"><ShoppingBag size={22}/></div><div className="flex-1"><h2 id="cart-title" className="font-extrabold text-lg">Votre panier</h2><p className="text-xs text-[var(--text-muted)]">{cartCount} article{cartCount===1?'':'s'}</p></div><button type="button" autoFocus className="jc-icon-btn" aria-label="Fermer le panier" onClick={close}><X size={20}/></button></header>
 {cart.length===0?<div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4"><ShoppingBag size={42}/><h3 className="font-bold text-xl">Votre panier est vide</h3><p className="text-sm text-[var(--text-muted)]">Explorez les offres JC Services.</p><a href="#catalogue" onClick={close} className="jc-primary rounded-lg px-5 py-3 font-bold text-sm">Découvrir le catalogue</a></div>:
 <>
 <div className="flex items-center gap-2 px-5 py-3 border-b border-[var(--border-subtle)] text-xs font-semibold"><span className={step==='cart'?'jc-step-active':'text-[var(--text-muted)]'}>1. Sélection</span><ArrowRight size={14}/><span className={step==='review'?'jc-step-active':'text-[var(--text-muted)]'}>2. Demande WhatsApp</span></div>
 <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
 {step==='cart'?<>
 <div className="space-y-3">{cart.map(item=><article key={item.service.id+'-'+item.selectedDuration} className="rounded-xl border border-[var(--border-subtle)] p-3 flex items-start gap-3"><BrandIconBadge iconKey={item.service.iconKey} size="md"/><div className="flex-1 min-w-0"><h3 className="text-sm font-bold leading-snug">{item.service.name}</h3><p className="text-xs text-[var(--text-muted)] mt-1">{item.selectedDuration} · {formatFCFA(item.unitPrice)} / unité</p><div className="flex flex-wrap items-center justify-between gap-2 mt-3"><div className="flex items-center gap-1 border border-[var(--border-subtle)] rounded-lg"><button type="button" aria-label={'Diminuer la quantité de '+item.service.name} onClick={()=>updateQuantity(item.service.id,item.selectedDuration,-1)} className="w-9 h-9 flex items-center justify-center"><Minus size={16}/></button><span aria-live="polite" className="text-sm tabular-nums w-6 text-center">{item.quantity}</span><button type="button" aria-label={'Augmenter la quantité de '+item.service.name} disabled={item.quantity>=MAX_QUANTITY} onClick={()=>updateQuantity(item.service.id,item.selectedDuration,1)} className="w-9 h-9 flex items-center justify-center disabled:opacity-40"><Plus size={16}/></button></div><strong className="text-sm tabular-nums">{formatFCFA(item.quantity*item.unitPrice)}</strong></div></div><button type="button" aria-label={'Retirer '+item.service.name} className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]" onClick={()=>removeFromCart(item.service.id,item.selectedDuration)}><Trash2 size={16}/></button></article>)}</div>
 {confirmClear?<div className="flex items-center flex-wrap gap-3 text-xs"><span>Vider tous les articles ?</span><button className="font-bold underline" onClick={()=>{clearCart();setConfirmClear(false)}}>Confirmer</button><button className="underline" onClick={()=>setConfirmClear(false)}>Annuler</button></div>:<button type="button" className="text-xs font-semibold underline" onClick={()=>setConfirmClear(true)}>Vider le panier</button>}
 <fieldset>
  <legend className="font-bold text-sm mb-3">Moyen de règlement préféré (facultatif)</legend>
  <p className="mb-3 text-xs text-[var(--text-muted)]">JC Services vous confirmera sur WhatsApp les moyens disponibles, le destinataire et le montant à régler.</p>
  <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
   {paymentChoices.map(choice => (
    <label key={choice.id ?? 'undecided'} className={'flex items-center gap-2 p-2 rounded-lg border cursor-pointer ' + (selectedPayment === choice.id ? 'border-[#C58B28] bg-[var(--bg-elevated)]' : 'border-[var(--border-subtle)]')}>
     <input type="radio" name="payment" checked={selectedPayment === choice.id} onChange={() => setSelectedPayment(choice.id)} className="accent-[#A45510]" />
     {choice.iconKey && <span aria-hidden="true"><BrandIconBadge iconKey={choice.iconKey} size="sm" /></span>}
     <span className="text-sm font-semibold break-words min-w-0">{choice.name}</span>
    </label>
   ))}
  </div>
 </fieldset>
 <fieldset className="space-y-3"><legend className="text-sm font-bold mb-2">Coordonnées facultatives</legend><label className="block text-xs font-semibold">Nom<input type="text" autoComplete="name" maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="jc-checkout-input" placeholder="Votre nom"/></label><label className="block text-xs font-semibold">Contact WhatsApp<input type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={e=>setPhone(e.target.value)} className="jc-checkout-input" placeholder="+226…"/></label><p className="text-xs text-[var(--text-muted)]">Ces coordonnées sont ajoutées au message si vous les renseignez. Elles ne sont pas enregistrées dans le navigateur. Ne communiquez jamais de mot de passe ou de code de validation.</p></fieldset>
 </>:<><div><h3 className="font-extrabold text-lg">Vérifiez votre demande</h3><p className="mt-2 text-sm text-[var(--text-muted)]">Envoyez vous-même ce message dans WhatsApp. Attendez la confirmation du montant, du destinataire, des frais éventuels et du moyen de règlement. Aucun paiement ni commande n’est confirmé à cette étape.</p></div><div className="rounded-xl bg-[var(--bg-elevated)] p-3 space-y-1 text-xs"><strong className="block">Après confirmation sur WhatsApp</strong><p>Réglez seulement selon les instructions confirmées. JC Services vérifie le règlement auprès du prestataire ou constate la remise d’espèces avant livraison. Ne partagez jamais de données de carte, code PIN, OTP ou mot de passe.</p></div><label className="block text-xs font-bold">Message préparé<textarea readOnly value={message??''} rows={12} className="jc-checkout-input resize-y font-mono leading-relaxed"/></label><button type="button" className="jc-secondary rounded-lg px-3 py-3 flex gap-2 items-center text-sm font-bold" onClick={copy}><Copy size={16}/> Copier le message</button><p role="status" className="text-xs text-[var(--text-muted)]">{copyStatus}</p><button type="button" className="text-sm flex items-center gap-2 underline" onClick={()=>{setStep('cart');setCopyStatus('')}}><ArrowLeft size={16}/> Modifier ma sélection</button></>}
 </div>
 <footer className="p-4 sm:p-5 border-t border-[var(--border-subtle)] space-y-3"><div className="flex justify-between items-baseline gap-2"><span className="text-sm font-semibold">Total indicatif</span><strong className="text-xl font-extrabold tabular-nums">{formatFCFA(cartTotal)}</strong></div><p className="text-xs text-[var(--text-muted)]">Aucun montant débité ici. Le montant définitif et les éventuels frais sont confirmés sur WhatsApp.</p>{step==='cart'?<button type="button" className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-sm" onClick={()=>setStep('review')}>Vérifier ma demande <ArrowRight size={18}/></button>:message&&<a href={whatsappUrl(message)} target="_blank" rel="noopener noreferrer" className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-sm"><MessageCircle size={18}/> Ouvrir WhatsApp</a>}</footer>
 </>}
 </div></dialog>;
};
