import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Eye,
  Download,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  MessageCircle,
} from 'lucide-react';
import {
  directLabels,
  uuid,
  type DirectMethod,
} from '../../../domain/paymentLink';
import { formatFCFA } from '../../../data/services';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  ManagerDrawer,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';
import { clientWhatsAppLink } from '../../manager/domain/phase4Helpers';

type Request = {
  id: string;
  requestId: string;
  name: string;
  phone: string;
  method: DirectMethod;
  recipient: string;
  holder: string;
  amount: number;
  reference: string;
  createdAt: string;
  items: { product_name: string; duration: string; quantity: number; unit_price: number }[];
  orderId: string | null;
};

type ProofPreview = {
  request: Request;
  dataUrl: string;
};

export function ManagerPaymentLinks({
  client,
  onChanged,
}: {
  client: SupabaseClient;
  onChanged: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'verified'>('all');

  const [rows, setRows] = useState<Request[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);

  const [selected, setSelected] = useState('');
  const [reference, setReference] = useState('');
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const [publicEnabled, setPublicEnabled] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<ProofPreview | null>(null);

  const lock = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const closePreview = () => setPreview(null);

  const authorize = async () => {
    const q = await client.rpc('jc_my_role');
    if (q.error || q.data !== 'owner') throw Error();
  };

  useEffect(() => {
    let active = true;
    setReady(false);
    setPublicEnabled(null);
    setRows([]);
    void (async () => {
      try {
        await authorize();
        const [q, s] = await Promise.all([
          client.rpc('jc_list_direct_requests', { p_offset: page * 30 }),
          client.rpc('jc_direct_safety_status'),
        ]);
        if (
          q.error ||
          !Array.isArray(q.data?.rows) ||
          q.data.rows.length !== Math.min(30, Math.max(0, q.data.count - page * 30))
        ) {
          throw Error();
        }
        await authorize();
        if (active) {
          setPublicEnabled(
            !s.error && typeof s.data?.publicEnabled === 'boolean' ? s.data.publicEnabled : null
          );
          setRows(q.data.rows);
          setCount(q.data.count);
          setReady(true);
        }
      } catch {
        if (active) setMessage('Module indisponible. Vérifiez la migration et votre accès.');
      }
    })();
    return () => {
      active = false;
    };
  }, [client, page, revision]);

  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await authorize();
      await task();
    } catch {
      if (alive.current) setMessage('Opération non confirmée. Actualisez et vérifiez les données.');
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const fetchProof = async (p: Request) => {
    const q = await client.rpc('jc_download_payment_proof', { p_id: p.id });
    if (
      q.error ||
      !['image/png', 'image/jpeg'].includes(q.data?.mime) ||
      typeof q.data?.base64 !== 'string' ||
      q.data.base64.length > 720000
    ) {
      throw Error();
    }
    await authorize();
    const bytes = Uint8Array.from(atob(q.data.base64), (c) => c.charCodeAt(0));
    if (bytes.length > 524288) throw Error();
    return {
      mime: q.data.mime as 'image/png' | 'image/jpeg',
      bytes,
      base64: q.data.base64 as string,
    };
  };

  const openSecurePreview = (p: Request) =>
    void run(async () => {
      const { mime, base64 } = await fetchProof(p);
      if (!alive.current) return;
      setPreview({ request: p, dataUrl: `data:${mime};base64,${base64}` });
    });

  const download = (p: Request) =>
    void run(async () => {
      const { mime, bytes } = await fetchProof(p);
      if (!alive.current) return;
      const object = URL.createObjectURL(new Blob([bytes], { type: mime }));
      const a = document.createElement('a');
      a.href = object;
      a.download = 'justificatif-' + p.id + (mime === 'image/png' ? '.png' : '.jpg');
      a.click();
      setTimeout(() => URL.revokeObjectURL(object), 1000);
    });

  const accept = (p: Request) => {
    if (!verified || reference.trim() !== p.reference || p.orderId) return;
    void run(async () => {
      const q = await client.rpc('jc_accept_direct_payment', {
        p_id: p.id,
        p_verified_reference: reference.trim(),
      });
      if (q.error || !uuid(q.data)) throw Error();
      if (alive.current) {
        setSelected('');
        setVerified(false);
        setReference('');
        closePreview();
        setRevision((n) => n + 1);
        setMessage('Règlement vérifié et commande créée : ' + q.data);
        onChanged();
      }
    });
  };

  const pendingCount = rows.filter((r) => !r.orderId).length;
  const visibleRows = rows.filter((r) =>
    statusFilter === 'all' ? true : statusFilter === 'pending' ? !r.orderId : Boolean(r.orderId)
  );
  return (
    <section className="manager-panel jc-payments-workspace">
      <header className="jc-v2-register-head">
        <div>
          <h2>Historique des justificatifs</h2>
          <p>Les justificatifs reçus avant la suspension restent accessibles pour vérification.</p>
        </div>
        <div className="manager-line">
          <StatusBadge tone={publicEnabled ? 'warn' : 'neutral'}>
            {publicEnabled === null
              ? 'Paiement public : état indisponible'
              : publicEnabled
                ? 'Paiement public actif sur le serveur'
                : 'Paiement public suspendu'}
          </StatusBadge>
          <button type="button" disabled={busy} onClick={() => setRevision((n) => n + 1)}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser les justificatifs</span>
          </button>
        </div>
      </header>

      {message && (
        <FeedbackBanner
          tone={
            message.includes('non confirmée') || message.includes('indisponible')
              ? 'warning'
              : 'success'
          }
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

        <div className="jc-proofs-section">
          <div className="jc-quick-filters" role="group" aria-label="Filtrer les justificatifs">
            {[
              { id: 'all', label: `Tous (${rows.length})` },
              { id: 'pending', label: `À vérifier (${pendingCount})` },
              { id: 'verified', label: `Vérifiés (${rows.length - pendingCount})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className="jc-quick-filter-btn"
                aria-pressed={statusFilter === f.id}
                onClick={() => setStatusFilter(f.id as 'all' | 'pending' | 'verified')}
              >
                {f.label}
              </button>
            ))}
          </div>

          <h3>Justificatifs reçus</h3>

          {!ready ? (
            <LoadingState label="Chargement des justificatifs sécurisés…" rows={3} />
          ) : (
            <>
              <p className="jc-results-meta">
                <strong>{count}</strong> justificatif(s) · Les captures restent privées et ne sont
                jamais publiées sur une URL publique.
              </p>

              {visibleRows.length === 0 ? (
                <EmptyState
                  title="Aucun justificatif dans cette vue."
                  description="Les nouvelles preuves transmises depuis JC Store apparaîtront ici en priorité."
                />
              ) : (
                <div className="manager-list jc-proofs-list">
                  {visibleRows.map((p) => {
                    const waLink = clientWhatsAppLink(p.phone);
                    const isPending = !p.orderId;
                    return (
                      <article
                        key={p.id}
                        className={`jc-proof-card${isPending ? ' is-attention' : ''}`}
                      >
                        <div className="jc-proof-card-top">
                          <div>
                            <strong>
                              {p.name} · {formatFCFA(p.amount)}
                            </strong>
                            <span className="jc-cell-sub">
                              {p.requestId} · {p.phone} · {p.createdAt.slice(0, 10)}
                            </span>
                          </div>
                          <StatusBadge tone={isPending ? 'warn' : 'ok'}>
                            {p.orderId
                              ? 'Règlement vérifié · commande ' + p.orderId
                              : 'Déclaré, à vérifier'}
                          </StatusBadge>
                        </div>

                        <div className="jc-proof-meta-grid">
                          <div>
                            <small>Moyen &amp; compte de réception</small>
                            <span>
                              {directLabels[p.method]} · {p.recipient} · {p.holder}
                            </span>
                          </div>
                          <div>
                            <small>Référence déclarée</small>
                            <span className="jc-mono">Référence : {p.reference}</span>
                          </div>
                          <div>
                            <small>Articles demandés</small>
                            <div className="jc-proof-items">
                              {p.items.map((i, j) => (
                                <span key={j}>
                                  {i.product_name} · {i.duration} × {i.quantity} ·{' '}
                                  {formatFCFA(i.unit_price)}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="manager-line">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openSecurePreview(p)}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>Aperçu sécurisé</span>
                          </button>
                          <button type="button" disabled={busy} onClick={() => download(p)}>
                            <Download size={14} aria-hidden="true" />
                            <span>Télécharger le justificatif</span>
                          </button>
                          {waLink && (
                            <a
                              className="jc-row-link-btn"
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <MessageCircle size={14} aria-hidden="true" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          {!p.orderId && (
                            <button
                              type="button"
                              className="jc-v2-primary"
                              disabled={busy}
                              onClick={() => {
                                setSelected(selected === p.id ? '' : p.id);
                                setReference('');
                                setVerified(false);
                              }}
                            >
                              <ShieldCheck size={14} aria-hidden="true" />
                              <span>Vérifier le règlement</span>
                            </button>
                          )}
                        </div>

                        {selected === p.id && !p.orderId && (
                          <div className="manager-form jc-proof-verify-box">
                            <h4>Contrôle de la transaction réelle</h4>
                            <p className="manager-footnote">
                              Vérifiez le crédit effectif de{' '}
                              <strong>{formatFCFA(p.amount)}</strong> sur le compte{' '}
                              <strong>
                                {directLabels[p.method]} ({p.recipient})
                              </strong>{' '}
                              avant de recopier la référence constatée.
                            </p>
                            <label>
                              Référence constatée dans le compte
                              <input
                                value={reference}
                                disabled={busy}
                                placeholder={p.reference}
                                onChange={(e) => {
                                  setReference(e.target.value);
                                  setVerified(false);
                                }}
                              />
                            </label>
                            <label className="manager-checkbox">
                              <input
                                type="checkbox"
                                checked={verified}
                                disabled={busy}
                                onChange={(e) => setVerified(e.target.checked)}
                              />
                              J’ai constaté la réception réelle du montant exact sur le compte
                              indiqué et vérifié cette référence.
                            </label>
                            <div className="manager-line">
                              <button
                                type="button"
                                className="jc-v2-primary"
                                disabled={busy || !verified || reference.trim() !== p.reference}
                                onClick={() => accept(p)}
                              >
                                <CheckCircle2 size={14} aria-hidden="true" />
                                <span>Valider et créer la commande</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setSelected('');
                                  setReference('');
                                  setVerified(false);
                                }}
                              >
                                Annuler
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="manager-line jc-pagination-bar">
                <button
                  type="button"
                  disabled={busy || page === 0}
                  onClick={() => setPage((n) => n - 1)}
                >
                  Précédente
                </button>
                <span>Page {page + 1}</span>
                <button
                  type="button"
                  disabled={busy || (page + 1) * 30 >= count}
                  onClick={() => setPage((n) => n + 1)}
                >
                  Suivante
                </button>
              </div>
            </>
          )}
        </div>
      {/* Aperçu en mémoire, retiré à la fermeture */}
      {preview && (
        <ManagerDrawer
          ariaLabel="Aperçu sécurisé du justificatif"
          title="Aperçu sécurisé du justificatif"
          subtitle={`${preview.request.name} · ${formatFCFA(preview.request.amount)}`}
          closeLabel="Fermer l’aperçu"
          onClose={closePreview}
        >
          <div className="jc-drawer-stack">
            <div className="jc-proof-preview-frame">
              <img
                src={preview.dataUrl}
                alt={`Justificatif transmis par ${preview.request.name}`}
              />
            </div>

            <div className="jc-drawer-summary-card">
              <dl className="jc-kv-list">
                <div>
                  <dt>Client</dt>
                  <dd>
                    {preview.request.name} ({preview.request.phone})
                  </dd>
                </div>
                <div>
                  <dt>Demande</dt>
                  <dd>{preview.request.requestId}</dd>
                </div>
                <div>
                  <dt>Montant attendu</dt>
                  <dd>
                    <strong>{formatFCFA(preview.request.amount)}</strong>
                  </dd>
                </div>
                <div>
                  <dt>Moyen de paiement</dt>
                  <dd>
                    {directLabels[preview.request.method]} · {preview.request.recipient} (
                    {preview.request.holder})
                  </dd>
                </div>
                <div>
                  <dt>Référence déclarée</dt>
                  <dd className="jc-mono">{preview.request.reference}</dd>
                </div>
                <div>
                  <dt>Statut</dt>
                  <dd>
                    {preview.request.orderId
                      ? `Vérifié (commande ${preview.request.orderId})`
                      : 'Déclaré, à vérifier'}
                  </dd>
                </div>
              </dl>
              <div className="manager-line">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => download(preview.request)}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Télécharger le justificatif</span>
                </button>
                {!preview.request.orderId && (
                  <button
                    type="button"
                    className="jc-v2-primary"
                    onClick={() => {
                      const id = preview.request.id;
                      closePreview();
                      setSelected(id);
                      setReference('');
                      setVerified(false);
                    }}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>Passer à la vérification</span>
                  </button>
                )}
              </div>
            </div>
            <p className="manager-footnote">
              Cet aperçu est chargé en mémoire après contrôle des droits propriétaire et détruit dès
              la fermeture du panneau. Aucune copie publique n’est générée.
            </p>
          </div>
        </ManagerDrawer>
      )}

    </section>
  );
}
