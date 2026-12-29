import type { SupabaseClient } from '@supabase/supabase-js';
import { SupplierExpiryNotice } from './SupplierExpiry';
import React, { useState } from 'react';
import { nextMonth } from '../domain/localManager';
import type { SharedAccountSuggestion } from '../domain/quickWorkflows';

export type Account = { email: string; note: string };
export const emptyAccount = { email: '', note: '' };

export function AccountFields({
  value,
  onChange,
  busy,
  part = 'all',
  suggestions = [],
  suggestionsLabel,
}: {
  value: Account;
  onChange: (value: Account) => void;
  busy: boolean;
  part?: 'all' | 'account' | 'notes';
  suggestions?: readonly SharedAccountSuggestion[];
  suggestionsLabel?: string;
}) {
  return (
    <>
      {part !== 'notes' && (
        <div className="jc-form-span-full jc-account-field-wrap">
          <label>
            Compte confié (facultatif)
            <input
              type="email"
              placeholder="Adresse e-mail fournie au client"
              pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              disabled={busy}
              value={value.email}
              onChange={(e) => onChange({ ...value, email: e.target.value })}
            />
          </label>
          {suggestions.length > 0 && (
            <div
              className="jc-account-picker"
              role="region"
              aria-label={suggestionsLabel || 'Comptes partagés disponibles'}
            >
              <div className="jc-account-picker-head">
                <span>{suggestionsLabel || 'Comptes partagés existants'}</span>
                <small>Cliquez pour attribuer</small>
              </div>
              <div className="jc-account-picker-list">
                {suggestions.map((item) => {
                  const selected =
                    value.email.trim().toLowerCase() === item.email.trim().toLowerCase();
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={busy}
                      className={`jc-account-option is-${item.statusTone}${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      aria-label={`Attribuer le compte ${item.email} (${item.statusText})`}
                      onClick={() => onChange({ ...value, email: item.email })}
                    >
                      <span className="jc-account-option-main">
                        <strong>{item.email}</strong>
                        <small>{item.validityText}</small>
                      </span>
                      <span className="jc-account-option-meta">
                        <span className={`jc-account-option-seats is-${item.statusTone}`}>
                          {item.statusText}
                        </span>
                        {item.recommended && (
                          <span className="jc-account-option-rec">Recommandé</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      {part !== 'account' && (
        <>
          <label className="jc-form-span-full">
            Notes internes (facultatif)
            <textarea
              rows={2}
              placeholder="Ex. Profil 2"
              autoComplete="off"
              maxLength={4000}
              disabled={busy}
              value={value.note}
              onChange={(e) => onChange({ ...value, note: e.target.value })}
            />
          </label>
          <small className="jc-form-span-full">
            Ne saisissez aucun mot de passe ni code de connexion.
          </small>
        </>
      )}
    </>
  );
}

type Period = { starts_on: string; ends_on: string; formula_label: string | null };

export type OfferProductOption = { id: string; name: string };
export type OfferPriceOption = {
  product_id: string;
  duration: string;
  months: number | null;
  unit_price: number;
};

export type OfferChangeRequest = {
  productId: string | null;
  formula: string | null;
  expectedPrice: number | null;
  label: string;
  start: string;
  end: string;
};

function monthCount(start: string, end: string) {
  for (let i = 1; i <= 24; i++) {
    if (nextMonth(start, i) === end) return String(i);
  }
  return '';
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function DateCorrection({ period, busy, onSave, onCancel, client, subscriptionId }: {
  client: SupabaseClient;
  subscriptionId: string;
  period: Period;
  busy: boolean;
  onSave: (start: string, end: string) => void;
  onCancel: () => void;
}) {
  const [start, setStart] = useState(period.starts_on);
  const [months, setMonths] = useState(() => monthCount(period.starts_on, period.ends_on));
  const [end, setEnd] = useState(period.ends_on);
  const validStart = start >= '2000-01-01' && start <= '2100-01-01' && start.length === 10;
  const limit = validStart ? nextMonth(start, 24) : '';
  const valid = validStart && end > start && end <= limit;
  const changed = start !== period.starts_on || end !== period.ends_on;
  return (
    <form className="manager-form" onSubmit={(e) => {
      e.preventDefault();
      if (!busy && changed && valid) onSave(start, end);
    }}>
      <label>
        Début de la période
        <input type="date" min="2000-01-01" max="2100-01-01" required disabled={busy}
          value={start} onChange={(e) => {
            const day = e.target.value;
            setStart(day);
            if (months) setEnd(day && day.length === 10 ? nextMonth(day, Number(months)) : '');
          }} />
      </label>
      <label>
        Durée de la période
        <select value={months} disabled={busy} onChange={(e) => {
          const count = e.target.value;
          setMonths(count);
          if (count && validStart) setEnd(nextMonth(start, Number(count)));
        }}>
          <option value="">Dates personnalisées</option>
          {Array.from({ length: 24 }, (_, i) => <option key={i} value={i+1}>{i+1} mois</option>)}
        </select>
      </label>
      <label>
        Fin de validité (non incluse)
        <input type="date" min={start || undefined} max={limit || undefined} required
          disabled={busy} value={end} onChange={(e) => {
            setEnd(e.target.value);
            setMonths('');
          }} />
      </label>
      {valid && <SupplierExpiryNotice client={client} start={start} subscriptionId={subscriptionId} end={end} />}
      {!valid && <p role="alert">La fin doit suivre le début, dans la limite de 24 mois.</p>}
      <small>
        {period.formula_label && 'La formule d’origine reste inchangée. '}
        Remplacez tout rappel déjà importé dans votre agenda.
      </small>
      <div className="manager-line">
        <button type="submit" className="jc-v2-primary" disabled={busy || !changed || !valid}>Enregistrer les dates</button>
        <button type="button" onClick={onCancel} disabled={busy}>Annuler</button>
      </div>
    </form>
  );
}

export function OfferChangeForm({
  client,
  email,
  currentLabel,
  defaultStart,
  defaultEnd,
  products,
  prices,
  catalogLoading,
  catalogError,
  busy,
  onSave,
  onCancel,
}: {
  client: SupabaseClient;
  email: string;
  currentLabel: string;
  defaultStart: string;
  defaultEnd: string;
  products: OfferProductOption[];
  prices: OfferPriceOption[];
  catalogLoading: boolean;
  catalogError: boolean;
  busy: boolean;
  onSave: (req: OfferChangeRequest) => void;
  onCancel: () => void;
}) {
  const [productId, setProductId] = useState('');
  const [formula, setFormula] = useState('');
  const [customLabel, setCustomLabel] = useState(currentLabel);
  const [start, setStart] = useState(defaultStart);
  const [customEnd, setCustomEnd] = useState(defaultEnd);

  const productFormulas = prices.filter(
    (p) => p.product_id === productId && p.months !== null
  );
  const selectedProduct = products.find((p) => p.id === productId) ?? null;
  const selectedPrice =
    productFormulas.find((p) => p.duration === formula) ?? null;

  const validStart =
    start >= '2000-01-01' && start <= '2100-01-01' && start.length === 10;

  let computedEnd = customEnd;
  if (productId && selectedPrice && validStart) {
    const fixedMatch = selectedPrice.duration.match(/\b(\d+)\s*jours\b/i);
    if (fixedMatch) {
      computedEnd = addDaysIso(start, Number(fixedMatch[1]));
    } else if (selectedPrice.months) {
      computedEnd = nextMonth(start, selectedPrice.months);
    }
  }

  const resolvedLabel =
    productId && selectedProduct && selectedPrice
      ? `${selectedProduct.name} — ${selectedPrice.duration}`
      : customLabel.trim();

  const limit = validStart ? nextMonth(start, 24) : '';
  const validDates = validStart && computedEnd > start && computedEnd <= limit;
  const catalogueValid = !productId || (!catalogLoading && !catalogError && !!selectedPrice);
  const offerChanged = resolvedLabel.length > 0 && resolvedLabel !== currentLabel.trim();
  const canSubmit = !busy && catalogueValid && validDates && offerChanged;

  return (
    <form
      className="manager-form jc-offer-change-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        onSave({
          productId: productId || null,
          formula: productId ? formula : null,
          expectedPrice: selectedPrice?.unit_price ?? null,
          label: resolvedLabel,
          start,
          end: computedEnd,
        });
      }}
    >
      <div className="jc-offer-change-head">
        <strong>Modifier l’offre</strong>
        <small>
          Offre actuelle : <strong>{currentLabel}</strong>. Le client, le compte confié, les notes et l’état d’activation sont conservés.
        </small>
      </div>

      <label>
        Offre du catalogue
        <select
          value={productId}
          disabled={busy || catalogLoading || catalogError}
          onChange={(e) => {
            setProductId(e.target.value);
            setFormula('');
          }}
        >
          <option value="">Saisie personnalisée</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {productId ? (
        <label>
          Formule
          <select
            required
            value={formula}
            disabled={busy || catalogLoading}
            onChange={(e) => setFormula(e.target.value)}
          >
            <option value="">Sélectionner une formule</option>
            {productFormulas.map((f) => (
              <option key={f.duration} value={f.duration}>
                {f.duration} — {f.unit_price.toLocaleString('fr-FR')} FCFA
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label>
          Libellé de la nouvelle offre
          <input
            type="text"
            required
            maxLength={120}
            disabled={busy}
            value={customLabel}
            placeholder="Ex. Netflix 4K — 3 mois"
            onChange={(e) => setCustomLabel(e.target.value)}
          />
        </label>
      )}

      <div className="jc-offer-change-dates">
        <label>
          Début de la période
          <input
            type="date"
            min="2000-01-01"
            max="2100-01-01"
            required
            disabled={busy}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Fin de validité
          <input
            type="date"
            min={start || undefined}
            max={limit || undefined}
            required
            disabled={busy || Boolean(productId)}
            value={computedEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
          />
        </label>
      </div>

      {catalogError && (
        <p role="alert">Catalogue indisponible. Vous pouvez saisir l’offre manuellement.</p>
      )}
      {!validDates && (
        <p role="alert">La fin doit suivre le début, dans la limite de 24 mois.</p>
      )}
      {validDates && <SupplierExpiryNotice client={client} start={start} end={computedEnd} email={email ?? ''}
        product={productId} label={resolvedLabel} />}
      {resolvedLabel === currentLabel.trim() && (
        <small>Choisissez une nouvelle offre ou modifiez le libellé pour enregistrer.</small>
      )}

      <div className="manager-line">
        <button type="submit" className="jc-v2-primary" disabled={!canSubmit}>
          Enregistrer la nouvelle offre
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Annuler
        </button>
      </div>
    </form>
  );
}
