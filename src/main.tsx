import {createRoot} from 'react-dom/client';
import React,{lazy,Suspense} from 'react';
import Store from './projects/store/App';
import './index.css';
import {parseInvitation} from './projects/manager/domain/invitation';
const PaymentPage=lazy(()=>import('./projects/payments/ui/PaymentPage'));
const Manager=lazy(()=>import('./projects/manager/ui/ManagerApp'));
const root=createRoot(document.getElementById('root')!);
if(['/manager','/manager/','/manager/index.html','/manager/mobile','/manager/mobile/'].includes(location.pathname)){
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]') ?? document.createElement('meta');
 robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 document.title='JC Manager — espace privé';
 // A fragment-only navigation does not remount React. Reload into a fresh
 // in-memory session when an invitation arrives in an already open Manager tab.
 const invitation=parseInvitation(location.hash);
 if(invitation)history.replaceState(history.state,'',location.pathname+location.search);
 window.addEventListener('hashchange',()=>{if(parseInvitation(location.hash))location.reload()});
 if(!invitation&&new URLSearchParams(location.search).get('local')==='1'){const u=new URL(location.href);u.searchParams.delete('local');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}
 root.render(<Suspense fallback={<p>Chargement de JC Manager…</p>}><Manager initialInvite={invitation}/></Suspense>);
}else if(new URLSearchParams(location.search).get('paiement')==='1'){
 const token=location.hash.slice(1);
 // Keep the capability in the URL fragment so a mobile customer can return after transfer.
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]')??document.createElement('meta');robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 const referrer=document.createElement('meta');referrer.name='referrer';referrer.content='no-referrer';document.head.append(referrer);
 document.title='JC Services — règlement privé';
 void import('./editorial.css').then(()=>root.render(<Suspense fallback={<p>Chargement…</p>}><PaymentPage token={token}/></Suspense>));
}else{
 // Store-only CSS: keep Manager's private interface independent of the editorial theme.
 void import('./editorial.css').then(()=>root.render(<Store/>));
}

