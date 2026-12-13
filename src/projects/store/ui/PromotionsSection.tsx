import React, { useMemo } from 'react';
import { ArrowRight, CalendarClock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../shared/ui/ServiceIcons';
import { formatFCFA } from '../../../data/services';
import { activePromotionsSummary, familyOf } from '../domain/storeCatalogue';

function formatEndDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function PromotionsSection({ compact = false }: { compact?: boolean }) {
  const { catalogue, setSelectedServiceModal } = useApp();

  const promotions = useMemo(() => activePromotionsSummary(catalogue), [catalogue]);

  const [expanded, setExpanded] = React.useState(false);
  if (promotions.length === 0) return null;

  if (compact) {
    return (
      <section id="promotions" aria-label="Promotions en cours" className="phone-promos">
        {promotions.slice(0, expanded ? promotions.length : 1).map((p) => (
          <button
            type="button"
            className="phone-promo"
            key={p.service.id + p.option.label}
            onClick={() => setSelectedServiceModal(p.service, p.option.label)}
          >
            <strong>−{p.percent}%</strong>
            <span>
              {p.service.name} · {p.option.label}
              <small>
                <s>{formatFCFA(p.regularPrice)}</s> {formatFCFA(p.promoPrice)}
              </small>
              <small>Jusqu’au {formatEndDate(p.endsAt)}</small>
            </span>
            <ArrowRight size={18} aria-hidden />
          </button>
        ))}
        {promotions.length > 1 && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Réduire' : 'Toutes les promotions (' + promotions.length + ')'}
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      id="promotions"
      className="store-section bg-[var(--bg-subtle)] border-y border-[var(--border-subtle)]"
      aria-labelledby="promotions-title"
    >
      <div className="store-shell">
        <div className="store-section-heading">
          <div>
            <p className="store-overline text-[var(--jc-amber-text)]">Offres du moment</p>
            <h2 id="promotions-title">Promotions en cours.</h2>
            <p>
              Réductions temporaires appliquées directement aux formules éligibles. Les tarifs
              habituels restent affichés en toute transparence.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {promotions.map((p) => (
            <article
              key={`${p.service.id}-${p.option.label}`}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 flex flex-col justify-between gap-4 shadow-[var(--jc-shadow-xs)] hover:border-[var(--jc-amber)] hover:shadow-[var(--jc-shadow-sm)] transition-all"
            >
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-1.5 shrink-0">
                      <BrandIconBadge
                        iconKey={p.service.iconKey}
                        logoUrl={p.service.logoUrl}
                        size="md"
                      />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-[var(--jc-amber-text)] truncate">
                        {p.promotionName}
                      </span>
                      <h3 className="text-base font-extrabold leading-snug text-[var(--text-main)] truncate">
                        {familyOf(p.service).title}
                      </h3>
                    </div>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-md bg-[var(--jc-amber-soft)] border border-[var(--jc-amber-border)] font-mono text-xs font-bold text-[var(--jc-amber-text)] tabular-nums">
                    −{p.percent}%
                  </span>
                </div>

                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Formule <strong className="text-[var(--text-main)]">{p.option.label}</strong> ·{' '}
                  {p.service.name}
                </p>

                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-4 py-3 flex items-baseline justify-between gap-2 flex-wrap">
                  <div>
                    <s className="block font-mono text-xs text-[var(--text-muted)] tabular-nums">
                      {formatFCFA(p.regularPrice)}
                    </s>
                    <strong className="font-mono text-xl font-bold text-[var(--text-main)] tabular-nums">
                      {formatFCFA(p.promoPrice)}
                    </strong>
                  </div>
                  <span className="text-xs font-bold text-[var(--jc-ok-fg)] tabular-nums">
                    Économie : {formatFCFA(p.savings)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                  <CalendarClock size={13} aria-hidden="true" />
                  <span>Jusqu’au {formatEndDate(p.endsAt)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedServiceModal(p.service, p.option.label)}
                  className="jc-primary inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg text-xs font-bold cursor-pointer"
                >
                  <span>Profiter de l’offre</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
