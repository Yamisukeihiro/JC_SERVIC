import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { customerPhoneValue, customerSearchTerm } from '../../manager/domain/customerEdit';
import { CustomerPhoneInput } from '../../manager/ui/CustomerPhoneInput';
import {
  CalendarClock,
  Plus,
  Search,
  Archive,
  Download,
  MessageCircle,
  Pencil,
  X,
  ArrowUpDown,
} from 'lucide-react';
import {
  nextMonth,
  subscriptionCalendar,
  calendarFilename,
  LOCAL_KEY,
  parseLocal,
  localTransferCandidates,
} from '../domain/localManager';
import { subscriptionStatus } from '../../../manager/operationHelpers';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';
import { subscriptionWhatsAppLink } from '../../manager/domain/phase4Helpers';
import {
  buildRegisterSubscriptionsCsv,
  csvExportFilename,
  downloadCsvFile,
} from '../../manager/domain/managerCsvExport';
import {
  LEGACY_SUBSCRIPTION_SORT_OPTIONS,
  sortRegisterSubscriptions,
  type LegacySubscriptionSortKey,
} from '../../manager/domain/managerSorting';

type RecordRow = {
  id: string;
  last_name: string;
  first_name: string;
  phone: string;
  assigned_email: string;
  service: string;
  starts_on: string;
  months: number;
  expires_on: string;
  note: string;
  archived: boolean;
  updated_at: string;
};

type Result = {
  today: string;
  count: number;
  expired: number;
  due: number;
  rows: RecordRow[];
};

const empty = () => ({
  last_name: '',
  first_name: '',
  phone: '',
  assigned_email: '',
  service: '',
  starts_on: new Date().toISOString().slice(0, 10),
  months: 1,
  note: '',
});

export function ManagerSubscriptionRegister({
  client,
  initialFilter = 'all',
  initialQuery = '',
  onDueChange,
}: {
  client: SupabaseClient;
  initialFilter?: 'all' | 'expired' | 'due';
  initialQuery?: string;
  onDueChange?: (selected: boolean) => void;
}) {
  const [draft, setDraft] = useState(empty);
  const [editing, setEditing] = useState<RecordRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState(initialFilter as string);
  const [sortKey, setSortKey] = useState<LegacySubscriptionSortKey>('expiry_asc');
  useEffect(() => {
    onDueChange?.(filter === 'due');
  }, [filter, onDueChange]);
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const [candidates, setCandidates] = useState<ReturnType<typeof localTransferCandidates>>([]);
  const [candidateId, setCandidateId] = useState('');
  const [transferId, setTransferId] = useState('');
  const [originalExpiry, setOriginalExpiry] = useState('');
  const [transferConfirmed, setTransferConfirmed] = useState(false);
  const [transferStatus, setTransferStatus] = useState('');

  const request = useRef<{ id: string; signature: string } | null>(null);
  const lock = useRef(false);

  const authorize = async () => {
    const q = await client.rpc('jc_my_role');
    if (q.error || q.data !== 'owner') throw Error('Accès refusé');
  };

  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    const timer = window.setTimeout(
      () =>
        void (async () => {
          try {
            await authorize();
            const q = await client.rpc('jc_subscription_register', {
              p_query: customerSearchTerm(query),
              p_filter: filter,
              p_offset: page * 30,
            });
            if (
              q.error ||
              !q.data ||
              !Array.isArray(q.data.rows) ||
              !['count', 'due', 'expired'].every(
                (k) => Number.isSafeInteger(q.data[k]) && q.data[k] >= 0
              ) ||
              typeof q.data.today !== 'string'
            ) {
              throw Error();
            }
            await authorize();
            if (active) setResult(q.data);
          } catch {
            if (active) {
              setError(
                'Registre indisponible. Vérifiez la connexion, les droits propriétaire et l’installation du module.'
              );
            }
          }
        })(),
      200
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, query, filter, page, revision]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !lock.current) refresh((n) => n + 1);
    }, 60000);
    return () => clearInterval(t);
  }, []);

  const change = (k: keyof ReturnType<typeof empty>, v: string | number) =>
    setDraft((d) => ({ ...d, [k]: v }));

  let expiry = '';
  try {
    expiry = nextMonth(draft.starts_on, draft.months);
  } catch {}

  const reset = () => {
    setDraft(empty());
    setEditing(null);
    request.current = null;
    setTransferId('');
    setOriginalExpiry('');
    setTransferConfirmed(false);
  };

  const prepareTransfer = (raw: string) => {
    try {
      const rows = localTransferCandidates(parseLocal(JSON.parse(raw)));
      setCandidates(rows);
      setCandidateId('');
      setTransferStatus(rows.length + ' abonnement(s) à examiner. Aucune donnée envoyée.');
    } catch {
      setCandidates([]);
      setCandidateId('');
      setTransferStatus('Sauvegarde invalide ou indisponible. Aucune donnée modifiée.');
    }
  };

  const readLocal = () => {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (!raw) {
        setTransferStatus(
          'Aucune ancienne donnée sur cet appareil. Vous pouvez choisir une sauvegarde JSON.'
        );
        return;
      }
      prepareTransfer(raw);
    } catch {
      setTransferStatus('Stockage local indisponible.');
    }
  };

  const readBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw Error();
      prepareTransfer(await file.text());
    } catch {
      setTransferStatus('Sauvegarde illisible ou trop volumineuse.');
    }
  };

  const loadCandidate = () => {
    const row = candidates.find((r) => r.id === candidateId);
    if (!row || busy) return;
    reset();
    const { id, originalExpiry: orig, ...fields } = row;
    setDraft(fields);
    setTransferId(id);
    setOriginalExpiry(orig);
    setTransferConfirmed(false);
    setFormOpen(true);
    requestAnimationFrame(() =>
      document.getElementById('register-form')?.scrollIntoView({ block: 'start' })
    );
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = customerPhoneValue(draft.phone);
    if (
      lock.current ||
      phone === null ||
      (transferId && !transferConfirmed) ||
      !expiry ||
      !draft.last_name.trim() ||
      !draft.service.trim()
    ) {
      return;
    }
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await authorize();
      const signature = JSON.stringify({ ...draft, phone });
      if (request.current?.signature !== signature) {
        request.current = { id: editing?.id ?? (transferId || crypto.randomUUID()), signature };
      }
      const q = await client.rpc('jc_register_subscription', {
        p_id: request.current.id,
        p_last: draft.last_name,
        p_first: draft.first_name,
        p_phone: phone,
        p_email: draft.assigned_email,
        p_service: draft.service,
        p_start: draft.starts_on,
        p_months: draft.months,
        p_note: draft.note,
        p_expected: editing?.updated_at ?? null,
      });
      if (q.error || q.data !== request.current.id) throw Error();
      reset();
      setFormOpen(false);
      setMessage('Abonnement enregistré.');
      setFilter('all');
      setQuery('');
      setPage(0);
      refresh((n) => n + 1);
    } catch {
      setMessage('Enregistrement non confirmé. Actualisez et vérifiez la fiche avant de réessayer.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const edit = (r: RecordRow) => {
    reset();
    setEditing(r);
    setDraft({
      last_name: r.last_name,
      first_name: r.first_name,
      phone: r.phone,
      assigned_email: r.assigned_email,
      service: r.service,
      starts_on: r.starts_on,
      months: r.months,
      note: r.note,
    });
    request.current = null;
    setFormOpen(true);
    requestAnimationFrame(() =>
      document.getElementById('register-form')?.scrollIntoView({ block: 'start' })
    );
  };

  const requestArchive = (r: RecordRow) => {
    setConfirmRequest({
      title: 'Archiver cet abonnement',
      message: `Archiver l’abonnement « ${r.service} » de ${r.last_name} ${r.first_name} ? L’historique restera consultable dans les archives.`,
      confirmLabel: 'Archiver',
      tone: 'danger',
      onConfirm: async () => {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        try {
          await authorize();
          const q = await client.rpc('jc_archive_registered_subscription', {
            p_id: r.id,
            p_expected: r.updated_at,
          });
          if (q.error) throw Error();
          if (editing?.id === r.id) {
            reset();
            setFormOpen(false);
          }
          setMessage('Abonnement archivé.');
          setPage(0);
          refresh((n) => n + 1);
        } catch {
          setMessage('Archivage non confirmé. Actualisez.');
        } finally {
          lock.current = false;
          setBusy(false);
        }
      },
    });
  };

  const calendar = (r: RecordRow) => {
    try {
      const content = subscriptionCalendar({
        id: r.id,
        clientName: [r.first_name, r.last_name].filter(Boolean).join(' '),
        offer: r.service,
        due: r.expires_on,
      });
      const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = calendarFilename(r.expires_on);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Ouvrez le fichier daté. Si le rappel existe déjà, modifiez son titre pour éviter un doublon.');
    } catch {
      setMessage('Export impossible.');
    }
  };

  return (
    <section className="manager-panel jc-register">
      <header className="jc-register-header">
        <div>
          <h2>Registre des abonnements clients</h2>
          <p>
            Enregistrez les services déjà activés et leurs dates de validité.
          </p>
        </div>
        <div className="manager-line">
          <button
            type="button"
            disabled={busy || exportingCsv || !result || result.count === 0}
            onClick={() => {
              if (exportingCsv || !result) return;
              setExportingCsv(true);
              setMessage('');
              void (async () => {
                try {
                  await authorize();
                  const collected: RecordRow[] = [];
                  let offset = 0;
                  let todayStr = result.today;
                  while (collected.length < 3000) {
                    const q = await client.rpc('jc_subscription_register', {
                      p_query: customerSearchTerm(query),
                      p_filter: filter,
                      p_offset: offset,
                    });
                    if (q.error || !q.data || !Array.isArray(q.data.rows)) throw Error();
                    todayStr = q.data.today ?? todayStr;
                    const batch = q.data.rows as RecordRow[];
                    collected.push(...batch);
                    if (batch.length < 30 || collected.length >= q.data.count) break;
                    offset += 30;
                  }
                  const sortedForCsv = sortRegisterSubscriptions(collected, sortKey);
                  downloadCsvFile(
                    csvExportFilename('registre-abonnements', filter),
                    buildRegisterSubscriptionsCsv(
                      sortedForCsv.map((r) => ({
                        id: r.id,
                        last_name: r.last_name,
                        first_name: r.first_name,
                        phone: r.phone,
                        assigned_email: r.assigned_email,
                        service: r.service,
                        starts_on: r.starts_on,
                        months: r.months,
                        expires_on: r.expires_on,
                        note: r.note,
                        status: r.archived
                          ? 'Archivé'
                          : subscriptionStatus(r.starts_on, r.expires_on, todayStr),
                      }))
                    )
                  );
                  setMessage(
                    `Export CSV prêt (${collected.length} abonnement${collected.length > 1 ? 's' : ''}).`
                  );
                } catch {
                  setMessage('Export CSV indisponible. Vérifiez la connexion et réessayez.');
                } finally {
                  setExportingCsv(false);
                }
              })();
            }}
            title="Exporter la liste filtrée au format CSV (Excel)"
          >
            <Download size={15} aria-hidden="true" />
            <span>{exportingCsv ? 'Export…' : 'Exporter CSV'}</span>
          </button>
          <button
            type="button"
            className="jc-v2-primary"
            aria-expanded={formOpen}
            onClick={() => {
              if (formOpen && !editing && !transferId) {
                setFormOpen(false);
              } else {
                reset();
                setFormOpen(true);
              }
            }}
          >
            {formOpen && !editing && !transferId ? (
              <X size={16} aria-hidden="true" />
            ) : (
              <Plus size={16} aria-hidden="true" />
            )}
            <span>{formOpen && !editing && !transferId ? 'Fermer le formulaire' : 'Nouvel abonnement'}</span>
          </button>
        </div>
      </header>

      {result && (
        <div className="jc-register-alerts">
          <button
            type="button"
            onClick={() => {
              setFilter('expired');
              setPage(0);
            }}
          >
            <CalendarClock size={18} aria-hidden="true" />
            <span>Échéances atteintes</span>
            <strong>{result.expired}</strong>
          </button>
          <button
            type="button"
            onClick={() => {
              setFilter('due');
              setPage(0);
            }}
          >
            <CalendarClock size={18} aria-hidden="true" />
            <span>Sous 7 jours</span>
            <strong>{result.due}</strong>
          </button>
        </div>
      )}

      <details className="jc-transfer">
        <summary>Reprendre les abonnements de l’ancien Manager local</summary>
        <p>
          Choisissez une fiche à vérifier et transférer. Les ventes et sauvegardes restent sur
          l’appareil. Les dates manquantes doivent être renseignées, et l’adresse e-mail attribuée
          doit être vérifiée. Ne transférez pas deux fois une fiche déjà créée manuellement.
        </p>
        <div className="manager-line">
          <button type="button" disabled={busy} onClick={readLocal}>
            Lire les données de cet appareil
          </button>
          <label>
            Choisir une sauvegarde JSON
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                void readBackup(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {transferStatus && <FeedbackBanner tone="info" message={transferStatus} />}
        {candidates.length > 0 && (
          <div className="manager-form">
            <label>
              Abonnement à reprendre
              <select
                aria-label="Abonnement à reprendre"
                value={candidateId}
                onChange={(e) => setCandidateId(e.target.value)}
              >
                <option value="">Sélectionner</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.last_name} {c.first_name} · {c.service} · {c.originalExpiry}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={busy || !candidateId} onClick={loadCandidate}>
              Vérifier la fiche avant transfert
            </button>
          </div>
        )}
      </details>

      {formOpen && (
        <form id="register-form" className="manager-form jc-register-form jc-form-structured" onSubmit={save}>
          <div className="jc-form-header">
            <h3>
              {editing
                ? 'Modifier un abonnement'
                : transferId
                  ? 'Vérifier l’abonnement local'
                  : 'Enregistrer un abonnement'}
            </h3>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                reset();
                setFormOpen(false);
              }}
            >
              <X size={15} aria-hidden="true" />
              <span>Fermer</span>
            </button>
          </div>

          {transferId && (
            <FeedbackBanner
              tone="warning"
              message={`Expiration enregistrée auparavant : ${originalExpiry}. Vérifiez la période réelle et le calcul avant de confirmer. La fiche d’origine n’est pas supprimée.`}
            />
          )}

          <div className="jc-form-grid">
            <label>
              Nom
              <input
                required
                maxLength={100}
                value={draft.last_name}
                onChange={(e) => change('last_name', e.target.value)}
              />
            </label>
            <label>
              Prénom
              <input
                maxLength={100}
                value={draft.first_name}
                onChange={(e) => change('first_name', e.target.value)}
              />
            </label>
            <label>
              Téléphone (facultatif)
              <CustomerPhoneInput value={draft.phone} onChange={value => change('phone', value)} />
            </label>
            <label>
              Compte confié (facultatif)
              <input
                type="email"
                maxLength={254}
                value={draft.assigned_email}
                onChange={(e) => change('assigned_email', e.target.value)}
              />
            </label>
            <label>
              Abonnement concerné
              <input
                required
                maxLength={120}
                placeholder="Netflix, Spotify…"
                value={draft.service}
                onChange={(e) => change('service', e.target.value)}
              />
            </label>
            <label>
              Date d’abonnement
              <input
                required
                type="date"
                min="2000-01-01"
                max="2100-01-01"
                value={draft.starts_on}
                onChange={(e) => change('starts_on', e.target.value)}
              />
            </label>
            <label>
              Durée en mois
              <input
                required
                type="number"
                min={1}
                max={24}
                step={1}
                value={draft.months}
                onChange={(e) => change('months', Number(e.target.value))}
              />
            </label>
            <label>
              Note (facultative)
              <input
                maxLength={500}
                value={draft.note}
                onChange={(e) => change('note', e.target.value)}
              />
            </label>
          </div>

          <SummaryBox
            title="Récapitulatif avant validation"
            items={[
              {
                label: 'Client',
                value: [draft.last_name, draft.first_name].filter(Boolean).join(' ') || '—',
              },
              { label: 'Service', value: draft.service || '—' },
              { label: 'Date de début', value: draft.starts_on || '—' },
              { label: 'Durée', value: `${draft.months} mois` },
              { label: 'Fin de validité (premier jour non couvert)', value: expiry || '—', strong: true },
            ]}
            note="Ne saisissez aucun mot de passe, code OTP ou clé d’accès."
          />

          {transferId && (
            <label className="manager-checkbox">
              <input
                type="checkbox"
                checked={transferConfirmed}
                onChange={(e) => setTransferConfirmed(e.target.checked)}
              />
              J’ai vérifié les dates et je confirme le transfert de cette fiche.
            </label>
          )}

          <div className="manager-line">
            <button
              type="submit"
              className="jc-v2-primary"
              disabled={busy || !result || !expiry || !!(transferId && !transferConfirmed)}
            >
              Enregistrer l’abonnement
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                reset();
                setFormOpen(false);
              }}
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {message && (
        <FeedbackBanner
          tone={message.includes('non confirmé') || message.includes('impossible') ? 'warning' : 'success'}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}
      {error && <FeedbackBanner tone="error" message={error} />}

      <div className="jc-office-toolbar">
        <label>
          <span className="jc-inline-label">
            <Search size={14} aria-hidden="true" />
            Rechercher dans le registre
          </span>
          <input
            value={query}
            maxLength={120}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Client, service, téléphone, e-mail"
          />
        </label>
        <label>
          Statut du registre
          <select
            aria-label="Statut du registre"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Tous</option>
            <option value="expired">Échéance atteinte</option>
            <option value="due">Sous 7 jours</option>
            <option value="active">Actifs</option>
            <option value="planned">Planifiés</option>
            <option value="archived">Archivés</option>
          </select>
        </label>
        <label>
          <span className="jc-inline-label">
            <ArrowUpDown size={14} aria-hidden="true" />
            Trier par
          </span>
          <select
            aria-label="Trier les abonnements du registre"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as LegacySubscriptionSortKey)}
          >
            {LEGACY_SUBSCRIPTION_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!result && !error && <LoadingState label="Chargement du registre…" rows={3} />}

      {result && (
        <>
          <p className="jc-results-meta">
            <strong>{result.count}</strong> abonnement(s)
          </p>
          {result.rows.length > 0 ? (
            <div className="jc-data-table">
              <div className="jc-table-head jc-subs-cols" aria-hidden="true">
                <span>Client &amp; service</span>
                <span>Statut</span>
                <span>Validité</span>
                <span>Coordonnées</span>
                <span>Actions</span>
              </div>
              <div className="manager-list jc-table-body">
                {sortRegisterSubscriptions(result.rows, sortKey).map((r) => {
                  const st = r.archived
                    ? 'Archivé'
                    : subscriptionStatus(r.starts_on, r.expires_on, result.today);
                  const tone =
                    r.archived
                      ? 'neutral'
                      : st === 'Actif'
                        ? 'ok'
                        : st === 'À renouveler'
                          ? 'warn'
                          : st === 'Expiré'
                            ? 'danger'
                            : 'info';
                  const waLink = subscriptionWhatsAppLink(
                    r.phone,
                    `${r.first_name} ${r.last_name}`.trim(),
                    r.service,
                    r.expires_on
                  );

                  return (
                    <article className="jc-subscription-card jc-table-row jc-subs-cols" key={r.id}>
                      <div className="jc-cell-main">
                        <strong>
                          {r.last_name} {r.first_name} · {r.service}
                        </strong>
                        <span className="jc-cell-sub">{r.months} mois</span>
                      </div>
                      <div className="jc-cell-status">
                        <StatusBadge tone={tone} className="jc-status">
                          {st}
                        </StatusBadge>
                      </div>
                      <div className="jc-cell-dates">
                        <dl className="jc-subscription-dates">
                          <div>
                            <dt>Début</dt>
                            <dd>{r.starts_on}</dd>
                          </div>
                          <div>
                            <dt>Fin de validité (non incluse)</dt>
                            <dd>{r.expires_on}</dd>
                          </div>
                        </dl>
                      </div>
                      <div className="jc-cell-meta">
                        <span>{r.phone || 'Téléphone non renseigné'}</span>
                        {r.assigned_email && <span>Adresse confiée : {r.assigned_email}</span>}
                        {r.note && <span className="jc-cell-muted">{r.note}</span>}
                      </div>
                      <div className="manager-line jc-cell-actions">
                        {!r.archived && (
                          <>
                            <button type="button" disabled={busy} onClick={() => edit(r)}>
                              <Pencil size={14} aria-hidden="true" />
                              <span>Modifier</span>
                            </button>
                            <button type="button" onClick={() => calendar(r)}>
                              <Download size={14} aria-hidden="true" />
                              <span>Rappel calendrier</span>
                            </button>
                            {waLink && (
                              <a
                                className="jc-row-link-btn"
                                target="_blank"
                                rel="noopener noreferrer"
                                href={waLink}
                              >
                                <MessageCircle size={14} aria-hidden="true" />
                                <span>Rappel WhatsApp</span>
                              </a>
                            )}
                            <button
                              type="button"
                              className="jc-v2-danger"
                              disabled={busy}
                              onClick={() => requestArchive(r)}
                            >
                              <Archive size={14} aria-hidden="true" />
                              <span>Archiver</span>
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyState
              title="Aucun abonnement dans cette sélection."
              description="Vérifiez les filtres ou reprenez une fiche de l’ancien Manager local."
            />
          )}

          <div className="manager-line jc-pagination-bar">
            <button disabled={page === 0} onClick={() => setPage((n) => n - 1)}>
              Précédente
            </button>
            <span>Page {page + 1}</span>
            <button
              disabled={(page + 1) * 30 >= result.count}
              onClick={() => setPage((n) => n + 1)}
            >
              Suivante
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
