import {createRoot} from 'react-dom/client';
import React,{lazy,Suspense} from 'react';
import App from './App.tsx';
import './index.css';
const Manager=lazy(()=>import('./manager/ManagerApp'));
const root=createRoot(document.getElementById('root')!);
if(location.pathname.replace(/\/$/,'')==='/manager'){
 const robots=document.createElement('meta');robots.name='robots';robots.content='noindex,nofollow';document.head.append(robots);
 document.title='JC Manager — espace privé';
 root.render(<Suspense fallback={<p>Chargement de JC Manager…</p>}><Manager/></Suspense>);
}else root.render(<App/>);
