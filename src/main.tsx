import {createRoot} from 'react-dom/client';
import React,{lazy,Suspense} from 'react';
import Store from './projects/store/App';
import './index.css';
import {parseInvitation} from './projects/manager/domain/invitation';
import {isDemoMode,syncDemoFromUrl} from './demo/demoMode';
import {DemoPreviewBar} from './demo/DemoPreviewBar';
syncDemoFromUrl();
if(import.meta.env.VITE_PREVIEW_ISOLATED==='true'){
 const warning=document.createElement('div');warning.textContent='PRÉVISUALISATION — DONNÉES FICTIVES — N’EFFECTUEZ AUCUN PAIEMENT RÉEL';warning.setAttribute('role','status');warning.style.cssText='position:relative;z-index:100;background:#fff1cd;color:#452b00;padding:8px;text-align:center;font:700 12px system-ui';document.body.prepend(warning);
}
const PaymentPage=lazy(()=>import('./projects/payments/ui/PaymentPage'));
const Manager=lazy(()=>import('./projects/manager/ui/ManagerApp'));
const root=createRoot(document.getElementById('root')!);
if(['/manager','/manager/','/manager/index.html'].includes(location.pathname)){
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]') ?? document.createElement('meta');
 robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 document.title='JC Manager — espace privé';
 if(!isDemoMode()&&'serviceWorker' in navigator)void navigator.serviceWorker.register('/manager/sw.js',{scope:'/manager/'}).catch(()=>{});
 // A fragment-only navigation does not remount React. Reload into a fresh
 // in-memory session when an invitation arrives in an already open Manager tab.
 const invitation=parseInvitation(location.hash);
 if(invitation)history.replaceState(history.state,'',location.pathname+location.search);
 window.addEventListener('hashchange',()=>{if(parseInvitation(location.hash))location.reload()});
 root.render(<><Suspense fallback={<p>Chargement de JC Manager…</p>}><Manager initialInvite={invitation}/></Suspense><DemoPreviewBar/></>);
}else if(new URLSearchParams(location.search).get('paiement')==='1'){
 const token=location.hash.slice(1);
 // Keep the capability in the URL fragment so a mobile customer can return after transfer.
 const robots=document.querySelector<HTMLMetaElement>('meta[name="robots"]')??document.createElement('meta');robots.name='robots';robots.content='noindex,nofollow';if(!robots.isConnected)document.head.append(robots);
 const referrer=document.createElement('meta');referrer.name='referrer';referrer.content='no-referrer';document.head.append(referrer);
 document.title='JC Services — règlement privé';
 void import('./editorial.css').then(()=>root.render(<><Suspense fallback={<p>Chargement…</p>}><PaymentPage token={token}/></Suspense><DemoPreviewBar/></>));
}else{
 // Store-only CSS: keep Manager's private interface independent of the editorial theme.
 void import('./editorial.css').then(()=>root.render(<><Store/><DemoPreviewBar/></>));
}

