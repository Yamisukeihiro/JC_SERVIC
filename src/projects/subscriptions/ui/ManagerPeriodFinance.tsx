import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw } from 'lucide-react';
import {
  FeedbackBanner,
  LoadingState,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';

type Receipt = {
  id: string;
  reference: string;
  method: string;
  amount_xof: number;
  store: boolean;
  correction: string | null;
  allocation_id: string;
  reversal: string | null;
  refunded: number;
};

type Existing = {
  id: string;
  reference: string;
  amount: number;
  method?: string;
  remaining?: number;
};

type Coverage = {
  ids: string[] | null;
  amount: number;
  paid: boolean;
  price: number | null;
  conflict: boolean;
};

type Snapshot = {
  coverage?: Coverage;
  period: string;
  store: boolean;
  allocated: number;
  receipts: Receipt[];
  store_receipts: Existing[];
  manual_receipts: Existing[];
};

const money = (v: number) => v.toLocaleString('fr-FR') + ' FCFA';
const methods: Record<string, string> = {
  wave: 'Wave',
  orange: 'Orange Money',
  moov: 'Moov Money',
  mtn: 'MTN MoMo',
  cash: 'Espèces',
  card: 'Carte',
  other: 'Autre',
};
const validAmount = (s: string) => /^\d{1,9}$/.test(s) && Number(s) > 0 && Number(s) <= 100000000;

export function ManagerPeriodFinance({
  client,
  period,
}: {
  client: SupabaseClient;
  period: string;
}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [rev, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [existing, setExisting] = useState('');
  const [amount, setAmount] = useState('');
  const [allocated, setAllocated] = useState('');
  const [method, setMethod] = useState('wave');
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const [correction, setCorrection] = useState('');
  const [reason, setReason] = useState('');
  const [reversal, setReversal] = useState('');
  const [refund, setRefund] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundRef, setRefundRef] = useState('');
  const [refundConfirmed, setRefundConfirmed] = useState(false);

  const refundRequest = useRef<{ id: string; signature: string } | null>(null);
  const lock = useRef(false);
  const request = useRef<{ id: string; signature: string } | null>(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(false);
    void (async () => {
      try {
        const r = await client.rpc('jc_period_finance_v2', { p_period: period });
        if (
          r.error ||
          r.data?.period !== period ||
          !Array.isArray(r.data.receipts) ||
          !Array.isArray(r.data.store_receipts) ||
          !Array.isArray(r.data.manual_receipts) ||
          !Number.isSafeInteger(r.data.allocated)
        ) {
          throw Error();
        }
        if (!r.data.store) {
          const check = await client.rpc('jc_manual_settlement', {
            p_period: period, p_expected: null, p_ids: null, p_confirm: null,
          });
          if (!check.error && check.data?.amount === r.data.allocated &&
              typeof check.data.paid === 'boolean') r.data.coverage = check.data;
        }
        if (live) setData(r.data);
      } catch {
        if (live) setError(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, period, rev]);

  const selected = (data?.store ? data.store_receipts : data?.manual_receipts)?.find(
    (r) => r.id === existing
  );
  const canSave =
    !!data &&
    confirmed &&
    validAmount(allocated) &&
    (selected
      ? Number(allocated) <= (selected.remaining ?? selected.amount)
      : !data.store &&
        validAmount(amount) &&
        Number(allocated) <= Number(amount) &&
        reference.trim().length >= 3);

  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
      refresh((v) => v + 1);
    } catch {
      setMessage('Écriture non confirmée. Vérifiez la référence et les montants avant de réessayer.');
      refresh((v) => v + 1);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const confirmSettlement = (coverage: Coverage) => {
    void run(async () => {
      const result = await client.rpc('jc_manual_settlement', {
        p_period: period, p_expected: coverage.amount,
        p_ids: coverage.ids, p_confirm: !coverage.paid,
      });
      if (result.error || result.data?.paid !== !coverage.paid) throw Error();
      setMessage(coverage.paid ? 'Confirmation retirée. Les versements sont conservés.'
        : 'Règlement complet confirmé. L’activation reste indépendante.');
    });
  };

  const save = () => {
    if (!canSave || !data) return;
    const payload = {
      p_period: period,
      p_amount: data.store ? null : (selected?.amount ?? Number(amount)),
      p_method: data.store ? null : (selected?.method ?? method),
      p_reference: data.store ? null : (selected?.reference ?? reference.trim()),
      p_allocate: Number(allocated),
      p_store: data.store ? (selected?.id ?? null) : null,
    };
    void run(async () => {
      const signature = JSON.stringify(payload);
      if (request.current?.signature !== signature) {
        request.current = { signature, id: crypto.randomUUID() };
      }
      const r = await client.rpc('jc_record_receipt_v2', {
        p_id: !data.store && selected ? selected.id : request.current.id,
        ...payload,
      });
      if (r.error || typeof r.data !== 'string') throw Error();
      request.current = null;
      setExisting('');
      setAmount('');
      setAllocated('');
      setReference('');
      setConfirmed(false);
      setMessage('Règlement affecté. Aucun transfert déclenché.');
    });
  };

  const reverse = () => {
    if (!reversal || reason.trim().length < 3) return;
    void run(async () => {
      const r = await client.rpc('jc_reverse_allocation_v2', {
        p_allocation: reversal,
        p_reason: reason.trim(),
      });
      if (r.error || r.data !== reversal) throw Error();
      setReversal('');
      setReason('');
      setMessage('Affectation neutralisée. Le règlement d’origine est conservé.');
    });
  };

  const recordRefund = () => {
    if (
      !refund ||
      !refundConfirmed ||
      !validAmount(refundAmount) ||
      refundRef.trim().length < 3 ||
      reason.trim().length < 3
    ) {
      return;
    }
    void run(async () => {
      const payload = {
        p_event: refund,
        p_amount: Number(refundAmount),
        p_reference: refundRef.trim(),
        p_reason: reason.trim(),
      };
      const signature = JSON.stringify(payload);
      if (refundRequest.current?.signature !== signature) {
        refundRequest.current = { signature, id: crypto.randomUUID() };
      }
      const r = await client.rpc('jc_record_refund_v2', {
        p_id: refundRequest.current.id,
        ...payload,
      });
      if (r.error || r.data !== refundRequest.current.id) throw Error();
      refundRequest.current = null;
      setRefund('');
      setRefundAmount('');
      setRefundRef('');
      setReason('');
      setRefundConfirmed(false);
      setMessage('Remboursement constaté dans V2. Aucun transfert déclenché.');
    });
  };

  const clearActions = () => {
    setCorrection('');
    setReversal('');
    setRefund('');
    setReason('');
    setRefundConfirmed(false);
  };

  const correct = () => {
    if (!correction || reason.trim().length < 3) return;
    void run(async () => {
      const r = await client.rpc('jc_correct_receipt_v2', {
        p_event: correction,
        p_reason: reason.trim(),
      });
      if (r.error || r.data !== correction) throw Error();
      setCorrection('');
      setReason('');
      setMessage('Écriture neutralisée, historique conservé. Aucun remboursement déclenché.');
    });
  };

  return (
    <section
      className="manager-panel jc-v2-panel jc-v2-period-finance"
      aria-label="Règlements de la période"
    >
      <div className="jc-form-header">
        <h3>Règlements de la période</h3>
        <button type="button" disabled={busy} onClick={() => refresh((v) => v + 1)}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>Actualiser les règlements</span>
        </button>
      </div>

      {message && (
        <FeedbackBanner
          tone={message.includes('non confirmée') ? 'warning' : 'success'}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}
      {error && <FeedbackBanner tone="error" message="Règlements indisponibles." />}
      {!data && !error && <LoadingState label="Chargement des règlements…" rows={2} />}

      {data && (
        <>
          <div className="jc-period-allocated-strip">
            <p>
              Montant vérifié affecté : <strong>{money(data.allocated)}</strong>
            </p>
            {data.store ? <small>Le paiement de la commande est contrôlé séparément.</small>
              : !data.coverage ? <small>Vérification indisponible. Actualisez les règlements.</small>
              : data.coverage.conflict ? <small>Référence déjà utilisée sur une commande. Vérifiez les reçus.</small>
              : <>
                <small>{data.coverage.paid ? 'Règlement complet confirmé.' : 'Règlement complet à confirmer.'}</small>
                {data.coverage.price === null && data.allocated > 0 && (
                  <button type="button" disabled={busy} onClick={() => confirmSettlement(data.coverage!)}>
                    {data.coverage.paid ? 'Retirer la confirmation' :
                      'Je confirme que ' + money(data.allocated) + ' couvre toute la période'}
                  </button>
                )}
              </>}
          </div>

          <div className="manager-list">
            {data.receipts.map((r) => (
              <article key={r.allocation_id}>
                <div className="jc-period-head">
                  <strong>
                    {money(r.amount_xof)} · {methods[r.method] ?? r.method}
                  </strong>
                  <StatusBadge
                    tone={r.correction || r.reversal ? 'neutral' : r.refunded > 0 ? 'warn' : 'ok'}
                  >
                    {r.store ? 'Boutique' : 'Manuel V2'}
                  </StatusBadge>
                </div>
                <span>Référence : {r.reference}</span>
                {r.refunded > 0 && <span>Remboursé sur le reçu : {money(r.refunded)}</span>}
                {r.correction ? (
                  <span>Neutralisée : {r.correction}</span>
                ) : (
                  <div className="manager-line">
                    {r.reversal ? (
                      <span>Affectation annulée : {r.reversal}</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          clearActions();
                          setReversal(r.allocation_id);
                        }}
                      >
                        Annuler cette affectation
                      </button>
                    )}
                    {!r.store && r.refunded === 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          clearActions();
                          setCorrection(r.id);
                        }}
                      >
                        Corriger ce règlement
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        clearActions();
                        setRefund(r.id);
                        setRefundAmount('');
                        setRefundRef('');
                      }}
                    >
                      Constater un remboursement
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>

          {correction &&
            data.receipts.some((r) => r.id === correction && !r.correction && !r.store) && (
              <div className="manager-form">
                <h4>Neutraliser une erreur de saisie</h4>
                <p>
                  Toutes les affectations de ce règlement manuel seront neutralisées. Ne pas
                  utiliser pour un remboursement réel.
                </p>
                <label>
                  Motif de correction V2
                  <input
                    maxLength={200}
                    value={reason}
                    disabled={busy}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <div className="manager-line">
                  <button
                    type="button"
                    className="jc-v2-danger"
                    disabled={busy || reason.trim().length < 3}
                    onClick={correct}
                  >
                    Confirmer la correction V2
                  </button>
                  <button type="button" onClick={() => setCorrection('')} disabled={busy}>
                    Annuler la correction
                  </button>
                </div>
              </div>
            )}

          {reversal && (
            <div className="manager-form">
              <h4>Annuler une affectation erronée</h4>
              <p>
                Le montant redevient disponible sur le reçu, sans modifier l’encaissement
                historique. Une réaffectation à la même période nécessite un rapprochement manuel.
              </p>
              <label>
                Motif d’annulation de l’affectation
                <input
                  value={reason}
                  maxLength={200}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <div className="manager-line">
                <button
                  type="button"
                  className="jc-v2-danger"
                  disabled={busy || reason.trim().length < 3}
                  onClick={reverse}
                >
                  Confirmer l’annulation
                </button>
                <button type="button" disabled={busy} onClick={clearActions}>
                  Annuler
                </button>
              </div>
            </div>
          )}

          {refund && (
            <div className="manager-form">
              <h4>Constater un remboursement déjà effectué</h4>
              <p>
                Seul le solde non affecté peut être remboursé. Annulez d’abord les affectations
                concernées si nécessaire. Cette saisie n’envoie aucun argent.
              </p>
              <label>
                Montant remboursé (FCFA)
                <input
                  inputMode="numeric"
                  value={refundAmount}
                  maxLength={9}
                  disabled={busy}
                  onChange={(e) => {
                    setRefundAmount(e.target.value);
                    setRefundConfirmed(false);
                  }}
                />
              </label>
              <label>
                Référence du remboursement
                <input
                  value={refundRef}
                  maxLength={120}
                  disabled={busy}
                  onChange={(e) => {
                    setRefundRef(e.target.value);
                    setRefundConfirmed(false);
                  }}
                />
              </label>
              <label>
                Motif du remboursement
                <input
                  value={reason}
                  maxLength={200}
                  disabled={busy}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setRefundConfirmed(false);
                  }}
                />
              </label>
              <label className="manager-checkbox">
                <input
                  type="checkbox"
                  checked={refundConfirmed}
                  disabled={busy}
                  onChange={(e) => setRefundConfirmed(e.target.checked)}
                />
                Je confirme que le remboursement a déjà été effectué.
              </label>
              <div className="manager-line">
                <button
                  type="button"
                  className="jc-v2-primary"
                  disabled={
                    busy ||
                    !refundConfirmed ||
                    !validAmount(refundAmount) ||
                    refundRef.trim().length < 3 ||
                    reason.trim().length < 3
                  }
                  onClick={recordRefund}
                >
                  Enregistrer le remboursement
                </button>
                <button type="button" disabled={busy} onClick={clearActions}>
                  Annuler
                </button>
              </div>
            </div>
          )}

          <div className="manager-form">
            <h4>
              {data.store
                ? 'Affecter un reçu Store vérifié'
                : 'Saisir ou affecter un règlement manuel'}
            </h4>
            <label>
              Règlement existant
              <select
                aria-label="Règlement existant"
                value={existing}
                disabled={busy}
                onChange={(e) => {
                  setExisting(e.target.value);
                  setConfirmed(false);
                  setAllocated('');
                }}
              >
                <option value="">
                  {data.store ? 'Choisir un reçu Store' : 'Nouveau règlement'}
                </option>
                {(data.store ? data.store_receipts : data.manual_receipts).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reference} — {money(r.remaining ?? r.amount)}
                  </option>
                ))}
              </select>
            </label>
            {!data.store && !selected && (
              <>
                <label>
                  Montant reçu V2 (FCFA)
                  <input
                    inputMode="numeric"
                    value={amount}
                    maxLength={9}
                    disabled={busy}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setConfirmed(false);
                    }}
                  />
                </label>
                <label>
                  Mode de règlement V2
                  <select
                    aria-label="Mode de règlement V2"
                    value={method}
                    disabled={busy}
                    onChange={(e) => {
                      setMethod(e.target.value);
                      setConfirmed(false);
                    }}
                  >
                    {Object.entries(methods).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Référence du règlement V2
                  <input
                    value={reference}
                    maxLength={120}
                    disabled={busy}
                    onChange={(e) => {
                      setReference(e.target.value);
                      setConfirmed(false);
                    }}
                  />
                </label>
              </>
            )}
            <label>
              Montant à affecter (FCFA)
              <input
                inputMode="numeric"
                value={allocated}
                maxLength={9}
                disabled={busy}
                onChange={(e) => {
                  setAllocated(e.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
            <label className="manager-checkbox">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Je confirme le règlement réellement reçu et son affectation.
            </label>
            <button
              type="button"
              className="jc-v2-primary"
              disabled={busy || !canSave}
              onClick={save}
            >
              Enregistrer l’affectation V2
            </button>
          </div>
        </>
      )}
    </section>
  );
}
