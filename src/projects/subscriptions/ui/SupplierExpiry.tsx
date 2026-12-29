import { useEffect, useState } from 'react';
import { CalendarDays, TriangleAlert } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { exceedsSupplierValidity, intersectsGap, type SharedAccountGroup, type SupplierGap } from '../domain/sharedAccounts';
import { nextMonth } from '../domain/localManager';

function dateLabel(day: string) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

export function SupplierExpiryEditor({group, client, today, onSaved}: {
  today: string;
  group: SharedAccountGroup;
  client: SupabaseClient;
  onSaved: (expires: string | null, renewed: boolean) => void;
}) {
  const member = group.members[0];
  const [draft, setDraft] = useState(group.supplierEnd ?? '');
  const [mode, setMode] = useState<'date' | 'renew' | null>(null);
  const [start, setStart] = useState('');
  const [months, setMonths] = useState('1');
  const renewing = mode === 'renew';
  const valid = draft >= '2000-01-01' && draft <= '2102-12-31' && draft !== group.supplierEnd &&
    (!renewing || (start >= '2000-01-01' && start < draft && !!group.supplierEnd && draft > group.supplierEnd));
  function calculate(day: string, duration: string) {
    if (!duration) return;
    setDraft(day && day >= '2000-01-01' && day <= '2102-12-30' ? nextMonth(day, Number(duration)) : '');
  }
  function openRenewal() {
    if (!group.supplierEnd) return;
    const firstDay = group.supplierEnd < today ? today : group.supplierEnd;
    setMessage('');
    setMode('renew');
    setStart(firstDay);
    setMonths('1');
    calculate(firstDay, '1');
  }
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function save(next: string | null) {
    if (saving || !member.account_key || (renewing && (!valid || !next))) return;
    setSaving(true);
    setMessage('');
    try {
      const params = {p_id: member.id, p_key: member.account_key, p_old: group.supplierEnd};
      const {data,error} = renewing
        ? await client.rpc('jc_renew_account_v2', {...params, p_start: start, p_end: next})
        : await client.rpc('jc_set_account_expiry_v2', {...params, p_expiry: next});
      if (error || data !== next) throw Error();
      onSaved(next, renewing);
      setMode(null);
      setMessage(next ? 'Date fournisseur enregistrée.' : 'Date fournisseur retirée.');
    } catch {
      setMessage('Enregistrement non confirmé. Actualisez les comptes avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="jc-provider">
    <div className="jc-provider-line">
      <span><CalendarDays size={16} aria-hidden="true" /> Expiration fournisseur</span>
      <strong>{group.supplierEnd ? dateLabel(group.supplierEnd) : 'Non renseignée'}</strong>
      {!mode && <button type="button" disabled={!member.account_key} onClick={() => {
        setDraft(group.supplierEnd ?? '');
        setMessage('');
        setMode('date');
      }}>{group.supplierEnd ? 'Modifier la date' : 'Ajouter une date'}</button>}
      {!mode && group.supplierEnd && <button type="button" className="jc-extend-account"
        disabled={!member.account_key} onClick={openRenewal}>Renouveler le compte</button>}
    </div>
    {group.supplierStart && group.supplierEnd && <small>Dernier renouvellement du {dateLabel(group.supplierStart)} au {dateLabel(group.supplierEnd)} (fin non incluse).</small>}
    {group.gaps.map(g => <small className="jc-provider-warning" key={g.start}>
      Accès interrompu le {dateLabel(g.start)}. Reprise le {dateLabel(g.end)}.
    </small>)}
    {mode && <form className="jc-provider-form" onSubmit={e => {
      e.preventDefault();
      if (valid) void save(draft);
    }}>
      {renewing && <>
        <strong>Renouvellement fournisseur</strong>
        <label>Début du renouvellement
          <input type="date" min="2000-01-01" max="2102-12-30" required disabled={saving}
            value={start} onChange={e => { setStart(e.target.value); calculate(e.target.value, months); }} />
        </label>
        <label>Durée du renouvellement
          <select aria-label="Durée du renouvellement" disabled={saving} value={months} onChange={e => {
            setMonths(e.target.value);
            calculate(start, e.target.value);
          }}>
            {[1, 3, 6, 12].map(n => <option key={n} value={n}>{n} mois</option>)}
            <option value="">Dates personnalisées</option>
          </select>
        </label>
      </>}
      <label>{renewing ? 'Fin du renouvellement (non incluse)' : 'Fin de validité du compte (non incluse)'}
        <input type="date" required min="2000-01-01" max="2102-12-31" value={draft}
          disabled={saving} onChange={e => { setDraft(e.target.value); if (renewing) setMonths(''); }} />
      </label>
      {renewing && !valid && <small role="alert">La fin doit être postérieure au début et à l’expiration actuelle.</small>}
      {renewing && valid && group.supplierEnd && start > group.supplierEnd && <small className="jc-provider-warning" role="status">
        Interruption du {dateLabel(group.supplierEnd)} jusqu’à la reprise du {dateLabel(start)}.
      </small>}
      <small>La date vaut pour tous les clients de ce compte. Leurs abonnements restent inchangés.</small>
      <div className="manager-line">
        <button type="submit" className="jc-v2-primary" disabled={saving || !valid}>
          {renewing ? 'Enregistrer le renouvellement' : 'Enregistrer la date'}
        </button>
        <button type="button" disabled={saving} onClick={() => { setMode(null); setMessage(''); }}>Annuler</button>
        {!renewing && group.supplierEnd && <button type="button" disabled={saving} onClick={() => void save(null)}>Retirer la date</button>}
      </div>
    </form>}
    {message && <small role="status">{message}</small>}
    {(group.validity === 'expired' || group.validity === 'soon' || group.uncoveredCount > 0) &&
      <div className="jc-provider-warning">
        <TriangleAlert size={17} aria-hidden="true" />
        <span>
          {group.validity === 'expired' ? 'Compte fournisseur expiré. ' :
            group.validity === 'soon' ? 'Le compte expire dans les 7 prochains jours. ' : ''}
          {group.uncoveredCount === 1 ? 'Un abonnement dépasse cette date.' :
            group.uncoveredCount > 1 ? group.uncoveredCount + ' abonnements dépassent cette date.' : ''}
        </span>
      </div>}
  </div>;
}

type PreviewProps = {
  client: SupabaseClient;
  end: string;
  start: string;
  subscriptionId?: string;
  email?: string;
  product?: string;
  label?: string;
};

// Only request one date. Changing the duration reuses it. Never trust a late response from a different account.
export function SupplierExpiryNotice({client, start, end, subscriptionId, email, product, label}: PreviewProps) {
  const address = email?.trim().toLowerCase() ?? null;
  const code = product?.trim() || null;
  const name = code ? null : label?.trim() || null;
  const ready = Boolean(subscriptionId || (address && (code || name))) &&
    (address === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address));
  const key = JSON.stringify([subscriptionId, address, code, name]);
  const [result, setResult] = useState<{key: string; date: string | null; gaps?: SupplierGap[]; failed?: boolean} | null>(null);
  useEffect(() => {
    setResult(null);
    if (!ready) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const {data,error} = await client.rpc('jc_account_coverage_v2', {
          p_id: subscriptionId ?? null, p_email: address, p_product: code, p_label: name,
        }).abortSignal(controller.signal);
        if (error || (data !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(data.expires_on) || !Array.isArray(data.gaps)))) throw Error();
        if (!controller.signal.aborted) setResult({key, date: data?.expires_on ?? null, gaps: data?.gaps ?? []});
      } catch {
        if (!controller.signal.aborted) setResult({key, date: null, failed: true});
      }
    }, subscriptionId && address === null ? 0 : 280);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [client, ready, key, subscriptionId, address, code, name]);
  if (!ready || !end) return null;
  if (!result || result.key !== key) return <small role="status">Vérification de la date fournisseur…</small>;
  if (result.failed) return <small role="status">Date fournisseur indisponible. Vérifiez le compte partagé.</small>;
  if (!result.date) return null;
  if (intersectsGap(start, end, result.gaps ?? [])) {
    return <div className="jc-provider-warning jc-form-span-full" role="alert">
      <TriangleAlert size={17} aria-hidden="true" />
      <span>Cette période traverse une interruption du compte fournisseur. Vérifiez les dates de renouvellement.</span>
    </div>;
  }
  if (!exceedsSupplierValidity(end, result.date)) {
    return <small>Expiration fournisseur le {dateLabel(result.date)}.</small>;
  }
  return <div className="jc-provider-warning jc-form-span-full" role="alert">
    <TriangleAlert size={17} aria-hidden="true" />
    <span>Le compte fournisseur expire le {dateLabel(result.date)}, avant la fin de l’abonnement le {dateLabel(end)}.
      Vérifiez le renouvellement du compte ou choisissez un autre accès.</span>
  </div>;
}
