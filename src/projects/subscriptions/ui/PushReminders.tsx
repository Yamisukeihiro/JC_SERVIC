import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deviceRequest, deviceSubscription, enableDevice, offsets, removeDevice, supportsPush,
} from '../domain/pushReminders';

type Props = {
  client: SupabaseClient;
  active: boolean;
  onActive: (value: boolean) => void;
};

function ReminderDays({title, days, change}: {title: string; days: number[]; change: (days: number[]) => void}) {
  return <div role="group" aria-label={title}>
    <strong>{title}</strong>
    <div className="jc-push-days">
      {offsets.map(n => <label key={n}>
        <input type="checkbox" checked={days.includes(n)}
          onChange={event => change(event.target.checked ? [...days, n] : days.filter(d => d !== n))} />
        {n === 0 ? 'Le jour même' : n === 1 ? 'La veille' : n + ' jours avant'}
      </label>)}
    </div>
  </div>;
}

export function PushReminders({client, active, onActive}: Props) {
  const supported = supportsPush();
  const opened = useRef(false);
  const deferred = useRef(false);
  const [days, setDays] = useState([3, 1, 0]);
  const [startDays, setStartDays] = useState([1, 0]);
  const [supplierDays, setSupplierDays] = useState<number[]>([]);
  const hasSchedule = days.length + startDays.length + supplierDays.length > 0;
  const [hour, setHour] = useState(8);
  const [key, setKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(supported);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [revision, retry] = useState(0);
  const subscription = useRef<PushSubscription | null>(null);

  useEffect(() => {
    if (!supported) return;
    let live = true;
    deferred.current = false;
    setLoading(true);
    setKey(null);
    setMessage('');
    void (async () => {
      try {
        const sub = await deviceSubscription();
        if (!live) return;
        if (!sub && !opened.current) {
          deferred.current = true;
          return;
        }
        const settings = await deviceRequest(client, 'status', sub);
        if (!live) return;
        subscription.current = sub;
        setKey(settings.key);
        onActive(settings.active);
        if (settings.active) {
          setDays(settings.days!);
          setStartDays(settings.start_days!);
          setSupplierDays(settings.supplier_days!);
          setHour(settings.hour!);
        }
        if (!settings.key) setMessage('Les rappels automatiques ne sont pas encore disponibles.');
        else if (Notification.permission === 'denied') setMessage('Autorisez les notifications dans les réglages du site.');
      } catch {
        if (live) setMessage('Réglages indisponibles. Vérifiez votre connexion.');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [client, supported, revision, onActive]);

  function openSettings() {
    opened.current = true;
    // A registered device already loads its schedule on mount. Do not reload over edits.
    if (deferred.current) {
      deferred.current = false;
      retry(n => n + 1);
    }
  }

  async function run(action: 'save' | 'test' | 'remove') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (action === 'save' && key && hasSchedule) {
        const {sub} = await enableDevice(client, key, days, hour, startDays, supplierDays);
        subscription.current = sub;
        onActive(true);
        setMessage(active ? 'Horaires enregistrés.' : 'Rappels activés. Vous pouvez tester cet appareil.');
      } else if (action === 'remove' && subscription.current) {
        await removeDevice(client, subscription.current);
        subscription.current = null;
        setSupplierDays([]);
        onActive(false);
        setMessage('Rappels automatiques désactivés sur cet appareil.');
      } else if (action === 'test' && subscription.current) {
        const status = await deviceRequest(client, 'test', subscription.current);
        if (!status.active) throw Error('inactive');
        setMessage('Essai demandé. Vérifiez vos notifications dans quelques instants.');
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'permission' || Notification.permission === 'denied')
        setMessage('Autorisation non accordée. Vérifiez les réglages du navigateur ou utilisez le calendrier.');
      else if (code === '55000') setMessage('Patientez une minute avant un nouvel essai.');
      else if (code === '54000') setMessage('Dix appareils sont déjà enregistrés. Désactivez un ancien appareil.');
      else if (code === '23514') setMessage('Ce service de notification est incompatible. Utilisez le calendrier.');
      else setMessage('Opération non confirmée. Vérifiez votre connexion et réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="jc-push-settings" onToggle={e => { if (e.currentTarget.open) openSettings(); }}>
    <summary>Rappels automatiques{active ? ' · activés' : ''}</summary>
    <p>Une alerte groupée par jour si un rappel est prévu, même si JC Manager est fermé. Les noms, les offres et les adresses e-mail restent privés.</p>
    {!supported && <p>Les notifications en arrière-plan ne sont pas disponibles ici. Sur iPhone, ouvrez JC Manager depuis l’écran d’accueil. Le calendrier reste disponible.</p>}
    {supported && loading && <p role="status">Chargement des réglages…</p>}
    {supported && !loading && !key && <button type="button" onClick={() => retry(n => n + 1)}>Vérifier à nouveau</button>}
    {key && !loading && <fieldset disabled={busy}>
      <legend>Quand vous prévenir ?</legend>
      <ReminderDays title="Début planifié" days={startDays} change={setStartDays} />
      <ReminderDays title="Expiration" days={days} change={setDays} />
      <ReminderDays title="Expiration fournisseur" days={supplierDays} change={setSupplierDays} />
      <small>Ces rappels concernent les comptes utilisés ou enregistrés comme actifs ou en réserve, avec une date de fin. Le jour même, la validité a déjà pris fin.</small>
      {!hasSchedule && <small>Choisissez au moins un jour de rappel.</small>}
      <label className="jc-push-hour">Heure de Ouagadougou
        <select value={hour} onChange={e => setHour(Number(e.target.value))}>
          {Array.from({length: 24}, (_, h) => <option key={h} value={h}>{String(h).padStart(2,'0')} h 00</option>)}
        </select>
      </label>
      <small>Décochez tous les jours d’un groupe pour le désactiver. Aucun message ne sera envoyé aux clients.</small>
      <button type="button" className="jc-v2-primary" disabled={!hasSchedule} onClick={() => void run('save')}>
        {active ? 'Enregistrer les horaires' : 'Activer les rappels automatiques'}
      </button>
      {active && <button type="button" onClick={() => void run('test')}>Tester sur cet appareil</button>}
    </fieldset>}
    {active && <button type="button" disabled={busy || loading} onClick={() => void run('remove')}>Désactiver les rappels automatiques</button>}
    {message && <p role="status" className="manager-message">{message}</p>}
  </details>;
}
