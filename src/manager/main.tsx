import React, {lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import {BUSINESS} from '../config/business';
import './manager.css';

declare const __JC_MANAGER__: {url: string; key: string} | null;
const Portal = lazy(() => import('./Portal'));

function Manager() {
  return <>
    <header className="top"><div className="wrap brand">
      <img src={BUSINESS.logoPath!} width="42" height="42" alt="" />
      <span>JC Services <b>Manager</b></span>
      <a href="/">Boutique</a>
    </div></header>
    <main className="wrap">
      {__JC_MANAGER__ ? <Suspense fallback={<p role="status">Ouverture de Manager…</p>}>
        <Portal config={__JC_MANAGER__}/>
      </Suspense> : <section className="panel sign"><h1>Espace de gestion</h1>
        <p>La connexion au projet de développement reste à configurer.</p>
      </section>}
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Manager/>);
