import React, { useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Plus, Upload, Package } from 'lucide-react';
import type {
  CatalogueProduct,
  CataloguePrice,
} from '../domain/catalogueReconciliation';
import { formatFCFA } from '../../../data/services';
import {
  ManagerOfferPublication,
  prepareLogo,
  type Logo,
} from './ManagerOfferPublication';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';

const durations = [1, 3, 6, 12, 24] as const;
const categories = [
  ['ai', 'Intelligence artificielle'],
  ['design', 'Design et création'],
  ['streaming', 'Streaming'],
  ['music', 'Musique'],
  ['office', 'Productivité'],
  ['storage', 'Stockage'],
  ['training', 'Formation'],
  ['other', 'Autre'],
] as const;

export function ManagerCatalogueAdditions({
  client,
  products,
  prices,
  onCreated,
}: {
  client: SupabaseClient;
  products: CatalogueProduct[];
  prices: CataloguePrice[];
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('other');
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<Logo | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const lock = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  const formulas = durations
    .filter((m) => (amounts[m] ?? '').trim() !== '')
    .map((months) => ({ months, price: Number(amounts[months]) }));
  const valid =
    name.trim().length >= 2 &&
    name.trim().length <= 80 &&
    formulas.length > 0 &&
    formulas.every(
      (f) =>
        /^[1-9][0-9]{0,8}$/.test(amounts[f.months]) &&
        Number.isSafeInteger(f.price)
    );

  const upload = async (file?: File) => {
    if (!file || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setConfirmed(false);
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

  const complete =
    valid &&
    !!logo &&
    description.trim().length >= 10 &&
    description.trim().length <= 1000;

  const executeSave = async (publish: boolean) => {
    if (!complete || !logo || lock.current || (publish && !confirmed)) return;
    const signature = JSON.stringify([
      name.trim(),
      category,
      formulas,
      description.trim(),
      logo,
      publish,
    ]);
    const id =
      pending.current?.signature === signature
        ? pending.current.id
        : crypto.randomUUID();
    pending.current = { signature, id };
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_create_complete_offer_v3', {
        p_request: id,
        p_name: name.trim(),
        p_category: category,
        p_formulas: formulas,
        p_description: description.trim(),
        p_mime: logo.mime,
        p_logo: logo.logo,
        p_publish: publish,
        p_confirmed: confirmed,
      });
      if (r.error) {
        setMessageTone('error');
        setMessage(
          r.error.message === 'Offer name already exists'
            ? 'Une référence porte déjà ce nom.'
            : 'Enregistrement non confirmé. Réessayez la même demande ou actualisez.'
        );
        return;
      }
      if (r.data !== 'manager-' + id) throw Error();
      pending.current = null;
      setEditing(r.data);
      setName('');
      setAmounts({});
      setDescription('');
      setLogo(null);
      setConfirmed(false);
      setMessageTone('success');
      setMessage(
        publish
          ? 'Offre publiée sur JC Store.'
          : 'Brouillon enregistré dans JC Manager.'
      );
      try {
        await onCreated();
      } catch {
        setMessageTone('info');
        setMessage('Offre enregistrée. Actualisez la liste pour la consulter.');
      }
    } catch {
      setMessageTone('error');
      setMessage('Enregistrement non confirmé. Actualisez avant de réessayer.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const requestSave = (publish: boolean) => {
    if (!complete || !logo || lock.current || (publish && !confirmed)) return;
    if (publish) {
      setConfirmRequest({
        title: 'Publier sur JC Store ?',
        message: `L’offre « ${name.trim()} » et ses ${formulas.length} formule(s) seront immédiatement visibles dans le catalogue public JC Store.`,
        confirmLabel: 'Publier sur JC Store',
        tone: 'primary',
        onConfirm: () => executeSave(true),
      });
      return;
    }
    void executeSave(false);
  };

  const rows = products.filter((p) => p.id.startsWith('manager-'));
  const categoryLabel =
    categories.find(([id]) => id === category)?.[1] ?? 'Autre';

  return (
    <section
      className="manager-panel jc-catalogue-additions"
      aria-label="Ajout au catalogue de gestion"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3>Ajouter une offre au catalogue</h3>
          <p className="manager-footnote">
            Les nouvelles références sont utilisables pour les abonnements dans JC Manager.
            Renseignez la fiche complète, puis enregistrez un brouillon interne ou publiez sur JC Store.
          </p>
        </div>
      </div>

      <form
        className="manager-form jc-form-structured"
        onSubmit={(e) => {
          e.preventDefault();
          requestSave(false);
        }}
      >
        <div className="jc-form-grid">
          <label>
            Nom de l’offre
            <input
              required
              minLength={2}
              maxLength={80}
              value={name}
              disabled={busy}
              placeholder="Ex. Perplexity Pro"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Catégorie
            <select
              value={category}
              disabled={busy}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label>
          Description publique (10 à 1 000 caractères)
          <textarea
            required
            minLength={10}
            maxLength={1000}
            rows={3}
            value={description}
            disabled={busy}
            placeholder="Décrivez brièvement le service, l’activation et les avantages inclus…"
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
              Logo du produit (PNG, JPEG ou WebP, 5 Mo max.)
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
                alt="Aperçu du logo"
                width={84}
                height={84}
                src={'data:' + logo.mime + ';base64,' + logo.logo}
              />
              <small>Logo prêt ({logo.mime === 'image/png' ? 'PNG' : 'JPEG'})</small>
            </div>
          ) : (
            <div className="jc-logo-preview-box is-empty">
              <Package size={24} aria-hidden="true" />
              <small>Aucun logo chargé</small>
            </div>
          )}
        </div>

        <fieldset className="jc-tariff-fieldset" disabled={busy}>
          <legend>Formules et tarifs (FCFA)</legend>
          <p className="manager-footnote">
            Renseignez au moins un prix. Les champs vides sont ignorés. Durées en mois calendaires.
          </p>
          <div className="jc-tariff-inputs-grid">
            {durations.map((m) => (
              <label key={m}>
                Tarif {m} mois
                <input
                  type="number"
                  min={1}
                  max={999999999}
                  step={1}
                  inputMode="numeric"
                  placeholder="FCFA"
                  value={amounts[m] ?? ''}
                  onChange={(e) =>
                    setAmounts((a) => ({ ...a, [m]: e.target.value }))
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>

        {(name.trim() || formulas.length > 0) && (
          <SummaryBox
            title="Aperçu de la nouvelle offre"
            items={[
              { label: 'Offre', value: name.trim() || '—', strong: true },
              { label: 'Catégorie', value: categoryLabel },
              {
                label: 'Formules actives',
                value: formulas.length
                  ? formulas
                      .map((f) => `${f.months} mois : ${formatFCFA(f.price)}`)
                      .join(' · ')
                  : 'Aucune formule renseignée',
              },
              {
                label: 'Logo & description',
                value:
                  logo && description.trim().length >= 10
                    ? 'Complets'
                    : 'Logo ou description incomplète',
              },
            ]}
          />
        )}

        <label className="manager-checkbox">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={busy}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Je confirme les droits de vente et d’utilisation du logo, les tarifs et la disponibilité.
        </label>

        <div className="manager-line">
          <button type="submit" disabled={busy || !complete}>
            <Plus size={15} aria-hidden="true" />
            Enregistrer le brouillon
          </button>
          <button
            type="button"
            className="jc-v2-primary"
            disabled={busy || !complete || !confirmed}
            onClick={() => requestSave(true)}
          >
            Publier sur JC Store
          </button>
        </div>
      </form>

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      <div className="jc-catalogue-added-section">
        <h3>Offres ajoutées dans Manager ({rows.length})</h3>
        {rows.length === 0 ? (
          <EmptyState
            title="Aucune offre personnalisée ajoutée"
            description="Les 26 offres historiques sont gérées dans l’onglet dédié. Ajoutez ici vos nouveaux services."
          />
        ) : (
          <div className="manager-list">
            {rows.map((p) => {
              const offerPrices = prices.filter((q) => q.product_id === p.id);
              const isPublished = p.availability === 'available';
              return (
                <article key={p.id} className="jc-offer-added-card">
                  <div className="jc-offer-added-head">
                    <div>
                      <strong>{p.name}</strong>
                      <div className="jc-offer-added-prices">
                        {offerPrices.map((q) => (
                          <span key={q.duration} className="jc-price-chip">
                            {q.duration} · {formatFCFA(q.unit_price)}
                          </span>
                        ))}
                      </div>
                    </div>
                    <StatusBadge tone={isPublished ? 'ok' : 'neutral'}>
                      {isPublished
                        ? 'Publiée sur JC Store'
                        : 'Catalogue interne · non publiée'}
                    </StatusBadge>
                  </div>
                  <div className="manager-line">
                    <button
                      type="button"
                      onClick={() => setEditing(editing === p.id ? null : p.id)}
                    >
                      {editing === p.id
                        ? 'Fermer la fiche'
                        : 'Description, logo et publication'}
                    </button>
                  </div>
                  {editing === p.id && (
                    <ManagerOfferPublication
                      key={p.id}
                      client={client}
                      product={p}
                      onChanged={onCreated}
                    />
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
