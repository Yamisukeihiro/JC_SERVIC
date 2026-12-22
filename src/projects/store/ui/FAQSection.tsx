import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PUBLIC_FAQ } from '../../../domain/publicFaq';
import { trackStoreEvent } from '../domain/analytics';

export const FAQSection: React.FC = () => {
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
                    className="w-full text-left px-5 py-5 flex items-center justify-between gap-4 cursor-pointer text-base sm:text-lg font-semibold leading-snug text-[var(--text-main)] hover:bg-[var(--bg-card-hover)] transition-colors"
                    aria-expanded={expanded}
                    aria-controls={id}
                  >
                    {question}
                    <ChevronDown
                      size={20}
                      aria-hidden="true"
                      className={`shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${expanded ? 'rotate-180 text-[var(--jc-amber-text)]' : ''}`}
                    />
                  </button>
                </h3>
                <p id={id} hidden={!expanded} className="px-5 pb-5 text-base leading-relaxed text-[var(--text-muted)] max-w-prose">
                  {answer}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
