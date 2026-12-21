import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { SERVICES_DATA, formatFCFA } from '../../../data/services';
import { durationOptions, unitPriceFor } from '../../../domain/catalogue';
import {
  parseHistoricalCatalogue,
  type HistoricalState,
} from '../domain/historicalCatalogue';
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
  onChanged,
  initialId,
}: {
  client: SupabaseClient;
  onChanged: () => Promise<void>;
  initialId?: string;
}) {
  const [rows, setRows] = useState<HistoricalState[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [base, setBase] = useState('');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<Logo | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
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
      const next = parseHistoricalCatalogue(r.data, SERVICES_DATA);
      const initial = next.find(row => row.id === initialId);
      const service = SERVICES_DATA.find(row => row.id === initialId);
      if (initialId && !initial) throw Error('Offer unavailable');
      setRows(next);
      setSelected(initial?.id ?? '');
      setBase(initial ? String(initial.basePrice) : '');
      setDescription(initial?.description ?? service?.description ?? '');
      setLogo(initial?.logo && initial.mime ? { logo: initial.logo, mime: initial.mime } : null);
      request.current = null;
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

  const choose = (id: string) => {
    const r = rows.find((x) => x.id === id);
    const s = SERVICES_DATA.find((x) => x.id === id);
    setSelected(id);
    setConfirmed(false);
    setMessage('');
    request.current = null;
    setBase(r ? String(r.basePrice) : '');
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
  const valid =
    !!current &&
    !!service &&
    /^[1-9][0-9]{0,8}$/.test(base) &&
    Number.isSafeInteger(price) &&
    price <= 100000000 &&
    description.trim().length >= 10 &&
    description.trim().length <= 1000;

  const executeSave = async () => {
    if (!current || !valid || !confirmed || lock.current) return;
    const signature = JSON.stringify([current, price, description.trim(), logo]);
    const id =
      request.current?.signature === signature
        ? request.current.id
        : crypto.randomUUID();
    request.current = { signature, id };
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_save_historical_offer_v3', {
        p_request: id,
        p_id: current.id,
        p_expected: current,
        p_base: price,
        p_description: description.trim(),
        p_mime: logo?.mime ?? null,
        p_logo: logo?.logo ?? null,
        p_confirmed: true,
      });
      if (r.error) {
        setMessageTone('error');
        setMessage(
          r.error.code === '40001'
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
      setMessageTone('success');
      setMessage(
        'Offre historique mise à jour. Les tarifs sont recalculés selon les formules existantes.'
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
      message:
        'La description, le logo et le groupe tarifaire recalculé seront publiés ensemble. Les anciennes périodes et commandes déjà enregistrées restent inchangées.',
      confirmLabel: 'Publier les modifications',
      tone: 'primary',
      onConfirm: executeSave,
    });
  };

  const priceChanged = current && valid && price !== current.basePrice;

  return (
    <section
      className="manager-panel jc-historical-editor"
      aria-label="Édition des offres historiques"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3>{initialId ? 'Tarifs et présentation' : 'Modifier les offres initiales'}</h3>
          <p className="manager-footnote">
            Les prix de base, les descriptions et les logos sont éditables. Les
            identifiants, catégories, durées et remises historiques restent stables.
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
          {!initialId && <div className="jc-form-grid">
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
          </div>}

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

              <div className="manager-catalogue-table">
                <table>
                  <thead>
                    <tr>
                      <th>Formule</th>
                      <th className="jc-num">Tarif actuel</th>
                      <th className="jc-num">Nouveau tarif</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {durationOptions(service).map((o) => {
                      const prevPrice =
                        current.formulas.find((f) => f.label === o.label)?.price ?? 0;
                      const nextPrice = valid
                        ? unitPriceFor({ ...service, basePrice: price }, o)
                        : null;
                      const changed = nextPrice !== null && nextPrice !== prevPrice;
                      return (
                        <tr key={o.label}>
                          <td>
                            <strong>{o.label}</strong>
                          </td>
                          <td className="jc-num">{formatFCFA(prevPrice)}</td>
                          <td className="jc-num">
                            <strong>
                              {nextPrice !== null ? formatFCFA(nextPrice) : '—'}
                            </strong>
                          </td>
                          <td>
                            <StatusBadge tone={changed ? 'warn' : 'neutral'}>
                              {changed ? 'Modifié' : 'Inchangé'}
                            </StatusBadge>
                          </td>
                        </tr>
                      );
                    })}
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
                    value: priceChanged
                      ? `${formatFCFA(current.basePrice)} → ${formatFCFA(price)}`
                      : formatFCFA(current.basePrice),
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
                Je confirme les tarifs, le contenu et les droits de commercialisation et d’utilisation du logo.
              </label>

              <div className="manager-line">
                <button
                  type="submit"
                  className="jc-v2-primary"
                  disabled={!valid || !confirmed || busy}
                >
                  Publier les modifications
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
