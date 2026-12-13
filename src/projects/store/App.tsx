/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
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
import { MobileBottomBar } from './ui/MobileBottomBar';
import { Toast } from './ui/Toast';

import { useStoreMobile } from './ui/useStoreMobile';
import { MobileAssistance } from './ui/MobileAssistance';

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
