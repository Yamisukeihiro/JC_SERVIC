import { useApp } from '../context/AppContext';
import React, { useState } from 'react';
import { ChevronDown, MessageCircle } from 'lucide-react';
import { PUBLIC_FAQ } from '../../../domain/publicFaq';
import { whatsappUrl } from '../../../config/business';
import { trackStoreEvent } from '../domain/analytics';

export const FAQSection: React.FC = () => {
  const { operatorNames } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);

  const toggleFaq = (id: string) => {
    if (openId !== id) trackStoreEvent('expand_faq', { faq_id: id });
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      id="faq"
      className="store-section border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
    >
      <div className="store-shell max-w-4xl">
        <h2 className="text-center text-2xl sm:text-3xl text-[var(--text-main)] mb-6">
          Questions fréquentes
        </h2>
        <div className="divide-y divide-[var(--border-subtle)] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
          {PUBLIC_FAQ.map(({ id, question, answer }) => {
            const expanded = openId === id;
            return (
              <div key={id}>
                <h3>
                  <button
                    type="button"
                    onClick={() => toggleFaq(id)}
                    className="w-full text-left px-5 py-5 flex items-center justify-between gap-4 cursor-pointer text-base sm:text-lg font-semibold leading-snug text-[var(--text-main)]"
                    aria-expanded={expanded}
                    aria-controls={id}
                  >
                    {question}
                    <ChevronDown size={20} aria-hidden="true" className={expanded ? 'shrink-0 rotate-180' : 'shrink-0'} />
                  </button>
                </h3>
                <p id={id} hidden={!expanded} className="px-5 pb-5 text-base leading-relaxed text-[var(--text-muted)] max-w-prose">
                  {answer}
                  {id === 'faq-1' && operatorNames && ' Vous pouvez aussi choisir le paiement direct dans le panier avec ' + operatorNames + '.'}
                </p>
              </div>
            );
          })}
        </div>
        <div className="mt-6 text-center">
          <a
            href={whatsappUrl('Bonjour JC Services, j’ai une question spécifique.')}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'faq' })}
            className="jc-primary inline-flex items-center gap-2 px-5 py-3 rounded-lg font-bold text-base whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span>Écrire sur WhatsApp</span>
          </a>
        </div>
      </div>
    </section>
  );
};
