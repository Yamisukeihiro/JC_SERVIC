import {createRoot} from 'react-dom/client';
import React,{lazy,Suspense} from 'react';
import App from './App.tsx';
import './index.css';
import {parseInvitation} from './manager/invitation';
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
 if(!invitation&&new URLSearchParams(location.search).get('local')==='1')location.replace('/manager/local/');
 else root.render(<Suspense fallback={<p>Chargement de JC Manager…</p>}><Manager initialInvite={invitation}/></Suspense>);
}else{
 // Store-only CSS: keep Manager's private interface independent of the editorial theme.
 void import('./editorial.css').then(()=>root.render(<App/>));
}

