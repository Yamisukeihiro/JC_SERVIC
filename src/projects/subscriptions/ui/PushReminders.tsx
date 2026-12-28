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

export function PushReminders({client, active, onActive}: Props) {
  const supported = supportsPush();
  const [opened, setOpened] = useState(false);
  const [days, setDays] = useState([3, 1, 0]);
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
    setLoading(true);
    setMessage('');
    void (async () => {
      try {
        const sub = await deviceSubscription();
        if (!sub && !opened) return;
        const settings = await deviceRequest(client, 'status', sub);
        if (!live) return;
        subscription.current = sub;
        setKey(settings.key);
        onActive(settings.active);
        if (settings.active) {
          setDays(settings.days!);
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
  }, [client, supported, revision, onActive, opened]);

  async function run(action: 'save' | 'test' | 'remove') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (action === 'save' && key && days.length) {
        const {sub} = await enableDevice(client, key, days, hour);
        subscription.current = sub;
        onActive(true);
        setMessage(active ? 'Horaires enregistrés.' : 'Rappels activés. Vous pouvez tester cet appareil.');
      } else if (action === 'remove' && subscription.current) {
        await removeDevice(client, subscription.current);
        subscription.current = null;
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

  return <details className="jc-push-settings" onToggle={e => { if (e.currentTarget.open) setOpened(true); }}>
    <summary>Rappels automatiques{active ? ' · activés' : ''}</summary>
    <p>Un rappel groupé par jour sur cet appareil, même si JC Manager est fermé. Les noms et les offres restent privés.</p>
    {!supported && <p>Les notifications en arrière-plan ne sont pas disponibles ici. Sur iPhone, ouvrez JC Manager depuis l’écran d’accueil. Le calendrier reste disponible.</p>}
    {supported && loading && <p role="status">Chargement des réglages…</p>}
    {supported && !loading && !key && <button type="button" onClick={() => retry(n => n + 1)}>Vérifier à nouveau</button>}
    {key && !loading && <fieldset disabled={busy}>
      <legend>Quand vous prévenir ?</legend>
      <div className="jc-push-days">
        {offsets.map(n => <label key={n}>
          <input type="checkbox" checked={days.includes(n)}
            onChange={event => setDays(event.target.checked ? [...days, n] : days.filter(d => d !== n))} />
          {n === 0 ? 'Le jour même' : n === 1 ? 'La veille' : n + ' jours avant'}
        </label>)}
      </div>
      {!days.length && <small>Choisissez au moins un jour.</small>}
      <label className="jc-push-hour">Heure de Ouagadougou
        <select value={hour} onChange={e => setHour(Number(e.target.value))}>
          {Array.from({length: 24}, (_, h) => <option key={h} value={h}>{String(h).padStart(2,'0')} h 00</option>)}
        </select>
      </label>
      <small>Seulement pour les échéances non renouvelées et non traitées. Une connexion est nécessaire. Aucun message ne part chez les clients.</small>
      <button type="button" className="jc-v2-primary" disabled={!days.length} onClick={() => void run('save')}>
        {active ? 'Enregistrer les horaires' : 'Activer les rappels automatiques'}
      </button>
      {active && <button type="button" onClick={() => void run('test')}>Tester sur cet appareil</button>}
    </fieldset>}
    {active && <button type="button" disabled={busy || loading} onClick={() => void run('remove')}>Désactiver les rappels automatiques</button>}
    {message && <p role="status" className="manager-message">{message}</p>}
  </details>;
}
