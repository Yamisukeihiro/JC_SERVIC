import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Eye,
  Download,
  CheckCircle2,
  RefreshCw,
  Settings,
  ShieldCheck,
  MessageCircle,
  FileCheck2,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';
import {
  DIRECT_METHODS,
  directLabels,
  isDirectMethod,
  isPhone,
  uuid,
  type DirectMethod,
} from '../../../domain/paymentLink';
import { formatFCFA } from '../../../data/services';
import {
  ConfirmDialog,
  DangerZone,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  ManagerDrawer,
  StatusBadge,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';
import { clientWhatsAppLink } from '../../manager/domain/phase4Helpers';

type Account = { method: DirectMethod; recipient: string; holder: string; enabled: boolean };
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
  objectUrl: string;
  mime: 'image/png' | 'image/jpeg';
};

export function ManagerPaymentLinks({
  client,
  onChanged,
}: {
  client: SupabaseClient;
  onChanged: () => void;
}) {
  const [section, setSection] = useState<'proofs' | 'config'>('proofs');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'verified'>('all');

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [method, setMethod] = useState<DirectMethod>('orange');
  const [recipient, setRecipient] = useState('');
  const [holder, setHolder] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [checked, setChecked] = useState(false);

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
  const [confirmResume, setConfirmResume] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [preview, setPreview] = useState<ProofPreview | null>(null);

  const lock = useRef(false);
  const alive = useRef(true);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const closePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
  };

  const authorize = async () => {
    const q = await client.rpc('jc_my_role');
    if (q.error || q.data !== 'owner') throw Error();
  };

  useEffect(() => {
    let active = true;
    setReady(false);
    setPublicEnabled(null);
    setConfirmResume(false);
    setRows([]);
    void (async () => {
      try {
        await authorize();
        const [a, q, s] = await Promise.all([
          client.rpc('jc_direct_accounts'),
          client.rpc('jc_list_direct_requests', { p_offset: page * 30 }),
          client.rpc('jc_direct_safety_status'),
        ]);
        if (
          a.error ||
          q.error ||
          !Array.isArray(a.data) ||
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
          setAccounts(a.data);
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

  useEffect(() => {
    const a = accounts.find((x) => x.method === method);
    setRecipient(a?.recipient ?? '');
    setHolder(a?.holder ?? '');
    setEnabled(a?.enabled ?? false);
    setChecked(false);
  }, [accounts, method]);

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

  const fetchProofBlob = async (p: Request) => {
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
      blob: new Blob([bytes], { type: q.data.mime }),
    };
  };

  const openSecurePreview = (p: Request) =>
    void run(async () => {
      const { mime, blob } = await fetchProofBlob(p);
      if (!alive.current) return;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreview({ request: p, objectUrl: url, mime });
    });

  const download = (p: Request) =>
    void run(async () => {
      const { mime, blob } = await fetchProofBlob(p);
      if (!alive.current) return;
      const object = URL.createObjectURL(blob);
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

  const requestTogglePublic = () => {
    if (publicEnabled === null || (!publicEnabled && !confirmResume) || !ready) return;
    const isSuspending = publicEnabled;
    setConfirmRequest({
      title: isSuspending ? 'Suspendre le paiement public' : 'Réactiver le paiement public',
      message: isSuspending
        ? 'Suspendre les nouveaux paiements publics ? Les justificatifs déjà reçus restent consultables.'
        : 'Réactiver les instructions de transfert public ? Les règlements restent soumis à vérification manuelle.',
      confirmLabel: isSuspending ? 'Suspendre le paiement public' : 'Réactiver le paiement public',
      tone: isSuspending ? 'danger' : 'primary',
      onConfirm: () =>
        void run(async () => {
          const r = isSuspending
            ? await client.rpc('jc_pause_direct_checkout')
            : await client.rpc('jc_resume_direct_checkout', { p_confirmed: true });
          if (r.error) throw Error();
          if (alive.current) {
            setRevision((n) => n + 1);
            setMessage(isSuspending ? 'Paiement public suspendu.' : 'Paiement public réactivé.');
          }
        }),
    });
  };

  const saveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !checked || !isPhone(recipient) || holder.trim().length < 2) return;
    void run(async () => {
      const q = await client.rpc('jc_set_direct_account', {
        p_method: method,
        p_recipient: recipient,
        p_holder: holder.trim(),
        p_enabled: enabled,
      });
      if (q.error) throw Error();
      if (alive.current) {
        setRevision((n) => n + 1);
        setMessage('Coordonnées enregistrées.');
      }
    });
  };

  const pendingCount = rows.filter((r) => !r.orderId).length;
  const visibleRows = rows.filter((r) =>
    statusFilter === 'all' ? true : statusFilter === 'pending' ? !r.orderId : Boolean(r.orderId)
  );
  const activeAccountsCount = accounts.filter((a) => a.enabled).length;

  return (
    <section className="manager-panel jc-payments-workspace">
      <header className="jc-v2-register-head">
        <div>
          <h2>Règlements directs et justificatifs</h2>
          <p>
            Contrôlez les preuves de transfert en priorité dans un panneau sécurisé, avant de
            valider et créer la commande.
          </p>
        </div>
        <div className="manager-line">
          <StatusBadge tone={publicEnabled ? 'ok' : publicEnabled === false ? 'warn' : 'neutral'}>
            {publicEnabled === null
              ? 'Paiement public : état indisponible'
              : publicEnabled
                ? `Paiement public actif · ${activeAccountsCount} compte(s)`
                : 'Paiement public suspendu'}
          </StatusBadge>
          <button type="button" disabled={busy} onClick={() => setRevision((n) => n + 1)}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser les justificatifs</span>
          </button>
        </div>
      </header>

      {/* Priority sub-navigation: Proofs FIRST, Configuration SECOND */}
      <nav className="manager-tabs" aria-label="Sections des paiements directs">
        <button
          type="button"
          aria-pressed={section === 'proofs'}
          onClick={() => setSection('proofs')}
        >
          <FileCheck2 size={15} aria-hidden="true" />
          <span>Justificatifs reçus</span>
          {pendingCount > 0 && (
            <span className="jc-tab-count" aria-hidden="true">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          type="button"
          aria-pressed={section === 'config'}
          onClick={() => setSection('config')}
        >
          <Settings size={15} aria-hidden="true" />
          <span>Configuration des paiements</span>
        </button>
      </nav>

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

      {/* ===================== TAB 1: PRIORITY PROOFS ===================== */}
      {section === 'proofs' && (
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
      )}

      {/* ===================== TAB 2: DEDICATED PAYMENT CONFIGURATION ===================== */}
      {section === 'config' && (
        <div className="jc-payment-config-grid">
          <div className="manager-form jc-form-structured">
            <h3>Comptes de réception</h3>
            <p className="manager-footnote">
              Aucune coordonnée par défaut. Activez uniquement un compte de réception contrôlé par
              JC Services et après validation commerciale des offres. Les offres doivent également
              être disponibles en base.
            </p>

            <div className="jc-account-overview-grid">
              {DIRECT_METHODS.map((m) => {
                const acc = accounts.find((x) => x.method === m);
                return (
                  <button
                    key={m}
                    type="button"
                    className={`jc-account-tile${method === m ? ' is-selected' : ''}`}
                    onClick={() => setMethod(m)}
                  >
                    <strong>{directLabels[m]}</strong>
                    <span>{acc?.recipient || 'Non configuré'}</span>
                    <StatusBadge tone={acc?.enabled ? 'ok' : 'neutral'}>
                      {acc?.enabled ? 'Actif' : 'Inactif'}
                    </StatusBadge>
                  </button>
                );
              })}
            </div>

            <form className="jc-form-grid" onSubmit={saveAccount}>
              <label>
                Moyen de règlement
                <select
                  disabled={busy || !ready}
                  value={method}
                  onChange={(e) => {
                    if (isDirectMethod(e.target.value)) setMethod(e.target.value);
                  }}
                >
                  {DIRECT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {directLabels[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Numéro international
                <input
                  disabled={busy || !ready}
                  value={recipient}
                  onChange={(e) => {
                    setRecipient(e.target.value);
                    setChecked(false);
                  }}
                  placeholder="+226…"
                  maxLength={16}
                />
              </label>
              <label className="jc-form-span-full">
                Titulaire du compte
                <input
                  disabled={busy || !ready}
                  value={holder}
                  onChange={(e) => {
                    setHolder(e.target.value);
                    setChecked(false);
                  }}
                  maxLength={100}
                />
              </label>
              <label className="manager-checkbox jc-form-span-full">
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={busy || !ready}
                  onChange={(e) => {
                    setEnabled(e.target.checked);
                    setChecked(false);
                  }}
                />
                Activer les instructions pour ce moyen
              </label>
              <label className="manager-checkbox jc-form-span-full">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy || !ready}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                J’ai vérifié le numéro, le titulaire et l’autorisation de réception.
              </label>
              <div className="jc-form-span-full">
                <button
                  type="submit"
                  className="jc-v2-primary"
                  disabled={busy || !ready || !checked || !isPhone(recipient) || holder.trim().length < 2}
                >
                  Enregistrer le compte
                </button>
              </div>
            </form>
          </div>

          <DangerZone
            title="Contrôle du paiement public"
            description="Surveillez les demandes abusives et la capacité de stockage. La suspension empêche de nouvelles demandes, sans effacer les justificatifs existants."
          >
            <section className="jc-public-control-box" aria-label="Contrôle du paiement public">
              <p role="status">
                État actuel :{' '}
                <strong>
                  {publicEnabled === null
                    ? 'État indisponible'
                    : publicEnabled
                      ? 'Actif'
                      : 'Suspendu'}
                </strong>
              </p>
              {publicEnabled === false && (
                <label className="manager-checkbox">
                  <input
                    type="checkbox"
                    checked={confirmResume}
                    disabled={busy || !ready}
                    onChange={(e) => setConfirmResume(e.target.checked)}
                  />
                  J’ai vérifié les comptes, la disponibilité des offres et les capacités de
                  réception. Les justificatifs ne prouvent pas à eux seuls un règlement.
                </label>
              )}
              <button
                type="button"
                className={publicEnabled ? 'jc-v2-danger' : 'jc-v2-primary'}
                disabled={
                  busy || !ready || publicEnabled === null || (!publicEnabled && !confirmResume)
                }
                onClick={requestTogglePublic}
              >
                {publicEnabled ? (
                  <PauseCircle size={15} aria-hidden="true" />
                ) : (
                  <PlayCircle size={15} aria-hidden="true" />
                )}
                <span>
                  {publicEnabled ? 'Suspendre le paiement public' : 'Réactiver le paiement public'}
                </span>
              </button>
            </section>
          </DangerZone>
        </div>
      )}

      {/* Secure in-panel Proof Preview Drawer (ephemeral in-memory Blob URL, revoked on close) */}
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
                src={preview.objectUrl}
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

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
