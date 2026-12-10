/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppProvider } from './context/AppContext';
import { Navbar } from '../../components/Navbar';
import { HeroSection } from './ui/HeroSection';
import { CatalogueSection } from './ui/CatalogueSection';
import { OrderSteps } from '../../components/OrderSteps';
import { PacksSection } from '../../components/PacksSection';
import { FAQSection } from './ui/FAQSection';
import { ContactSection } from './ui/ContactSection';
import { JournalSection } from './ui/JournalSection';
import { Footer } from './ui/Footer';
import { CartDrawer } from './ui/CartDrawer';
import { ServiceDetailModal } from '../../components/ServiceDetailModal';
import { MobileBottomBar } from '../../components/MobileBottomBar';
import { Toast } from '../../components/Toast';

function AppContent() {

  return (
    <div
      className="min-h-screen flex flex-col transition-colors duration-200 pb-20 md:pb-0"
      style={{
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-main)',
      }}
    >
      {/* Barre de navigation sans bandeau ticker */}
      <a className="jc-skip" href="#contenu">Aller au contenu</a>
      <Navbar />

      {/* Contenu principal */}
      <main id="contenu" className="flex-1">
        <HeroSection />
        <CatalogueSection />
        <PacksSection />
        <JournalSection />
        <OrderSteps />
        <FAQSection />
        <ContactSection />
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
      <MobileBottomBar />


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
