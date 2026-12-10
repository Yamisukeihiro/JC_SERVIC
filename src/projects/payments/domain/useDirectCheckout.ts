import {useEffect,useRef,useState} from 'react';
import type {CartItem,PaymentMethodId} from '../../../types';
import {createManagerClient} from '../../../manager/client';
import {DIRECT_METHODS,isDirectMethod,isPhone,uuid,type DirectMethod} from './paymentLink';

export function useDirectCheckout(open:boolean,cart:CartItem[],amount:number,name:string,phone:string,method:PaymentMethodId|null){
 const [client]=useState(()=>createManagerClient()),[methods,setMethods]=useState<DirectMethod[]>([]),[status,setStatus]=useState<'checking'|'ready'|'unavailable'>('checking'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const lock=useRef(false),token=useRef<{key:string;value:string}|null>(null),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(!open){setMethods([]);setStatus('checking');setError('');token.current=null;return}let active=true;const controller=new AbortController();setMethods([]);setStatus('checking');setError('');const timer=window.setTimeout(()=>controller.abort(),8000);
 void(async()=>{try{if(!client)throw Error();const q=await client.rpc('jc_direct_methods').abortSignal(controller.signal);if(q.error||!Array.isArray(q.data)||q.data.some(x=>!isDirectMethod(x)))throw Error();if(active){setMethods(DIRECT_METHODS.filter(m=>q.data.includes(m)));setStatus('ready')}}catch{if(active)setStatus('unavailable')}finally{window.clearTimeout(timer)}})();
 return()=>{active=false;controller.abort();window.clearTimeout(timer)}},[client,open,revision]);
 const canStart=open&&status==='ready'&&!busy&&!!method&&methods.includes(method)&&name.trim().length>0&&isPhone(phone.trim())&&cart.length>0&&Number.isSafeInteger(amount)&&amount>0&&amount<=2147483647;
 const start=async()=>{if(lock.current||!canStart||!client||!method)return;lock.current=true;setBusy(true);setError('');try{
 const items=cart.map(i=>({product_id:i.service.id,duration:i.selectedDuration,quantity:i.quantity}));const key=JSON.stringify([method,name.trim(),phone.trim(),items,amount]);
 if(token.current?.key!==key)token.current={key,value:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')};
 const value=token.current.value;const q=await client.rpc('jc_start_direct_payment',{p_token:value,p_method:method,p_name:name.trim(),p_phone:phone.trim(),p_items:items,p_expected_amount:amount});if(q.error||!uuid(q.data))throw Error();if(alive.current)location.assign('/?paiement=1#'+value);
 }catch{if(alive.current)setError('Impossible de confirmer la demande de transfert. Vérifiez le montant et la disponibilité, ou contactez JC Services. Ne faites aucun transfert sans instructions confirmées.')}finally{lock.current=false;if(alive.current)setBusy(false)}};
 return {methods,status,busy,error,canStart,start,retry:()=>setRevision(n=>n+1)};
}
