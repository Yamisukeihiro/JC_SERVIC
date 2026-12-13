import React, { useState } from 'react';
import { ChevronDown, Clock, HelpCircle, MessageCircle } from 'lucide-react';
import { PUBLIC_FAQ } from '../../../domain/publicFaq';
import { whatsappUrl } from '../../../config/business';
import { trackStoreEvent } from '../domain/analytics';

export const FAQSection: React.FC = () => {
  const [openId, setOpenId] = useState<string | null>('faq-1');

  const toggleFaq = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      id="faq"
      className="store-section border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
    >
      <div className="store-shell max-w-4xl">
        <div className="text-center mb-10">
          <p className="store-overline">Questions fréquentes</p>
          <h2 className="text-3xl sm:text-5xl text-[var(--text-main)]">
            L’essentiel avant de commander.
          </h2>
          <p className="text-base text-[var(--text-muted)] mt-3 max-w-2xl mx-auto leading-relaxed">
            Délais d’activation, moyens de paiement et garanties en clair.
          </p>

          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3 text-sm text-[var(--text-main)]">
            <span className="inline-flex items-center gap-2 font-semibold">
              <Clock size={16} className="text-[var(--jc-amber-text)]" aria-hidden="true" />
              Standards : <strong>15 à 30 min</strong> (après vérification du paiement)
            </span>
            <span className="text-[var(--border-strong)] hidden sm:inline" aria-hidden="true">
              |
            </span>
            <span className="font-semibold">
              Offres spécifiques &amp; accessoires : <strong>jusqu’à 72h</strong>
            </span>
          </div>
        </div>

        <div className="space-y-3">
          {PUBLIC_FAQ.map((faq) => {
            const isOpen = openId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(faq.id)}
                  className="w-full text-left px-5 sm:px-6 py-4.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--bg-card-hover)] transition-colors"
                  aria-expanded={isOpen}
                >
                  <span className="text-base sm:text-lg font-bold leading-snug text-[var(--text-main)]">
                    {faq.question}
                  </span>
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 bg-[var(--bg-subtle)] text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)] ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  >
                    <ChevronDown className="w-5 h-5" aria-hidden="true" />
                  </span>
                </button>

                {isOpen && (
                  <div className="px-5 sm:px-6 pb-5 pt-3.5 text-sm sm:text-base leading-relaxed border-t border-[var(--border-subtle)] text-[var(--text-muted)]">
                    {faq.answer}
                  </div>
                )}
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
              <p className="text-base font-bold text-[var(--text-main)]">
                Une question précise ?
              </p>
              <p className="text-sm text-[var(--text-muted)] mt-0.5">
                Écrivez-nous directement sur WhatsApp pour une réponse rapide.
              </p>
            </div>
          </div>

          <a
            href={whatsappUrl('Bonjour JC Services, j’ai une question spécifique.')}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'faq' })}
            className="jc-primary inline-flex items-center gap-2 px-5 py-3 rounded-lg font-bold text-sm whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span>Écrire sur WhatsApp</span>
          </a>
        </div>
      </div>
    </section>
  );
};
