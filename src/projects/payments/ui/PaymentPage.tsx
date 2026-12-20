import React from 'react';
import { whatsappUrl } from '../../../config/business';

export default function FormerOrderLink() {
  return (
    <main className="mx-auto max-w-lg p-6 pt-16 space-y-5 text-[var(--text-main)]">
      <h1 className="text-3xl font-bold">Ce lien n’est plus actif</h1>
      <p>Pour reprendre votre commande ou vérifier son état, contactez JC Services sur WhatsApp.</p>
      <a
        className="jc-primary block rounded-xl p-4 text-center font-bold"
        href={whatsappUrl('Bonjour JC Services, je souhaite faire le point sur ma commande.')}
        rel="noreferrer"
      >
        Contacter JC Services sur WhatsApp
      </a>
      <a href="/" className="block text-center underline">
        Retour à la boutique
      </a>
    </main>
  );
}
