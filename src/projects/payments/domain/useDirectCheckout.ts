import {useEffect,useRef,useState} from 'react';
import type {CartItem,PaymentMethodId} from '../../../types';
import {createManagerClient} from '../../../manager/client';
import {DIRECT_METHODS,isDirectMethod,isPhone,uuid,type DirectMethod} from './paymentLink';

export function useDirectMethods(cartOpen: boolean) {
  const [client] = useState(() => createManagerClient(false));
  const [methods, setMethods] = useState<DirectMethod[]>([]);
  const [status, setStatus] = useState<'checking' | 'ready' | 'unavailable'>('checking');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    setStatus('checking');
    setMethods([]);
    void (async () => {
      try {
        if (!client) throw Error();
        const q = await client.rpc('jc_direct_methods').abortSignal(controller.signal);
        if (q.error || !Array.isArray(q.data) || !q.data.every(isDirectMethod)) throw Error();
        if (active) {
          setMethods(DIRECT_METHODS.filter(m => q.data.includes(m)));
          setStatus('ready');
        }
      } catch {
        if (active) setStatus('unavailable');
      } finally {
        window.clearTimeout(timer);
      }
    })();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [client, cartOpen, revision]);
  return { methods, status, retry: () => setRevision(n => n + 1) };
}

export function useDirectCheckout(availability: ReturnType<typeof useDirectMethods>,open:boolean,cart:CartItem[],amount:number,name:string,phone:string,method:PaymentMethodId|null){
 const {methods,status} = availability;
 const [client]=useState(()=>createManagerClient(false)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const storageKey='jc-checkout-resume-v1';
 const [resume,setResume]=useState<string|null>(()=>{try{const v=sessionStorage.getItem('jc-checkout-last-confirmed-v1');return v&&/^[0-9a-f]{64}$/.test(v)?v:null}catch{return null}});
 const lock=useRef(false),token=useRef<{key:string;value:string}|null>(null),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(() => {
   if (!open) token.current = null;
   setError('');
 }, [open, method]);
 const normalizedPhone=phone.trim().replace(/[\s().-]/g,'').replace(/^(\d{8})$/,'+226$1');
 const canStart=open&&status==='ready'&&!busy&&!!method&&methods.includes(method)&&name.trim().length>0&&isPhone(normalizedPhone)&&cart.length>0&&Number.isSafeInteger(amount)&&amount>0&&amount<=2147483647;
 const start=async()=>{if(lock.current||!canStart||!client||!method)return;lock.current=true;setBusy(true);setError('');try{
 const items=cart.map(i=>({product_id:i.service.id,duration:i.selectedDuration,quantity:i.quantity}));const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([method,name.trim(),normalizedPhone,items,amount])));const key=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 try{const previous=JSON.parse(sessionStorage.getItem(storageKey)??'null');if(previous?.key===key&&/^[0-9a-f]{64}$/.test(previous.token))token.current={key,value:previous.token}}catch{}
 if(token.current?.key!==key)token.current={key,value:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')};
 const value=token.current.value;try{sessionStorage.setItem(storageKey,JSON.stringify({key,token:value,confirmed:false}))}catch{};const q=await client.rpc('jc_start_direct_payment',{p_token:value,p_method:method,p_name:name.trim(),p_phone:normalizedPhone,p_items:items,p_expected_amount:amount});if(q.error)throw Error(q.error.message);if(!uuid(q.data))throw Error();try{sessionStorage.setItem(storageKey,JSON.stringify({key,token:value,confirmed:true}));sessionStorage.setItem('jc-checkout-last-confirmed-v1',value)}catch{};if(alive.current){setResume(value);location.assign('/?paiement=1#'+value);}
 }catch(e){if(alive.current){const reason=e instanceof Error?e.message:'';const messages:Record<string,string>={'Phone request limit':'Limite de 10 demandes sur 24 heures atteinte pour ce numéro. Reprenez votre dernière demande si elle existe ou contactez JC Services.','Price changed':'Le tarif a changé. Actualisez la boutique avant de commander.','Method unavailable':'Ce moyen de paiement est indisponible. Choisissez-en un autre.','Checkout disabled':'Les nouveaux paiements sont suspendus.','Request already used':'Cette demande a expiré ou a changé. Vérifiez votre ancien lien ou recommencez avec une nouvelle demande.'};if(reason==='Method unavailable'||reason==='Checkout disabled')availability.retry();if(reason==='Request already used'){token.current=null;try{sessionStorage.removeItem(storageKey)}catch{}}setError(messages[reason]??'Impossible de confirmer la demande. Ne transférez rien sans instructions confirmées. Réessayez ou contactez JC Services.')}}finally{lock.current=false;if(alive.current)setBusy(false)}};
 return {...availability,busy,error,canStart,start,resume,phoneValid:isPhone(normalizedPhone)};
}
