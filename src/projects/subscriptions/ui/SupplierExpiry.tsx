import { useEffect, useState } from 'react';
import { CalendarDays, TriangleAlert } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { exceedsSupplierValidity, type SharedAccountGroup } from '../domain/sharedAccounts';

function dateLabel(day: string) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

export function SupplierExpiryEditor({group, client, onSaved}: {
  group: SharedAccountGroup;
  client: SupabaseClient;
  onSaved: (expires: string | null) => void;
}) {
  const member = group.members[0];
  const [draft, setDraft] = useState(group.supplierEnd ?? '');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function save(next: string | null) {
    if (saving || !member.account_key) return;
    setSaving(true);
    setMessage('');
    try {
      const {data,error} = await client.rpc('jc_set_account_expiry_v2', {
        p_id: member.id, p_key: member.account_key, p_old: group.supplierEnd, p_expiry: next,
      });
      if (error || data !== next) throw Error();
      onSaved(next);
      setEditing(false);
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
      {!editing && <button type="button" disabled={!member.account_key} onClick={() => {
        setDraft(group.supplierEnd ?? '');
        setMessage('');
        setEditing(true);
      }}>{group.supplierEnd ? 'Modifier la date' : 'Ajouter une date'}</button>}
    </div>
    {editing && <form className="jc-provider-form" onSubmit={e => {
      e.preventDefault();
      if (draft && draft !== group.supplierEnd) void save(draft);
    }}>
      <label>Fin de validité du compte (non incluse)
        <input type="date" required min="2000-01-01" max="2102-12-31" value={draft}
          disabled={saving} onChange={e => setDraft(e.target.value)} />
      </label>
      <small>La date vaut pour tous les clients de ce compte. Leurs abonnements restent inchangés.</small>
      <div className="manager-line">
        <button type="submit" className="jc-v2-primary" disabled={saving || !draft || draft === group.supplierEnd}>
          Enregistrer la date
        </button>
        <button type="button" disabled={saving} onClick={() => { setEditing(false); setMessage(''); }}>Annuler</button>
        {group.supplierEnd && <button type="button" disabled={saving} onClick={() => void save(null)}>Retirer la date</button>}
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
  subscriptionId?: string;
  email?: string;
  product?: string;
  label?: string;
};

// Only request one date. Changing the duration reuses it. Never trust a late response from a different account.
export function SupplierExpiryNotice({client, end, subscriptionId, email, product, label}: PreviewProps) {
  const address = email?.trim().toLowerCase() ?? null;
  const code = product?.trim() || null;
  const name = code ? null : label?.trim() || null;
  const ready = Boolean(subscriptionId || (address && (code || name))) &&
    (address === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address));
  const key = JSON.stringify([subscriptionId, address, code, name]);
  const [result, setResult] = useState<{key: string; date: string | null; failed?: boolean} | null>(null);
  useEffect(() => {
    setResult(null);
    if (!ready) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const {data,error} = await client.rpc('jc_account_expiry_v2', {
          p_id: subscriptionId ?? null, p_email: address, p_product: code, p_label: name,
        }).abortSignal(controller.signal);
        if (error || (data !== null && (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)))) throw Error();
        if (!controller.signal.aborted) setResult({key, date: data});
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
  if (!exceedsSupplierValidity(end, result.date)) {
    return <small>Expiration fournisseur le {dateLabel(result.date)}.</small>;
  }
  return <div className="jc-provider-warning jc-form-span-full" role="alert">
    <TriangleAlert size={17} aria-hidden="true" />
    <span>Le compte fournisseur expire le {dateLabel(result.date)}, avant la fin de l’abonnement le {dateLabel(end)}.
      Vérifiez le renouvellement du compte ou choisissez un autre accès.</span>
  </div>;
}
