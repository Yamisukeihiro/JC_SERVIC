import React, { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowUpRight, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  formatSyncTimestamp,
  publishStoreSync,
  type StoreSyncScope,
} from '../../../shared/domain/storeSync';
import { StatusBadge } from '../../../shared/ui/ManagerPrimitives';

interface SyncSnapshot {
  state: 'idle' | 'syncing' | 'synced' | 'error';
  publicOffers: number | null;
  activePromotions: number | null;
  lastSyncedAt: number | null;
  note: string;
}

export function StoreSyncBar({
  client,
  scope = 'all',
  onSync,
}: {
  client: SupabaseClient;
  scope?: StoreSyncScope;
  onSync?: () => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<SyncSnapshot>({
    state: 'idle',
    publicOffers: null,
    activePromotions: null,
    lastSyncedAt: null,
    note: '',
  });

  const runSync = useCallback(
    async (broadcast: boolean) => {
      setSnapshot((prev) => ({ ...prev, state: 'syncing', note: '' }));
      try {
        if (broadcast && onSync) {
          await onSync();
        }
        const [hist, added, promos] = await Promise.all([
          client.rpc('jc_historical_catalogue_v3'),
          client.rpc('jc_public_manager_offers_v2'),
          client.rpc('jc_public_promotions_v33'),
        ]);
        if (hist.error || added.error || promos.error) {
          throw Error('Store sync verification failed');
        }
        const histCount = Array.isArray(hist.data)
          ? hist.data.filter(
              (item) =>
                item &&
                typeof item === 'object' &&
                (item as { active?: boolean }).active !== false
            ).length
          : 0;
        const addedCount = Array.isArray(added.data) ? added.data.length : 0;
        const promoCount = Array.isArray(promos.data) ? promos.data.length : 0;
        const now = Date.now();
        if (broadcast) {
          publishStoreSync(scope, 'Synchronisation manuelle');
        }
        setSnapshot({
          state: 'synced',
          publicOffers: histCount + addedCount,
          activePromotions: promoCount,
          lastSyncedAt: now,
          note: broadcast
            ? 'Signal de synchronisation envoyé à tous les onglets JC Store ouverts.'
            : '',
        });
      } catch {
        setSnapshot((prev) => ({
          ...prev,
          state: 'error',
          note: 'Impossible de vérifier la projection publique JC Store pour le moment.',
        }));
      }
    },
    [client, onSync, scope]
  );

  useEffect(() => {
    void runSync(false);
  }, [runSync]);

  return (
    <div className="jc-store-sync-bar" role="region" aria-label="Synchronisation JC Manager et JC Store">
      <div className="jc-store-sync-info">
        <div className="jc-store-sync-title-row">
          <CheckCircle2 size={16} aria-hidden="true" />
          <strong>Synchronisation JC Manager ↔ JC Store</strong>
          <StatusBadge
            tone={
              snapshot.state === 'synced'
                ? 'ok'
                : snapshot.state === 'error'
                  ? 'warn'
                  : 'info'
            }
          >
            {snapshot.state === 'syncing'
              ? 'Synchronisation…'
              : snapshot.state === 'synced'
                ? 'Synchronisé'
                : snapshot.state === 'error'
                  ? 'À vérifier'
                  : 'Prêt'}
          </StatusBadge>
        </div>
        <p className="jc-store-sync-meta">
          {snapshot.publicOffers !== null && snapshot.activePromotions !== null
            ? `${snapshot.publicOffers} offre(s) publique(s) · ${snapshot.activePromotions} promotion(s) active(s) sur JC Store`
            : 'Vérification en cours des offres et promotions publiées sur JC Store.'}
          {snapshot.lastSyncedAt
            ? ` · Dernière vérification à ${formatSyncTimestamp(snapshot.lastSyncedAt)}`
            : ''}
        </p>
        {snapshot.note && (
          <p role="status" className="jc-store-sync-note">
            {snapshot.note}
          </p>
        )}
      </div>

      <div className="jc-store-sync-actions">
        <button
          type="button"
          disabled={snapshot.state === 'syncing'}
          onClick={() => void runSync(true)}
        >
          <RefreshCw
            size={14}
            className={snapshot.state === 'syncing' ? 'animate-spin' : undefined}
            aria-hidden="true"
          />
          <span>Synchroniser JC Store</span>
        </button>
        <a
          className="jc-store-sync-link"
          href="/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>Ouvrir JC Store</span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
