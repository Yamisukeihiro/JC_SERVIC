import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ArrowRight,
  CalendarClock,
  Compass,
  Library,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { StaffRole } from '../domain/dashboard';
import { searchPattern } from '../domain/operationHelpers';
import {
  filterNavigationShortcuts,
  searchCatalogOffers,
  type SearchNavShortcut,
} from '../domain/globalSearch';
import './global-search.css';

export type GlobalSearchAction =
  | { kind: 'navigate'; view: SearchNavShortcut['view']; filter?: string }
  | { kind: 'client'; id: string; name: string; phone: string }
  | { kind: 'subscription'; id: string; label: string; customerName: string }
  | { kind: 'catalog'; id: string; name: string };

interface ClientHit {
  id: string;
  name: string;
  phone: string;
  archived_at?: string | null;
}

interface SubscriptionHit {
  id: string;
  customerName: string;
  offerLabel: string;
  status: string;
  endsOn: string;
}

interface PaletteItem {
  key: string;
  group: 'Raccourcis' | 'Clients' | 'Abonnements' | 'Catalogue';
  title: string;
  meta: string;
  action: GlobalSearchAction;
}

const V2_STATUS_LABELS: Record<string, string> = {
  draft: 'Brouillon',
  planned: 'Planifié',
  pending_activation: 'En attente',
  active: 'Actif',
  due_soon: 'Sous 7 jours',
  expired: 'Expiré',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  archived: 'Archivé',
};

export function GlobalSearchPalette({
  open,
  onClose,
  client,
  role,
  unified,
  shortcuts,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  client: SupabaseClient;
  role: StaffRole;
  unified: boolean;
  shortcuts: readonly SearchNavShortcut[];
  onSelect: (action: GlobalSearchAction) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [clientHits, setClientHits] = useState<ClientHit[]>([]);
  const [subHits, setSubHits] = useState<SubscriptionHit[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setActiveIndex(0);
    setClientHits([]);
    setSubHits([]);
    setRemoteError(false);
    setSearching(false);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setClientHits([]);
      setSubHits([]);
      setSearching(false);
      setRemoteError(false);
      return;
    }

    let live = true;
    const seq = ++requestSeq.current;
    setSearching(true);
    setRemoteError(false);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const pattern = searchPattern(trimmed);

          const clientsPromise = (async (): Promise<ClientHit[]> => {
            const [byName, byPhone] = await Promise.all([
              client
                .from('jc_customers')
                .select(unified ? 'id,name,phone,archived_at' : 'id,name,phone')
                .ilike('name', pattern)
                .order('name')
                .limit(6),
              client
                .from('jc_customers')
                .select(unified ? 'id,name,phone,archived_at' : 'id,name,phone')
                .ilike('phone', pattern)
                .order('name')
                .limit(6),
            ]);
            const merged = new Map<string, ClientHit>();
            for (const row of [...(byName.data ?? []), ...(byPhone.data ?? [])]) {
              const r = row as unknown as ClientHit;
              if (r?.id && !merged.has(r.id)) merged.set(r.id, r);
            }
            return Array.from(merged.values()).slice(0, 6);
          })();

          const subsPromise = (async (): Promise<SubscriptionHit[]> => {
            if (unified) {
              const res = await client.rpc('jc_list_subscriptions_v2', {
                p_query: trimmed,
                p_status: 'all',
                p_offset: 0,
                p_customer: null,
              });
              if (res.error || !Array.isArray(res.data?.rows)) return [];
              return (
                res.data.rows as Array<{
                  id: string;
                  customer_name: string;
                  historical_label: string;
                  displayed_formula_label?: string | null;
                  formula_label?: string | null;
                  status: string;
                  ends_on?: string | null;
                  latest_ends_on?: string | null;
                }>
              )
                .slice(0, 6)
                .map((r) => ({
                  id: r.id,
                  customerName: r.customer_name,
                  offerLabel: r.displayed_formula_label || r.formula_label || r.historical_label,
                  status: V2_STATUS_LABELS[r.status] ?? r.status,
                  endsOn: r.ends_on ?? r.latest_ends_on ?? '',
                }));
            }

            if (role === 'owner') {
              const res = await client.rpc('jc_subscription_register', {
                p_query: trimmed,
                p_filter: 'all',
                p_offset: 0,
              });
              if (res.error || !Array.isArray(res.data?.rows)) return [];
              return (
                res.data.rows as Array<{
                  id: string;
                  last_name: string;
                  first_name?: string | null;
                  service: string;
                  expires_on: string;
                  archived?: boolean;
                }>
              )
                .slice(0, 6)
                .map((r) => ({
                  id: r.id,
                  customerName: [r.first_name, r.last_name].filter(Boolean).join(' ').trim(),
                  offerLabel: r.service,
                  status: r.archived ? 'Archivé' : 'Enregistré',
                  endsOn: r.expires_on,
                }));
            }

            const res = await client
              .from('jc_subscriptions')
              .select(
                'id,expires_on,jc_order_items!inner(product_name,jc_orders!inner(jc_customers!inner(name)))'
              )
              .ilike('jc_order_items.jc_orders.jc_customers.name', pattern)
              .order('expires_on')
              .limit(6);
            if (res.error || !Array.isArray(res.data)) return [];
            return (
              res.data as unknown as Array<{
                id: string;
                expires_on: string;
                jc_order_items?: {
                  product_name?: string;
                  jc_orders?: { jc_customers?: { name?: string } | null } | null;
                } | null;
              }>
            ).map((r) => ({
              id: r.id,
              customerName: r.jc_order_items?.jc_orders?.jc_customers?.name ?? 'Client',
              offerLabel: r.jc_order_items?.product_name ?? 'Abonnement',
              status: 'Store',
              endsOn: r.expires_on,
            }));
          })();

          const [clientsFound, subsFound] = await Promise.all([clientsPromise, subsPromise]);
          if (live && seq === requestSeq.current) {
            setClientHits(clientsFound);
            setSubHits(subsFound);
          }
        } catch {
          if (live && seq === requestSeq.current) {
            setRemoteError(true);
          }
        } finally {
          if (live && seq === requestSeq.current) {
            setSearching(false);
          }
        }
      })();
    }, 180);

    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [open, query, client, role, unified]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    for (const c of clientHits) {
      list.push({
        key: `client:${c.id}`,
        group: 'Clients',
        title: c.name,
        meta: [c.phone || 'Téléphone non renseigné', c.archived_at ? 'Archivé' : 'Client actif'].join(' · '),
        action: { kind: 'client', id: c.id, name: c.name, phone: c.phone },
      });
    }

    for (const s of subHits) {
      list.push({
        key: `sub:${s.id}`,
        group: 'Abonnements',
        title: `${s.customerName} — ${s.offerLabel}`,
        meta: [s.status, s.endsOn ? `Fin : ${s.endsOn}` : ''].filter(Boolean).join(' · '),
        action: {
          kind: 'subscription',
          id: s.id,
          label: s.offerLabel,
          customerName: s.customerName,
        },
      });
    }

    for (const offer of searchCatalogOffers(query, 5)) {
      list.push({
        key: `cat:${offer.id}`,
        group: 'Catalogue',
        title: offer.name,
        meta: `${offer.category} · ${offer.priceLabel}`,
        action: { kind: 'catalog', id: offer.id, name: offer.name },
      });
    }

    for (const nav of filterNavigationShortcuts(shortcuts, query)) {
      list.push({
        key: `nav:${nav.id}`,
        group: 'Raccourcis',
        title: nav.label,
        meta: nav.subtitle,
        action: { kind: 'navigate', view: nav.view, filter: nav.filter },
      });
    }

    return list;
  }, [clientHits, subHits, query, shortcuts]);

  useEffect(() => {
    setActiveIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  const grouped = useMemo(() => {
    const order: PaletteItem['group'][] = ['Clients', 'Abonnements', 'Catalogue', 'Raccourcis'];
    return order
      .map((group) => ({
        group,
        entries: items
          .map((item, flatIndex) => ({ item, flatIndex }))
          .filter((x) => x.item.group === group),
      }))
      .filter((g) => g.entries.length > 0);
  }, [items]);

  if (!open) return null;

  const choose = (item: PaletteItem) => {
    onSelect(item.action);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) setActiveIndex((i) => (i + 1) % items.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) setActiveIndex((i) => (i - 1 + items.length) % items.length);
      return;
    }
    if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      choose(items[activeIndex]);
    }
  };

  const iconForGroup = (group: PaletteItem['group']) => {
    if (group === 'Clients') return Users;
    if (group === 'Abonnements') return CalendarClock;
    if (group === 'Catalogue') return Library;
    return Compass;
  };

  return (
    <div
      className="jc-cmdk-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="jc-cmdk-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Recherche globale JC Manager"
        onKeyDown={handleKeyDown}
      >
        <div className="jc-cmdk-input-row">
          <Search size={18} className="jc-cmdk-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="jc-cmdk-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Rechercher un client, téléphone, abonnement, offre ou module…"
            aria-label="Rechercher dans JC Manager"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="jc-cmdk-clear"
              aria-label="Effacer la recherche"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="jc-cmdk-close"
            onClick={onClose}
            aria-label="Fermer la recherche"
          >
            <span>Échap</span>
          </button>
        </div>

        <div className="jc-cmdk-body" role="listbox" aria-label="Résultats de recherche">
          {searching && (
            <p className="jc-cmdk-status" role="status">
              Recherche dans les clients et abonnements…
            </p>
          )}

          {remoteError && (
            <p className="jc-cmdk-status is-warn" role="alert">
              Recherche distante temporairement indisponible. Les raccourcis et offres restent accessibles.
            </p>
          )}

          {!searching && items.length === 0 && (
            <div className="jc-cmdk-empty">
              <strong>Aucun résultat pour « {query.trim()} »</strong>
              <p>Essayez un prénom, un numéro (+226…), un service ou un nom de module.</p>
            </div>
          )}

          {grouped.map(({ group, entries }) => {
            const Icon = iconForGroup(group);
            return (
              <div key={group} className="jc-cmdk-group">
                <div className="jc-cmdk-group-title">{group}</div>
                <ul className="jc-cmdk-list">
                  {entries.map(({ item, flatIndex }) => {
                    const selected = flatIndex === activeIndex;
                    return (
                      <li key={item.key}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={selected ? 'jc-cmdk-item is-active' : 'jc-cmdk-item'}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => choose(item)}
                        >
                          <Icon size={16} className="jc-cmdk-item-icon" aria-hidden="true" />
                          <span className="jc-cmdk-item-copy">
                            <strong>{item.title}</strong>
                            <small>{item.meta}</small>
                          </span>
                          <ArrowRight size={14} className="jc-cmdk-item-arrow" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        <footer className="jc-cmdk-footer">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> naviguer
          </span>
          <span>
            <kbd>Entrée</kbd> ouvrir
          </span>
          <span>
            <kbd>Échap</kbd> fermer
          </span>
        </footer>
      </div>
    </div>
  );
}
