import React, { useState, useEffect } from 'react';
import { Sun, Moon, ShoppingBag, Menu, X, Search, MessageCircle } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { SiteLogo } from '../../../shared/ui/SiteLogo';
import { BUSINESS, whatsappUrl } from '../../../config/business';

import { useStoreMobile } from './MobileBottomBar';

const phoneLinks = [
  ['Packs', '#tarifs'],
  ['Guides pratiques', '#journal'],
  ['Comment commander ?', '#commande'],
  ['Questions fréquentes', '#faq'],
  ['Toutes les fiches', '/offres/'],
] as const;

const links = [
  ['Catalogue', '#catalogue'],
  ['Packs', '#tarifs'],
  ['Le journal', '#journal'],
  ['Commander', '#commande'],
  ['Aide', '#faq'],
] as const;

export const Navbar: React.FC = () => {
  const { isDarkMode, toggleDarkMode, cartCount, setIsCartOpen } = useApp();
  const mobile = useStoreMobile();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const search = () => {
    setOpen(false);
    const input = document.getElementById('catalogue-search');
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start' });
    input?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open || !mobile) return;
    const dismiss = (event: Event) => {
      if (!(event.target as Element)?.closest?.('.store-header')) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [mobile, open]);

  return (
    <header className="store-header">
      <div className="store-utility">
        <div className="store-shell">
          <span>Services numériques &amp; accessoires · Burkina Faso</span>
          <a
            href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={14} aria-hidden="true" />
            <span>{BUSINESS.whatsappDisplay}</span>
          </a>
        </div>
      </div>

      <div className="store-shell store-nav">
        <a href="#accueil" aria-label="JC Services — Accueil" onClick={() => setOpen(false)}>
          <SiteLogo store />
        </a>

        <nav className="store-nav-links" aria-label="Navigation principale">
          {links.map(([label, href]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>

        <div className="store-nav-actions">
          {!mobile && (
            <>
              <button
                type="button"
                className="store-icon"
                aria-label="Rechercher une offre"
                onClick={search}
              >
                <Search size={20} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="store-icon store-desktop-theme"
                aria-label={isDarkMode ? 'Activer le mode clair' : 'Activer le mode sombre'}
                onClick={toggleDarkMode}
              >
                {isDarkMode ? (
                  <Sun size={19} aria-hidden="true" />
                ) : (
                  <Moon size={19} aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                className="store-bag"
                aria-label={`Panier (${cartCount} article${cartCount > 1 ? 's' : ''})`}
                onClick={() => setIsCartOpen(true)}
              >
                <ShoppingBag size={18} aria-hidden="true" />
                <span className="store-bag-label">Panier</span>
                <span className="store-count">{cartCount}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="store-icon store-menu"
            aria-label="Menu principal"
            aria-expanded={open}
            aria-controls="store-mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {mobile && <span>{open ? 'Fermer' : 'Menu'}</span>}
            {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open && (
        <nav
          id="store-mobile-menu"
          aria-label="Navigation mobile"
          className="store-mobile-menu store-shell border-t border-[var(--border-subtle)]"
        >
          {(mobile ? phoneLinks : links).map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="rounded-lg hover:bg-[var(--bg-elevated)]"
              onClick={() => setOpen(false)}
            >
              {label}
            </a>
          ))}
          <a
            href="#contact"
            className="rounded-lg hover:bg-[var(--bg-elevated)]"
            onClick={() => setOpen(false)}
          >
            Contact
          </a>
          <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold"
              onClick={() => {
                toggleDarkMode();
                setOpen(false);
              }}
            >
              {isDarkMode ? (
                <Sun size={15} aria-hidden="true" />
              ) : (
                <Moon size={15} aria-hidden="true" />
              )}
              <span>{isDarkMode ? 'Thème clair' : 'Thème sombre'}</span>
            </button>
            <a
              href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
              onClick={() => setOpen(false)}
            >
              <MessageCircle size={15} aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          </div>
        </nav>
      )}
    </header>
  );
};
