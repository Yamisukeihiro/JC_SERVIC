import React, { useState } from 'react';
import { nextMonth } from '../domain/localManager';

export type Account = { email: string; note: string };
export const emptyAccount = { email: '', note: '' };

export function AccountFields({ value, onChange, busy, part = 'all' }: {
  value: Account;
  onChange: (value: Account) => void;
  busy: boolean;
  part?: 'all' | 'account' | 'notes';
}) {
  return (
    <>
      {part !== 'notes' && <label className="jc-form-span-full">
        Compte confié (facultatif)
        <input type="email" placeholder="Adresse e-mail fournie au client"
          pattern="[^@\s]+@[^@\s]+\.[^@\s]+" autoComplete="off" autoCapitalize="none"
          spellCheck={false} maxLength={254} disabled={busy} value={value.email}
          onChange={(e) => onChange({ ...value, email: e.target.value })} />
      </label>}
      {part !== 'account' && <><label className="jc-form-span-full">
        Notes internes (facultatif)
        <textarea rows={2} placeholder="Ex. Profil 2" autoComplete="off" maxLength={4000}
          disabled={busy} value={value.note}
          onChange={(e) => onChange({ ...value, note: e.target.value })} />
      </label>
      <small className="jc-form-span-full">Ne saisissez aucun mot de passe ni code de connexion.</small></>}
    </>
  );
}

type Period = { starts_on: string; ends_on: string; formula_label: string | null };

function monthCount(start: string, end: string) {
  for (let i = 1; i <= 24; i++) {
    if (nextMonth(start, i) === end) return String(i);
  }
  return '';
}

export function DateCorrection({ period, busy, onSave, onCancel }: {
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
