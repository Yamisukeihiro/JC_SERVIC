/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { ChevronDown, MessageCircle } from 'lucide-react';
import { whatsappUrl } from '../../config/business';
import { AppProvider } from './context/AppContext';
import { Navbar } from './ui/Navbar';
import { HeroSection } from './ui/HeroSection';
import { PromotionsSection } from './ui/PromotionsSection';
import { CatalogueSection } from './ui/CatalogueSection';
import { OrderSteps } from './ui/OrderSteps';
import { PacksSection } from './ui/PacksSection';
import { FAQSection } from './ui/FAQSection';
import { ContactSection } from './ui/ContactSection';
import { JournalSection } from './ui/JournalSection';
import { Footer } from './ui/Footer';
import { CartDrawer } from './ui/CartDrawer';
import { ServiceDetailModal } from './ui/ServiceDetailModal';
import { MobileBottomBar, useStoreMobile } from './ui/MobileBottomBar';
import { Toast } from './ui/Toast';

const topics = [
  ['commande', 'Comment commander ?', OrderSteps],
  ['faq', 'Questions fréquentes', FAQSection],
  ['contact', 'Coordonnées et formulaire', ContactSection],
] as const;

function MobileAssistance() {
  useEffect(() => {
    function revealTopic() {
      const id = location.hash.slice(1);
      if (!topics.some(([key]) => key === id)) return;
      const panel = document.getElementById(id)?.closest('details');
      if (panel) {
        panel.open = true;
        panel.scrollIntoView({ block: 'start' });
      }
    }
    revealTopic();
    window.addEventListener('hashchange', revealTopic);
    return () => window.removeEventListener('hashchange', revealTopic);
  }, []);

  return (
    <section id="assistance" className="store-shell phone-help" aria-labelledby="help-heading">
      <h2 id="help-heading">Besoin d’aide ?</h2>
      <a
        className="store-action store-action-dark"
        href={whatsappUrl('Bonjour JC Services, pouvez-vous me renseigner ?')}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={20} aria-hidden /> Écrire sur WhatsApp
      </a>
      {topics.map(([id, title, Section]) => (
        <details key={id} className="phone-fold" name="help-topics">
          <summary>
            {title}
            <ChevronDown size={18} aria-hidden />
          </summary>
          <Section />
        </details>
      ))}
    </section>
  );
}

function AppContent() {
  const mobile = useStoreMobile();

  return (
    <div
      data-store-mobile={mobile || undefined}
      className="min-h-screen flex flex-col transition-colors duration-200 pb-20 md:pb-0"
      style={{
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-main)',
      }}
    >
      {/* Barre de navigation sans bandeau ticker */}
      <a className="jc-skip" href="#contenu">
        Aller au contenu
      </a>
      <Navbar />

      {/* Contenu principal */}
      <main id="contenu" className="flex-1">
        <HeroSection />
        {!mobile && <PromotionsSection />}
        <CatalogueSection />
        <PacksSection />
        <JournalSection />
        {mobile ? (
          <MobileAssistance />
        ) : (
          <>
            <OrderSteps />
            <FAQSection />
            <ContactSection />
          </>
        )}
      </main>

      {/* Pied de page */}
      <Footer />

      {/* Tiroir latéral de Panier & Checkout */}
      <CartDrawer />

      {/* Modal d'inspection détaillée du service */}
      <ServiceDetailModal />

      {/* Notification Toast */}
      <Toast />

      {/* Barre mobile rapide de panier */}
      {mobile && <MobileBottomBar />}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
