import {createRoot} from 'react-dom/client';
import React,{lazy,Suspense} from 'react';
import App from './App.tsx';
import './index.css';
import {parseInvitation} from './manager/invitation';
const PaymentPage=lazy(()=>import('./components/PaymentPage'));
const LocalManager=lazy(()=>import('./manager/LocalManager'));
const Manager=lazy(()=>import('./manager/ManagerApp'));
const root=createRoot(document.getElementById('root')!);
if(['/manager','/manager/','/manager/index.html'].includes(location.pathname)){
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]') ?? document.createElement('meta');
 robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 document.title='JC Manager — espace privé';
 // A fragment-only navigation does not remount React. Reload into a fresh
 // in-memory session when an invitation arrives in an already open Manager tab.
 const invitation=parseInvitation(location.hash);
 if(invitation)history.replaceState(history.state,'',location.pathname+location.search);
 window.addEventListener('hashchange',()=>{if(parseInvitation(location.hash))location.reload()});
 root.render(<Suspense fallback={<p>Chargement de JC Manager…</p>}>{!invitation&&new URLSearchParams(location.search).get('local')==='1'?<LocalManager/>:<Manager initialInvite={invitation}/>}</Suspense>);
}else if(new URLSearchParams(location.search).get('paiement')==='1'){
 const token=location.hash.slice(1);
 // Keep the capability in the URL fragment so a mobile customer can return after transfer.
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]')??document.createElement('meta');robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 const referrer=document.createElement('meta');referrer.name='referrer';referrer.content='no-referrer';document.head.append(referrer);
 document.title='JC Services — règlement privé';
 void import('./editorial.css').then(()=>root.render(<Suspense fallback={<p>Chargement…</p>}><PaymentPage token={token}/></Suspense>));
}else{
 // Store-only CSS: keep Manager's private interface independent of the editorial theme.
 void import('./editorial.css').then(()=>root.render(<App/>));
}

