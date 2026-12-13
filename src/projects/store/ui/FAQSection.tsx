import React, { useState } from 'react';
import { ChevronDown, HelpCircle, MessageCircle } from 'lucide-react';
import { PUBLIC_FAQ } from '../../../domain/publicFaq';
import { whatsappUrl } from '../../../config/business';

export const FAQSection: React.FC = () => {
  const [openId, setOpenId] = useState<string | null>('faq-1');
  const [activeTab, setActiveTab] = useState<'all' | 'activation' | 'payment' | 'guarantee' | 'usage'>(
    'all'
  );

  const tabs: { id: 'all' | 'activation' | 'payment' | 'guarantee' | 'usage'; label: string }[] = [
    { id: 'all', label: 'Toutes les questions' },
    { id: 'activation', label: 'Activation & Livraison' },
    { id: 'payment', label: 'Paiements Mobile Money' },
    { id: 'usage', label: 'Comptes & Fonctionnement' },
    { id: 'guarantee', label: 'Garanties & Support' },
  ];

  const filteredFaqs = PUBLIC_FAQ.filter((item) =>
    activeTab === 'all' ? true : item.category === activeTab
  );

  const toggleFaq = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      id="faq"
      className="store-section border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
    >
      <div className="store-shell max-w-5xl">
        <div className="text-center mb-10">
          <p className="store-overline">Aide &amp; Réponses</p>
          <h2 className="text-3xl sm:text-5xl text-[var(--text-main)]">
            Foire Aux Questions
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] mt-3 max-w-xl mx-auto">
            Les informations utiles pour préparer votre demande et confirmer les modalités avec JC
            Services.
          </p>
        </div>

        <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto pb-3 mb-7 no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  const first = PUBLIC_FAQ.find(item => tab.id === 'all' || item.category === tab.id);
                  setOpenId(first?.id ?? null);
                }}
                className={`px-4 py-2.5 min-h-[42px] rounded-lg text-xs font-bold shrink-0 whitespace-nowrap transition-colors cursor-pointer border ${
                  isActive
                    ? 'bg-[var(--jc-forest)] text-white border-[var(--jc-forest)] dark:bg-[var(--jc-sage-accent)] dark:text-[var(--jc-forest-deep)] dark:border-[var(--jc-sage-accent)]'
                    : 'bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border-subtle)] hover:border-[var(--jc-amber)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          {filteredFaqs.map((faq) => {
            const isOpen = openId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(faq.id)}
                  className="w-full text-left px-5 sm:px-6 py-4 flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--bg-card-hover)] transition-colors"
                  aria-expanded={isOpen}
                  aria-controls={faq.id + "-answer"}
                >
                  <span className="text-sm sm:text-base font-bold leading-snug text-[var(--text-main)]">
                    {faq.question}
                  </span>
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 bg-[var(--bg-subtle)] text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)] ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  >
                    <ChevronDown className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>

                <div id={faq.id + "-answer"} hidden={!isOpen} className="px-5 sm:px-6 pb-5 pt-3 text-xs sm:text-sm leading-relaxed border-t border-[var(--border-subtle)] text-[var(--text-muted)]">
                  {faq.answer}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-10 p-5 sm:p-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-4 text-center sm:text-left">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[var(--jc-forest-soft)] text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]">
              <HelpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--text-main)]">
                Vous avez une question non listée ?
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Contactez notre assistance sur WhatsApp pour convenir des modalités.
              </p>
            </div>
          </div>

          <a
            href={whatsappUrl('Bonjour JC Services, j’ai une question spécifique.')}
            target="_blank"
            rel="noopener noreferrer"
            className="jc-primary inline-flex items-center gap-2 px-5 py-3 rounded-lg font-bold text-xs whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span>Écrire sur WhatsApp</span>
          </a>
        </div>
      </div>
    </section>
  );
};
