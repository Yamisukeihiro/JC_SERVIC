import React from 'react';
import {createRoot} from 'react-dom/client';
import '../index.css';
import '../manager/manager.css';
import {LOCAL_KEY} from '../projects/subscriptions/domain/localManager';
import {isDemoMode,syncDemoFromUrl} from '../demo/demoMode';

syncDemoFromUrl();
const demo=isDemoMode();
let backup:string|null=null;
let readError=false;
if(!demo){
  try{backup=localStorage.getItem(LOCAL_KEY)}catch{readError=true}
  if('serviceWorker' in navigator)void navigator.serviceWorker.register('/manager/local/sw.js',{scope:'/manager/local/'}).catch(()=>{});
}
if(demo||(!backup&&!readError)){
  location.replace('/manager/');
}else{
  const exportBackup=()=>{
    if(!backup)return;
    const url=URL.createObjectURL(new Blob([backup],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;link.download='jc-manager-local-archive.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  createRoot(document.getElementById('root')!).render(
    <main className="manager-shell">
      <h1>JC Manager — récupération des anciennes données</h1>
      <p>Le registre local autonome est retiré. JC Manager utilise désormais un seul système synchronisé, avec connexion Internet.</p>
      <p>Les données présentes sur cet appareil ne sont ni effacées ni importées automatiquement. Conservez la sauvegarde sur un support privé.</p>
      {readError?<p role="alert">Impossible de lire le stockage de cet appareil. Ne réinitialisez pas votre navigateur ; utilisez votre sauvegarde existante.</p>:<button type="button" onClick={exportBackup}>Exporter la sauvegarde JSON d’origine</button>}
      <p>Dans JC Manager, ouvrez Abonnements puis Reprise des données pour examiner et rapprocher vos anciennes périodes. Les montants et historiques non repris doivent être rapprochés avant de supprimer vos archives.</p>
      <a className="manager-action-link" href="/manager/">Ouvrir JC Manager</a>
    </main>
  );
}
