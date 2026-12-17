import React from 'react';
import { ArrowRight, Play, PenTool, Sparkles } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { baseUnitPriceFor, durationOptions, promotionFor } from '../../../domain/catalogue';
import { packSavings } from '../domain/storeCatalogue';
import { formatFCFA } from '../../../data/services';
import { BrandIconBadge } from '../../../shared/ui/ServiceIcons';

const info = {
  'pack-cinema': {
    title: 'Soirées cinéma',
    icon: Play,
    tone: 'cinema',
    brands: ['netflix', 'prime'],
  },
  'pack-crea': {
    title: 'Studio créatif',
    icon: PenTool,
    tone: 'design',
    brands: ['canva', 'capcut'],
  },
  'pack-ia': {
    title: 'Duo intelligence artificielle',
    icon: Sparkles,
    tone: 'ai',
    brands: ['chatgpt', 'claude'],
  },
} as const;

export const PacksSection: React.FC = () => {
  const { setSelectedServiceModal, catalogue, catalogueCanOrder } = useApp();
  const packs = catalogue.filter((s) => s.category === 'packs');

  return (
    <section id="tarifs" className="store-section store-packs">
      <div className="store-shell">
        <div className="store-section-heading">
          <div>
            <p className="store-overline">Les formules groupées</p>
            <h2>Deux univers, un pack.</h2>
            <p>Retrouvez vos services complémentaires dans une seule offre.</p>
          </div>
        </div>

        <div className="store-pack-grid">
          {packs.map((pack) => {
            const meta = info[pack.id as keyof typeof info];
            if (!meta) return null;
            const Icon = meta.icon;
            const firstOpt = durationOptions(pack)[0];
            const promo = firstOpt ? promotionFor(pack, firstOpt) : undefined;
            const price = baseUnitPriceFor(pack);
            const regularCompare = promo?.regularPrice;
            const saving = catalogueCanOrder && firstOpt ? packSavings(catalogue, pack, firstOpt) : null;

            return (
              <article key={pack.id} className={'store-pack ' + meta.tone}>
                <div className="store-pack-top">
                  <Icon size={23} aria-hidden="true" />
                  <span>PACK JC</span>
                </div>
                <div className="store-pack-brands">
                  {meta.brands.map((b) => (
                    <BrandIconBadge key={b} iconKey={b} size="lg" />
                  ))}
                </div>
                <h3>{meta.title}</h3>
                <p>{pack.description}</p>
                <div className="store-pack-price">
                  <strong>
                    {regularCompare && regularCompare > price && (
                      <s className="mr-2 text-xs font-normal opacity-80">
                        {formatFCFA(regularCompare)}
                      </s>
                    )}
                    {formatFCFA(price)}
                  </strong>
                  <small>/ {firstOpt?.label}</small>
                </div>
                {saving && <p>Économie de {formatFCFA(saving)} par rapport aux achats séparés.</p>}
                {promo && (
                  <p className="!mb-3 !mt-0 font-mono text-xs font-semibold text-[#f6cb75]">
                    {promo.promotionName} · −{formatFCFA(promo.regularPrice - promo.price)}
                  </p>
                )}
                <button
                  type="button"
                  className="store-action store-action-light"
                  onClick={() => setSelectedServiceModal(pack)}
                >
                  <span>Voir la formule</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
