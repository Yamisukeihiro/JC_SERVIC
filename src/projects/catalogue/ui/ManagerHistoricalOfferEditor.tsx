import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { SERVICES_DATA, formatFCFA } from '../../../data/services';
import { durationOptions } from '../../../domain/catalogue';
import {
  parseHistoricalCatalogue,
  type HistoricalState,
} from '../domain/historicalCatalogue';
import {
  DEFAULT_DISCOUNT_3M,
  DEFAULT_DISCOUNT_6M,
  buildOfferTariffPreview,
  detectOfferDiscounts,
  formatSignedFCFA,
  isMonthlyMultiFormulaOffer,
  parseDiscountPercent,
} from '../domain/discountPricing';
import { publishStoreSync } from '../../../shared/domain/storeSync';
import { prepareLogo, type Logo } from './ManagerOfferPublication';
import {
  ConfirmDialog,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';

export function ManagerHistoricalOfferEditor({
  client,
  initialId,
  onChanged,
}: {
  client: SupabaseClient;
  initialId?: string;
  onChanged: () => Promise<void>;
}) {
  const [rows, setRows] = useState<HistoricalState[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [base, setBase] = useState('');
  const [discount3m, setDiscount3m] = useState(String(DEFAULT_DISCOUNT_3M));
  const [discount6m, setDiscount6m] = useState(String(DEFAULT_DISCOUNT_6M));
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<Logo | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info' | 'warning'>('info');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const lock = useRef(false);
  const request = useRef<{ signature: string; id: string } | null>(null);

  const load = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setLoading(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_historical_catalogue_v3');
      if (r.error) throw Error();
      const loaded = parseHistoricalCatalogue(r.data, SERVICES_DATA);
      setRows(loaded);
      choose(initialId ?? '', loaded);
      setConfirmed(false);
    } catch {
      setRows([]);
      setSelected('');
      setMessageTone('error');
      setMessage('Catalogue indisponible. Actualisez avant toute modification.');
    } finally {
      lock.current = false;
      setBusy(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [client, initialId]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('fr');
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.name} ${r.id}`.toLocaleLowerCase('fr').includes(q)
    );
  }, [rows, search]);

  const current = rows.find((x) => x.id === selected);
  const service = SERVICES_DATA.find((s) => s.id === selected);
  const supportsMultiMonthDiscounts = current ? isMonthlyMultiFormulaOffer(current) : false;

  const choose = (id: string, catalog = rows) => {
    const r = catalog.find((x) => x.id === id);
    const s = SERVICES_DATA.find((x) => x.id === id);
    setSelected(id);
    setConfirmed(false);
    setMessage('');
    request.current = null;
    setBase(r ? String(r.basePrice) : '');
    if (r && isMonthlyMultiFormulaOffer(r)) {
      const detected = detectOfferDiscounts(r);
      setDiscount3m(String(detected.discount3m));
      setDiscount6m(String(detected.discount6m));
    } else {
      setDiscount3m(String(DEFAULT_DISCOUNT_3M));
      setDiscount6m(String(DEFAULT_DISCOUNT_6M));
    }
    setDescription(r?.description ?? s?.description ?? '');
    setLogo(r?.logo && r.mime ? { mime: r.mime, logo: r.logo } : null);
  };

  const upload = async (file?: File) => {
    if (!file || lock.current) return;
    lock.current = true;
    setBusy(true);
    setConfirmed(false);
    setMessage('');
    try {
      setLogo(await prepareLogo(file));
    } catch (e) {
      setMessageTone('error');
      setMessage(e instanceof Error ? e.message : 'Logo illisible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const price = Number(base);
  const parsedBase =
    /^[1-9][0-9]{0,8}$/.test(base) && Number.isSafeInteger(price) && price <= 100000000
      ? price
      : null;
  const parsed3m = supportsMultiMonthDiscounts
    ? parseDiscountPercent(discount3m)
    : DEFAULT_DISCOUNT_3M;
  const parsed6m = supportsMultiMonthDiscounts
    ? parseDiscountPercent(discount6m)
    : DEFAULT_DISCOUNT_6M;

  const previewRows = useMemo(
    () =>
      current
        ? buildOfferTariffPreview(current, parsedBase, parsed3m, parsed6m)
        : [],
    [current, parsedBase, parsed3m, parsed6m]
  );

  const valid =
    !!current &&
    !!service &&
    parsedBase !== null &&
    parsed3m !== null &&
    parsed6m !== null &&
    previewRows.every((row) => row.nextPrice !== null) &&
    description.trim().length >= 10 &&
    description.trim().length <= 1000;

  const usesCustomDiscounts =
    supportsMultiMonthDiscounts &&
    (parsed3m !== DEFAULT_DISCOUNT_3M || parsed6m !== DEFAULT_DISCOUNT_6M);

  const executeSave = async () => {
    if (!current || !valid || !confirmed || lock.current || parsedBase === null || parsed3m === null || parsed6m === null) {
      return;
    }
    const signature = JSON.stringify([
      current,
      parsedBase,
      parsed3m,
      parsed6m,
      description.trim(),
      logo,
    ]);
    const id =
      request.current?.signature === signature
        ? request.current.id
        : crypto.randomUUID();
    request.current = { signature, id };
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const payload = {
        p_request: id,
        p_id: current.id,
        p_expected: current,
        p_base: parsedBase,
        p_description: description.trim(),
        p_mime: logo?.mime ?? null,
        p_logo: logo?.logo ?? null,
        p_confirmed: true,
      };

      const r = usesCustomDiscounts
        ? await client.rpc('jc_save_historical_offer_v4', {
            ...payload,
            p_discount_3m: parsed3m,
            p_discount_6m: parsed6m,
          })
        : await client.rpc('jc_save_historical_offer_v3', payload);

      if (r.error) {
        const isMissingV4 =
          usesCustomDiscounts &&
          (r.error.code === 'PGRST202' ||
            r.error.code === '42883' ||
            r.error.message.toLowerCase().includes('jc_save_historical_offer_v4'));
        setMessageTone(isMissingV4 ? 'warning' : 'error');
        setMessage(
          isMissingV4
            ? 'La fonction serveur jc_save_historical_offer_v4 doit être déployée sur Supabase pour enregistrer des pourcentages personnalisés (voir docs/sql/manager-v2-discount-pricing.candidate.sql).'
            : r.error.code === '40001'
              ? 'L’offre a changé. Rechargez le catalogue.'
              : r.error.message === 'Pending direct payment'
                ? 'Une ancienne demande reste ouverte. Le changement de prix est bloqué.'
                : 'Publication non confirmée. Actualisez avant de réessayer.'
        );
        return;
      }

      const next = parseHistoricalCatalogue(
        rows.map((x) => (x.id === current.id ? r.data : x)),
        SERVICES_DATA
      );
      setRows(next);
      setConfirmed(false);
      request.current = null;
      publishStoreSync('catalogue', current.name);
      setMessageTone('success');
      setMessage(
        usesCustomDiscounts
          ? `Offre ${current.name} mise à jour (−${parsed3m} % à 3 mois, −${parsed6m} % à 6 mois) et synchronisée avec JC Store.`
          : `Offre ${current.name} mise à jour et synchronisée avec JC Store.`
      );
      await onChanged();
    } catch {
      setMessageTone('error');
      setMessage(
        'Publication non confirmée. Vérifiez le catalogue avant de recommencer.'
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !valid || !confirmed || lock.current) return;
    setConfirmRequest({
      title: `Publier les modifications de ${current.name} ?`,
      message: usesCustomDiscounts
        ? `Le tarif de base, les remises personnalisées (−${parsed3m} % à 3 mois et −${parsed6m} % à 6 mois), la description et le logo seront publiés ensemble et synchronisés avec JC Store.`
        : 'La description, le logo et le groupe tarifaire recalculé seront publiés ensemble et synchronisés avec JC Store. Les anciennes périodes et commandes déjà enregistrées restent inchangées.',
      confirmLabel: 'Publier et synchroniser',
      tone: 'primary',
      onConfirm: executeSave,
    });
  };

  const priceChanged = current && parsedBase !== null && parsedBase !== current.basePrice;
  const changedFormulas = previewRows.filter((row) => row.changed).length;

  return (
    <section
      className="manager-panel jc-historical-editor"
      aria-label="Édition des offres historiques"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3>{initialId ? 'Tarifs et présentation' : 'Modifier les offres initiales'}</h3>
          <p className="manager-footnote">
            Modifiez le tarif de base, les pourcentages de remise à 3 et 6 mois, la description
            et le logo. Les tarifs sont recalculés automatiquement avant diffusion sur JC Store.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" />
          Recharger le catalogue
        </button>
      </div>

      {loading && rows.length === 0 ? (
        <LoadingState label="Chargement des offres initiales…" rows={3} />
      ) : (
        <form className="manager-form jc-form-structured" onSubmit={handleSubmit}>
          {!initialId && (
            <div className="jc-form-grid">
              <label>
                Rechercher une offre initiale
                <input
                  type="search"
                  value={search}
                  disabled={busy}
                  placeholder="Netflix, ChatGPT, Canva…"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <label>
                Offre historique ({filteredRows.length})
                <select
                  value={selected}
                  disabled={busy}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Sélectionner une offre</option>
                  {filteredRows.map((r) => (
                    <option value={r.id} key={r.id}>
                      {r.name} · {formatFCFA(r.basePrice)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {current && service && (
            <>
              <div className="jc-form-grid">
                <label>
                  Tarif de base (FCFA)
                  <input
                    type="number"
                    min={1}
                    max={100000000}
                    step={1}
                    value={base}
                    disabled={busy}
                    onChange={(e) => {
                      setBase(e.target.value);
                      setConfirmed(false);
                    }}
                  />
                </label>
                <div className="jc-historical-meta-box">
                  <span>Identifiant stable</span>
                  <strong>{current.id}</strong>
                  <small>
                    {durationOptions(service).length} formule(s) recalculées automatiquement
                  </small>
                </div>
              </div>

              {supportsMultiMonthDiscounts && (
                <div className="jc-discount-inline-box" role="group" aria-label="Pourcentages de remise 3 et 6 mois">
                  <div className="jc-discount-inline-head">
                    <strong>Pourcentages de remise individuels (3 et 6 mois)</strong>
                    <button
                      type="button"
                      disabled={busy || (discount3m === '5' && discount6m === '10')}
                      onClick={() => {
                        setDiscount3m(String(DEFAULT_DISCOUNT_3M));
                        setDiscount6m(String(DEFAULT_DISCOUNT_6M));
                        setConfirmed(false);
                      }}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Standards (5 % / 10 %)</span>
                    </button>
                  </div>
                  <div className="jc-form-grid">
                    <label>
                      Remise 3 mois (%)
                      <input
                        type="number"
                        min={0}
                        max={90}
                        step={1}
                        inputMode="numeric"
                        value={discount3m}
                        disabled={busy}
                        onChange={(e) => {
                          setDiscount3m(e.target.value);
                          setConfirmed(false);
                        }}
                      />
                    </label>
                    <label>
                      Remise 6 mois (%)
                      <input
                        type="number"
                        min={0}
                        max={90}
                        step={1}
                        inputMode="numeric"
                        value={discount6m}
                        disabled={busy}
                        onChange={(e) => {
                          setDiscount6m(e.target.value);
                          setConfirmed(false);
                        }}
                      />
                    </label>
                  </div>
                  {(parsed3m === null || parsed6m === null) && (
                    <p className="jc-field-error" role="alert">
                      Saisissez un pourcentage entier compris entre 0 et 90 %.
                    </p>
                  )}
                </div>
              )}

              <div className="manager-catalogue-table">
                <table>
                  <thead>
                    <tr>
                      <th>Formule</th>
                      <th className="jc-num">Remise</th>
                      <th className="jc-num">Tarif actuel</th>
                      <th className="jc-num">Nouveau tarif</th>
                      <th className="jc-num">Écart</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row) => (
                      <tr key={row.label} className={row.changed ? 'is-changed' : undefined}>
                        <td>
                          <strong>{row.displayLabel}</strong>
                          {row.savingsVsMonthly !== null && row.savingsVsMonthly > 0 && (
                            <small className="jc-discount-sub">
                              Économie client : {formatFCFA(row.savingsVsMonthly)}
                            </small>
                          )}
                        </td>
                        <td className="jc-num">
                          {row.discountPercent === null
                            ? 'Invalide'
                            : row.discountPercent > 0
                              ? `−${row.discountPercent} %`
                              : '0 %'}
                        </td>
                        <td className="jc-num">{formatFCFA(row.previousPrice)}</td>
                        <td className="jc-num">
                          <strong>
                            {row.nextPrice !== null ? formatFCFA(row.nextPrice) : '—'}
                          </strong>
                        </td>
                        <td className="jc-num">
                          <span
                            className={
                              row.delta === null || row.delta === 0
                                ? undefined
                                : row.delta < 0
                                  ? 'jc-delta-down'
                                  : 'jc-delta-up'
                            }
                          >
                            {formatSignedFCFA(row.delta)}
                          </span>
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              row.nextPrice === null
                                ? 'danger'
                                : row.changed
                                  ? 'warn'
                                  : 'neutral'
                            }
                          >
                            {row.nextPrice === null
                              ? 'Invalide'
                              : row.changed
                                ? 'Modifié'
                                : 'Inchangé'}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <label>
                Description publique
                <textarea
                  value={description}
                  required
                  minLength={10}
                  maxLength={1000}
                  rows={3}
                  disabled={busy}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>

              <div className="jc-logo-upload-row">
                <label className="jc-logo-upload-field">
                  <span className="jc-inline-label">
                    <Upload size={14} aria-hidden="true" />
                    Logo du produit (facultatif)
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={busy}
                    onChange={(e) => void upload(e.target.files?.[0])}
                  />
                </label>
                {logo ? (
                  <div className="jc-logo-preview-box">
                    <img
                      alt="Aperçu du logo historique"
                      src={'data:' + logo.mime + ';base64,' + logo.logo}
                      width={84}
                      height={84}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setLogo(null);
                        setConfirmed(false);
                      }}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      Rétablir le logo d’origine
                    </button>
                  </div>
                ) : (
                  <div className="jc-logo-preview-box is-empty">
                    <small>Logo d’origine conservé</small>
                  </div>
                )}
              </div>

              <SummaryBox
                title="Récapitulatif de publication"
                items={[
                  { label: 'Offre', value: current.name, strong: true },
                  {
                    label: 'Tarif de base',
                    value:
                      priceChanged && parsedBase !== null
                        ? `${formatFCFA(current.basePrice)} → ${formatFCFA(parsedBase)}`
                        : formatFCFA(current.basePrice),
                  },
                  ...(supportsMultiMonthDiscounts
                    ? [
                        {
                          label: 'Remises 3 & 6 mois',
                          value:
                            parsed3m !== null && parsed6m !== null
                              ? `−${parsed3m} % (3 mois) · −${parsed6m} % (6 mois)`
                              : 'Invalides',
                        },
                      ]
                    : []),
                  {
                    label: 'Formules modifiées',
                    value: `${changedFormulas} / ${previewRows.length}`,
                  },
                  {
                    label: 'Logo',
                    value: logo ? 'Logo personnalisé' : 'Logo d’origine',
                  },
                ]}
              />

              <label className="manager-checkbox">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Je confirme les tarifs, les pourcentages, le contenu et les droits de commercialisation et d’utilisation du logo.
              </label>

              <div className="manager-line">
                <button
                  type="submit"
                  className="jc-v2-primary"
                  disabled={!valid || !confirmed || busy}
                >
                  Publier et synchroniser sur JC Store
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
