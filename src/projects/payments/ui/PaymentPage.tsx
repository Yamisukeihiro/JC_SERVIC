import React, { useEffect, useState, useRef } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { createManagerClient } from '../../../manager/client';
import { whatsappUrl } from '../../../config/business';
import { PAYMENT_METHODS, formatFCFA } from '../../../data/services';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import {
  isPaymentToken,
  parsePaymentStatus,
  encodeProof,
  directLabels,
  directMessage,
  type PaymentLinkStatus,
} from '../domain/paymentLink';

const MAX_PROOF_BYTES = 512 * 1024;
const ALLOWED_MIME = ['image/png', 'image/jpeg'];

export default function PaymentPage({ token }: { token: string }) {
  const [client] = useState(() => createManagerClient());
  const [status, setStatus] = useState<PaymentLinkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileWarning, setFileWarning] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [copiedRecipient, setCopiedRecipient] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const lock = useRef(false);
  const alive = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Keep the preview in memory and respect img-src 'self' data: on Vercel.
  useEffect(() => {
    setPreviewUrl(null);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPreviewUrl(reader.result);
    };
    reader.onerror = () => {
      setFile(null);
      setFileWarning('Lecture impossible. Sélectionnez à nouveau la capture.');
    };
    reader.readAsDataURL(file);
    return () => {
      reader.onload = null;
      reader.onerror = null;
      reader.abort();
    };
  }, [file]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setStatus(null);
    setError('');
    void (async () => {
      try {
        if (!client || !isPaymentToken(token)) throw Error();
        const q = await client.rpc('jc_payment_link_status', { p_token: token });
        if (q.error) throw Error();
        const next = parsePaymentStatus(q.data);
        if (active) setStatus(next);
      } catch {
        if (active) setError('Demande indisponible. Contactez JC Services.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client, token, refresh]);

  const handleFileChange = (nextFile: File | null) => {
    setPreviewUrl(null);
    setFileWarning('');
    if (!nextFile) {
      setFile(null);
      return;
    }
    if (!ALLOWED_MIME.includes(nextFile.type)) {
      setFile(null);
      setFileWarning('Format non pris en charge. Utilisez une capture PNG ou JPEG.');
      return;
    }
    if (nextFile.size > MAX_PROOF_BYTES) {
      setFile(null);
      setFileWarning(
        `Fichier trop volumineux (${Math.ceil(nextFile.size / 1024)} Ko). Limite : 512 Ko.`
      );
      return;
    }
    setFile(nextFile);
  };

  const clearFile = () => {
    setFile(null);
    setFileWarning('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const copyTextSafe = async (value: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      // Fallback below for mobile WebViews / iframes without clipboard permission
    }
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  };

  const copyRecipient = async (value: string) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedRecipient(true);
      window.setTimeout(() => {
        if (alive.current) setCopiedRecipient(false);
      }, 2500);
    } else {
      setError('Copiez le numéro manuellement.');
    }
  };

  const copyReferenceId = async (value: string) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => {
        if (alive.current) setCopiedId(false);
      }, 2500);
    } else {
      setError('Copiez la référence manuellement.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      lock.current ||
      !client ||
      !status ||
      status.proofSubmitted ||
      !file ||
      !consent ||
      reference.trim().length < 3
    ) {
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const image = await encodeProof(file);
      const q = await client.rpc('jc_submit_payment_proof', {
        p_token: token,
        p_reference: reference.trim(),
        p_mime: image.mime,
        p_base64: image.base64,
      });
      if (q.error || typeof q.data !== 'string') throw Error();
      if (alive.current) {
        setStatus({ ...status, proofSubmitted: true, canPay: false, recipient: null, holder: null });
        clearFile();
        setReference('');
        setConsent(false);
      }
    } catch {
      if (alive.current) {
        setError(
          'Dépôt non confirmé. Vérifiez le format et la taille, puis réessayez ou actualisez.'
        );
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const currentOperator = status ? PAYMENT_METHODS.find((m) => m.id === status.method) : null;

  return (
    <main className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] px-4 py-6 sm:py-10">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)]"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Retour à la boutique</span>
          </a>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
            <Lock size={13} className="text-[var(--jc-amber-text)]" aria-hidden="true" />
            <span>Page privée · Ne partagez pas ce lien</span>
          </span>
        </div>

        <section className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-subtle)] shadow-sm overflow-hidden">
          <header className="bg-[var(--jc-forest-deep)] text-[#f4f2ec] p-5 sm:p-7 flex items-center gap-4 border-b border-white/10">
            <img
              src="/brands/jc-services.webp"
              alt="JC Services"
              width={48}
              height={48}
              className="rounded-xl shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#e3b15c]">
                JC Services · Règlement Mobile Money
              </p>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5">
                Règlement de votre commande
              </h1>
            </div>
          </header>

          <div className="p-5 sm:p-7 space-y-6">
            {loading ? (
              <div className="py-10 text-center space-y-3" role="status">
                <RefreshCw
                  size={24}
                  className="mx-auto animate-spin text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-[var(--text-muted)]">
                  Vérification du lien de règlement…
                </p>
              </div>
            ) : status ? (
              <>
                <div className="jc-payment-progress" aria-label="Suivi du règlement">
                  <span className="is-done">1. Demande créée</span>
                  <span className={status.proofSubmitted ? 'is-done' : ''}>
                    2. Justificatif transmis
                  </span>
                  <span className={status.verified ? 'is-done' : ''}>
                    3. Vérification JC Services
                  </span>
                </div>

                {/* Amount & reference summary */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-[var(--text-muted)] block">
                      Montant exact à régler
                    </span>
                    <strong className="font-mono text-3xl font-bold tabular-nums tracking-tight text-[var(--text-main)] block">
                      {formatFCFA(status.amount)}
                    </strong>
                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                      <span className="text-xs text-[var(--text-muted)] font-mono">
                        Réf. {status.id.slice(0, 8).toUpperCase()}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyReferenceId(status.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold underline underline-offset-4 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                      >
                        {copiedId ? (
                          <>
                            <Check size={12} className="text-[var(--jc-ok-fg)]" aria-hidden="true" />
                            <span>Référence copiée</span>
                          </>
                        ) : (
                          <>
                            <Copy size={12} aria-hidden="true" />
                            <span>Copier l’identifiant</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {currentOperator && (
                    <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3.5 py-2.5 self-start sm:self-center">
                      <BrandIconBadge iconKey={currentOperator.iconKey} size="md" />
                      <div>
                        <span className="block text-[11px] text-[var(--text-muted)]">
                          Opérateur sélectionné
                        </span>
                        <strong className="text-sm font-bold">{directLabels[status.method]}</strong>
                      </div>
                    </div>
                  )}
                </div>

                {/* Accepted operators visual strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] pb-4">
                  <span>Moyens acceptés par JC Services :</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {PAYMENT_METHODS.map((m) => (
                      <span
                        key={m.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 border text-[11px] font-semibold ${
                          m.id === status.method
                            ? 'border-[var(--jc-amber)] bg-[var(--jc-amber-soft)] text-[var(--jc-amber-text)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-muted)]'
                        }`}
                      >
                        <BrandIconBadge iconKey={m.iconKey} size="sm" />
                        <span>{m.name}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Status states */}
                {status.proofSubmitted ? (
                  <div
                    role="status"
                    className={`rounded-xl border p-4 sm:p-5 flex items-start gap-3.5 ${
                      status.verified
                        ? 'bg-[var(--jc-ok-bg)] border-[var(--jc-ok-border)] text-[var(--jc-ok-fg)]'
                        : 'bg-[var(--jc-warn-bg)] border-[var(--jc-warn-border)] text-[var(--jc-warn-fg)]'
                    }`}
                  >
                    {status.verified ? (
                      <CheckCircle2 size={22} className="shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <Clock size={22} className="shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="space-y-1 text-sm">
                      <strong className="block font-bold">
                        {status.verified
                          ? 'Règlement vérifié par JC Services.'
                          : 'Justificatif reçu. En attente de vérification'}
                      </strong>
                      <p className="text-xs leading-relaxed opacity-90">
                        {status.verified
                          ? 'Votre règlement a été contrôlé et validé par l’équipe JC Services.'
                          : 'Votre justificatif a bien été transmis. JC Services vérifie manuellement la réception réelle du montant avant validation. Aucun paiement n’est confirmé par ce simple dépôt.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Step 1: Payment instructions */}
                    {status.canPay && status.recipient && status.holder ? (
                      <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h2 className="font-bold text-base">
                            1. Payer par {directLabels[status.method]}
                          </h2>
                        </div>

                        <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <span className="text-xs text-[var(--text-muted)] block">
                              Numéro de réception
                            </span>
                            <strong className="block font-mono text-2xl font-bold tracking-tight tabular-nums break-all">
                              {status.recipient}
                            </strong>
                            <span className="text-xs text-[var(--text-muted)] block">
                              Titulaire :{' '}
                              <strong className="text-[var(--text-main)]">{status.holder}</strong>
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => void copyRecipient(status.recipient!)}
                            className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold cursor-pointer transition-colors shrink-0 ${
                              copiedRecipient
                                ? 'bg-[var(--jc-ok-bg)] text-[var(--jc-ok-fg)] border border-[var(--jc-ok-border)]'
                                : 'jc-primary'
                            }`}
                          >
                            {copiedRecipient ? (
                              <>
                                <Check size={15} aria-hidden="true" />
                                <span>Numéro copié</span>
                              </>
                            ) : (
                              <>
                                <Copy size={15} aria-hidden="true" />
                                <span>Copier le numéro</span>
                              </>
                            )}
                          </button>
                        </div>

                        <ol className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                          <li>
                            Ouvrez votre application ou menu officiel{' '}
                            <strong className="text-[var(--text-main)]">
                              {directLabels[status.method]}
                            </strong>
                            .
                          </li>
                          <li>
                            Choisissez le transfert d’argent et saisissez le numéro affiché
                            ci-dessus.
                          </li>
                          <li>
                            Vérifiez le nom du titulaire affiché ci-dessus, le montant exact (
                            <strong className="text-[var(--text-main)]">
                              {formatFCFA(status.amount)}
                            </strong>
                            ) et les éventuels frais avant de confirmer.
                          </li>
                          <li>
                            Conservez l’ID de transaction et la capture du reçu, puis déposez-les
                            ci-dessous.
                          </li>
                        </ol>

                        <p className="text-xs text-[var(--text-muted)] leading-relaxed border-t border-[var(--border-subtle)] pt-3">
                          Conservez cette page ouverte ou ce lien privé dans cet onglet : vous
                          pourrez actualiser le statut de vérification à tout moment après l’envoi
                          de votre justificatif.
                        </p>

                        <p className="flex items-start gap-2 text-xs text-[var(--jc-warn-fg)] bg-[var(--jc-warn-bg)] border border-[var(--jc-warn-border)] rounded-lg p-3">
                          <ShieldAlert size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            Ne payez pas si le bénéficiaire ne correspond pas. Ne partagez jamais
                            votre code PIN ou OTP.
                          </span>
                        </p>
                      </section>
                    ) : (
                      <div
                        role="alert"
                        className="rounded-xl border border-[var(--jc-danger-border)] bg-[var(--jc-danger-bg)] text-[var(--jc-danger-fg)] p-4 text-xs sm:text-sm"
                      >
                        Instructions de transfert indisponibles ou expirées. Ne payez pas. Si vous
                        avez déjà payé, transmettez votre justificatif ci-dessous ou contactez JC
                        Services.
                      </div>
                    )}

                    {/* Step 2: Proof upload with local preview */}
                    <form className="space-y-4 pt-1" onSubmit={submit}>
                      <h2 className="font-bold text-base">2. Déposer votre justificatif</h2>

                      <label className="block text-xs font-bold">
                        Référence de transaction (affichée sur votre reçu)
                        <input
                          className="jc-checkout-input"
                          required
                          minLength={3}
                          maxLength={120}
                          disabled={busy}
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          placeholder="Ex : OM-2026-84512 ou ID Wave"
                        />
                      </label>

                      <div className="space-y-2">
                        <span id="payment-proof-label" className="block text-xs font-bold">
                          Capture PNG ou JPEG (512 Ko maximum)
                        </span>

                        <label
                          htmlFor="payment-proof-file"
                          className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:border-[var(--jc-amber)] px-4 py-6 text-center cursor-pointer transition-colors"
                        >
                          <Upload
                            size={22}
                            className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                            aria-hidden="true"
                          />
                          <span className="text-xs sm:text-sm font-bold text-[var(--text-main)]">
                            {file ? 'Changer la capture sélectionnée' : 'Sélectionner une capture PNG ou JPEG'}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Prévisualisation locale sur votre appareil avant envoi · Max. 512 Ko
                          </span>
                          <input
                            ref={fileInputRef}
                            id="payment-proof-file"
                            aria-labelledby="payment-proof-label"
                            className="sr-only"
                            type="file"
                            accept="image/png,image/jpeg"
                            disabled={busy}
                            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                          />
                        </label>

                        {fileWarning && (
                          <p
                            role="alert"
                            className="text-xs font-semibold text-[var(--jc-danger-fg)]"
                          >
                            {fileWarning}
                          </p>
                        )}

                        {file && previewUrl && (
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 text-xs">
                                <ImageIcon
                                  size={16}
                                  className="shrink-0 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                                  aria-hidden="true"
                                />
                                <span className="font-semibold truncate">{file.name}</span>
                                <span className="text-[var(--text-muted)] shrink-0 tabular-nums">
                                  ({Math.max(1, Math.round(file.size / 1024))} Ko)
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={clearFile}
                                disabled={busy}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--jc-danger-fg)] hover:underline cursor-pointer shrink-0"
                              >
                                <X size={14} aria-hidden="true" />
                                <span>Retirer</span>
                              </button>
                            </div>
                            <div className="rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-subtle)] max-h-64 flex items-center justify-center">
                              <img
                                src={previewUrl}
                                alt="Aperçu local du justificatif sélectionné"
                                className="max-h-64 w-auto object-contain"
                              />
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Aperçu local uniquement : l’image n’est envoyée qu’au clic sur
                              « Transmettre le justificatif ».
                            </p>
                          </div>
                        )}
                      </div>

                      <label className="flex gap-2.5 items-start text-xs text-[var(--text-muted)] leading-relaxed cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                          className="mt-0.5 w-4 h-4 shrink-0 accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)]"
                        />
                        <span>
                          Je transmets uniquement le justificatif nécessaire à la vérification, sans
                          données de carte ni informations sensibles superflues.
                        </span>
                      </label>

                      <button
                        type="submit"
                        disabled={busy || !file || !consent || reference.trim().length < 3}
                        className="jc-primary w-full rounded-lg py-3.5 px-5 font-bold text-sm cursor-pointer disabled:opacity-50"
                      >
                        {busy ? 'Dépôt en cours…' : 'Transmettre le justificatif'}
                      </button>
                    </form>
                  </>
                )}

                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <a
                    href={whatsappUrl(directMessage(status))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${
                      status.proofSubmitted ? 'jc-primary' : 'jc-secondary'
                    } flex-1 rounded-lg py-3 px-4 text-center text-sm font-bold inline-flex items-center justify-center gap-2`}
                  >
                    <MessageCircle size={17} aria-hidden="true" />
                    <span>
                      {status.proofSubmitted
                        ? '3. Contacter JC Services sur WhatsApp'
                        : 'Besoin d’aide sur WhatsApp'}
                    </span>
                  </a>

                  <button
                    type="button"
                    disabled={loading || busy}
                    className="jc-secondary rounded-lg py-3 px-4 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    onClick={() => setRefresh((n) => n + 1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Actualiser le statut</span>
                  </button>
                </div>
              </>
            ) : null}

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-[var(--jc-danger-border)] bg-[var(--jc-danger-bg)] text-[var(--jc-danger-fg)] p-3.5 text-xs sm:text-sm font-medium"
              >
                {error}
              </p>
            )}

            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Le règlement est confirmé seulement après vérification par JC Services dans son
              espace d’administration. En cas de difficulté, revenez à votre échange WhatsApp.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
