import React, { useState } from 'react';
import { ChevronDown, HelpCircle, MessageCircle } from 'lucide-react';
import { PUBLIC_FAQ } from '../../../domain/publicFaq';
import { whatsappUrl } from '../../../config/business';
import { useApp } from '../context/AppContext';

export const FAQSection: React.FC = () => {
  const { isDarkMode } = useApp();
  const [openId, setOpenId] = useState<string | null>('faq-1');
  const [activeTab, setActiveTab] = useState<'all' | 'activation' | 'payment' | 'guarantee' | 'usage'>('all');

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
      className="py-14 sm:py-20 border-t transition-colors duration-200"
      style={{
        backgroundColor: isDarkMode ? '#0D1028' : '#F0E9DC',
        borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.12)' : 'rgba(16, 19, 49, 0.12)',
      }}
    >
      <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <span
            className="text-xs font-black tracking-widest uppercase block mb-1"
            style={{ color: isDarkMode ? '#FFCF85' : '#A45510' }}
          >
            Aide & Réponses
          </span>
          <h2
            className="text-2xl sm:text-4xl font-black tracking-tight"
            style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
          >
            Foire Aux Questions (F.A.Q)
          </h2>
          <p
            className="text-sm font-medium mt-2"
            style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
          >
            Les informations utiles pour préparer votre demande et confirmer les modalités.
          </p>
        </div>

        {/* Filtres de catégories FAQ */}
        <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto pb-3 mb-8 no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveTab(tab.id)}
                className="px-4 py-2 rounded-xl text-xs font-black shrink-0 whitespace-nowrap transition-all cursor-pointer shadow-2xs"
                style={{
                  backgroundColor: isActive
                    ? '#A45510'
                    : isDarkMode
                    ? '#202443'
                    : '#FFFFFF',
                  color: isActive ? '#FFFFFF' : isDarkMode ? '#F9F4E9' : '#101331',
                  border: isActive
                    ? '1px solid #A45510'
                    : isDarkMode
                    ? '1px solid rgba(249, 244, 233, 0.12)'
                    : '1px solid rgba(16, 19, 49, 0.12)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Accordéon FAQ */}
        <div className="space-y-3.5">
          {filteredFaqs.map((faq) => {
            const isOpen = openId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-2xl border overflow-hidden transition-all duration-200"
                style={{
                  backgroundColor: isDarkMode ? '#202443' : '#FFFFFF',
                  borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.14)' : 'rgba(16, 19, 49, 0.12)',
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(faq.id)}
                  className="w-full text-left px-6 py-4 flex items-center justify-between gap-4 cursor-pointer hover:opacity-90 transition-opacity"
                  aria-expanded={isOpen}
                >
                  <span
                    className="text-sm sm:text-base font-black leading-snug"
                    style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                  >
                    {faq.question}
                  </span>
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                    style={{
                      backgroundColor: isDarkMode ? '#101331' : '#F9F4E9',
                      color: isDarkMode ? '#FFCF85' : '#A45510',
                    }}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </button>

                {isOpen && (
                  <div
                    className="px-6 pb-5 pt-1 text-xs sm:text-sm font-medium leading-relaxed border-t"
                    style={{
                      borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.08)' : 'rgba(16, 19, 49, 0.08)',
                      color: isDarkMode ? '#CED1E4' : '#44485E',
                    }}
                  >
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer d'assistance sous la FAQ */}
        <div
          className="mt-10 p-6 rounded-3xl border flex flex-col sm:flex-row items-center justify-between gap-5"
          style={{
            backgroundColor: isDarkMode ? '#202443' : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.15)',
          }}
        >
          <div className="flex items-center gap-3.5 text-center sm:text-left">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0 shadow-md"
              style={{ backgroundColor: '#39467E' }}
            >
              <HelpCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-black" style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}>
                Vous avez une question non listée ?
              </p>
              <p className="text-xs font-medium" style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}>
                Contactez notre assistance sur WhatsApp pour convenir des modalités.
              </p>
            </div>
          </div>

          <a
            href={whatsappUrl("Bonjour JC Services, j’ai une question spécifique.")}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-black text-xs text-white shadow-md transition-transform active:scale-95 whitespace-nowrap cursor-pointer hover:opacity-95"
            style={{ backgroundColor: '#A45510' }}
          >
            <MessageCircle className="w-4 h-4" />
            Écrire sur WhatsApp
          </a>
        </div>
      </div>
    </section>
  );
};
