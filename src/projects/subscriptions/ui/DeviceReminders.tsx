import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Bell, BellOff } from 'lucide-react';
import { reminderTitle } from '../domain/localManager';

const enabledKey = 'jc-v2-device-reminders';
const namesKey = 'jc-v2-reminder-details';
const lastKey = 'jc-v2-reminder-last';
function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Preferences remain in memory on this device. */ }
}

const privateAlert = {
  title: 'JC Manager — échéances à traiter',
  body: 'Consultez votre tableau de bord sécurisé.',
};

// Use the same owner-only, date-ordered pages as the register. Never include
// contact details, account addresses, internal notes or prices in the payload.
async function dailyAlert(client: SupabaseClient, today: string, named: boolean) {
  const pages = await Promise.all(['due_soon', 'expired'].map(async (status) => {
    const { data, error } = await client.rpc('jc_list_subscriptions_v2', {
      p_query: '', p_status: status, p_offset: 0, p_customer: null,
    });
    if (error || data?.today !== today || !Array.isArray(data.rows) ||
        !Number.isSafeInteger(data.count) || data.count < data.rows.length) throw Error();
    return data;
  }));
  const count = pages[0].count + pages[1].count;
  if (!count) return null;
  if (!named) return privateAlert;
  const items = pages.flatMap(page => page.rows).slice(0, 3).map(row => {
    const label = reminderTitle(row.customer_name, row.historical_label, row.displayed_formula_label);
    const date = new Date(row.ends_on + 'T00:00:00Z').toLocaleDateString('fr-FR', {
      timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
    });
    const action = row.status === 'expired' ? 'Expiré le' : 'Échéance le';
    return { label, date: action + ' ' + date };
  });
  if (!items.length) return null;
  const more = count - items.length;
  return {
    title: items[0].label,
    body: [items[0].date, ...items.slice(1).map(item => item.label + ' · ' + item.date),
      ...(more > 0 ? ['+' + more + ' dans JC Manager'] : [])].join('\n'),
  };
}

export function DeviceReminders({ client, today, hasDue, compact = false, visible = true }: {
  client: SupabaseClient;
  today?: string;
  hasDue?: boolean;
  compact?: boolean;
  visible?: boolean;
}) {
  const [enabled, setEnabled] = useState(() => read(enabledKey) === 'enabled');
  const [named, setNamed] = useState(() => read(namesKey) === 'enabled');
  const [message, setMessage] = useState('');
  const sent = useRef('');
  const toggle = async () => {
    if (enabled) {
      setEnabled(false);
      setNamed(false);
      save(enabledKey, null);
      save(namesKey, null);
      setMessage('Alertes de cet appareil désactivées.');
      return;
    }
    if (!('Notification' in window)) {
      setMessage('Notifications indisponibles sur ce navigateur. Utilisez les rappels calendrier.');
      return;
    }
    try {
      if (await Notification.requestPermission() !== 'granted') {
        setMessage('Autorisation non accordée. Les rappels calendrier restent disponibles.');
        return;
      }
      save(enabledKey, 'enabled');
      setEnabled(true);
      setMessage('Alertes activées sur cet appareil.');
    } catch {
      setMessage('Notifications indisponibles. Utilisez les rappels calendrier.');
    }
  };

  useEffect(() => {
    if (!enabled || !today || hasDue === false || !('Notification' in window) ||
        Notification.permission !== 'granted' || sent.current === today || read(lastKey) === today) return;
    let live = true;
    void (async () => {
      try {
        const notice = hasDue && !named ? privateAlert : await dailyAlert(client, today, named);
        if (!notice || !live) return;
        const registration = 'serviceWorker' in navigator
          ? await navigator.serviceWorker.getRegistration() : undefined;
        const role = await client.rpc('jc_my_role');
        if (!live || role.error || role.data !== 'owner' || read(lastKey) === today) return;
        const options = { body: notice.body, tag: 'jc-v2-reminders' };
        sent.current = today;
        if (registration?.active) await registration.showNotification(notice.title, options);
        else new Notification(notice.title, options);
        save(lastKey, today);
      } catch {
        if (live) {
          sent.current = '';
          setMessage('Alerte système indisponible. Les échéances restent visibles dans Manager.');
        }
      }
    })();
    return () => { live = false; };
  }, [client, enabled, today, named, hasDue]);

  if (!visible) return null;
  const controls = (
    <div className="jc-device-alerts">
      <label className="manager-checkbox">
        <input type="checkbox" checked={named} onChange={e => {
          const checked = e.target.checked;
          setNamed(checked);
          save(namesKey, checked ? 'enabled' : null);
          setMessage(enabled && today && read(lastKey) === today
            ? 'Ce choix s’appliquera à la prochaine alerte.' : '');
        }} />
        Afficher le nom et l’offre dans les notifications
      </label>
      <small>Ces informations peuvent apparaître sur l’écran verrouillé.</small>
      <button type="button" onClick={() => void toggle()}>
        {enabled ? <BellOff size={15} aria-hidden="true" /> : <Bell size={15} aria-hidden="true" />}
        <span>{enabled ? 'Désactiver les alertes de cet appareil' : 'Activer les alertes de cet appareil'}</span>
      </button>
      <small>Une alerte par jour à l’ouverture des abonnements ou des échéances. Pour un rappel avec l’application fermée, utilisez le calendrier.</small>
      {message && <p role="status" className="manager-message">{message}</p>}
    </div>
  );
  return compact ? (
    <details className="jc-v2-urgency-details">
      <summary>Alertes de cet appareil</summary>
      {controls}
    </details>
  ) : controls;
}
