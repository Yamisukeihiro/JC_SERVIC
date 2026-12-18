/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { initStoreAnalytics } from './domain/analytics';
import { Navbar } from './ui/Navbar';
import { HeroSection } from './ui/HeroSection';
import { PromotionsSection } from './ui/PromotionsSection';
import { CatalogueSection } from './ui/CatalogueSection';
import { OrderSteps } from './ui/OrderSteps';
import { PacksSection } from './ui/PacksSection';
import { FAQSection } from './ui/FAQSection';
import { ContactSection } from './ui/ContactSection';
import { Footer } from './ui/Footer';
import { MobileBottomBar } from './ui/MobileBottomBar';
import { Toast } from './ui/Toast';

const CartDrawer = lazy(() =>
  import('./ui/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const ServiceDetailModal = lazy(() =>
  import('./ui/ServiceDetailModal').then((m) => ({ default: m.ServiceDetailModal }))
);

function AppContent() {
  const { isCartOpen, selectedServiceModal, catalogueStatus } = useApp();
  const initialSection = React.useRef(window.location.hash.slice(1));
  const [cartEverOpened, setCartEverOpened] = useState(false);
  const [detailEverOpened, setDetailEverOpened] = useState(false);

  useEffect(() => {
    // Preserve bookmarks for the former home-page guides section.
    if (window.location.hash === '#journal' && !window.location.search) {
      window.location.replace('/guides/');
      return;
    }
    initStoreAnalytics();
  }, []);

  // Direct links to sections below the catalogue need its final layout.
  useEffect(() => {
    const id = initialSection.current;
    if (catalogueStatus === 'loading' || !['tarifs', 'commande', 'faq', 'contact'].includes(id)) return;
    const frame = requestAnimationFrame(() => {
      initialSection.current = '';
      if (window.location.hash === '#' + id && !selectedServiceModal && !isCartOpen) {
        document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [catalogueStatus, selectedServiceModal, isCartOpen]);

  useEffect(() => {
    if (isCartOpen && !cartEverOpened) setCartEverOpened(true);
  }, [isCartOpen, cartEverOpened]);

  useEffect(() => {
    if (selectedServiceModal && !detailEverOpened) setDetailEverOpened(true);
  }, [selectedServiceModal, detailEverOpened]);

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
        <PromotionsSection />
        <CatalogueSection />
        <PacksSection />
        <OrderSteps />
        <FAQSection />
        <ContactSection />
      </main>

      {/* Pied de page */}
      <Footer />

      {/* Tiroir latéral de Panier & Checkout (chargé à la demande) */}
      {(isCartOpen || cartEverOpened) && (
        <Suspense fallback={null}>
          <CartDrawer />
        </Suspense>
      )}

      {/* Modal d'inspection détaillée du service (chargée à la demande) */}
      {(selectedServiceModal || detailEverOpened) && (
        <Suspense fallback={null}>
          <ServiceDetailModal />
        </Suspense>
      )}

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
