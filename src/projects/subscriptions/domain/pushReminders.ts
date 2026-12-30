import type { SupabaseClient } from '@supabase/supabase-js';

export const offsets = [7, 3, 1, 0];
const scope = '/manager/';
const worker = '/manager/reminders-sw.js';

export function supportsPush() {
  return window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;
}

export async function deviceSubscription() {
  if (!supportsPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  if (registration?.scope !== new URL(scope, location.origin).href) return null;
  return await registration.pushManager.getSubscription();
}

type Action = 'status' | 'save' | 'test' | 'remove';
export type DeviceSettings = { key: string | null; active: boolean; days: number[] | null; start_days: number[] | null; supplier_days: number[] | null; hour: number | null };

function validDays(days: unknown): days is number[] {
  return Array.isArray(days) && days.length <= offsets.length && new Set(days).size === days.length && days.every(day => offsets.includes(day));
}

export type PlannedStart = {
  subscription_id: string;
  period_id: string;
  starts_on: string;
  activation_state: 'pending' | 'activated';
};

export async function readPlannedStarts(client: SupabaseClient, signal: AbortSignal): Promise<PlannedStart[]> {
  const sub = await deviceSubscription();
  if (!sub || signal.aborted) return [];
  const {data, error} = await client.rpc('jc_push_device_v2', {
    p_action: 'starts', p_endpoint: sub.endpoint, p_days: null, p_start_days: null, p_hour: null,
  }).abortSignal(signal);
  if (error || !Array.isArray(data) || !data.every(row =>
    typeof row?.subscription_id === 'string' && typeof row.period_id === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.starts_on) && ['pending','activated'].includes(row.activation_state)
  )) throw Error('starts');
  return data;
}

export type SupplierReminder = {
  account_key: string;
  email: string;
  service_family: string;
  expires_on: string;
  committed_count: number;
  days_left: number;
};

export async function readSupplierReminders(client: SupabaseClient, signal: AbortSignal): Promise<SupplierReminder[]> {
  const sub = await deviceSubscription();
  if (!sub || signal.aborted) return [];
  const {data, error} = await client.rpc('jc_push_device_v3', {
    p_action: 'suppliers', p_endpoint: sub.endpoint, p_days: null, p_start_days: null,
    p_supplier_days: null, p_hour: null,
  }).abortSignal(signal);
  if (error || !Array.isArray(data) || !data.every(row =>
    typeof row?.email === 'string' && typeof row.account_key === 'string' &&
    row.account_key.startsWith(row.email + '::') && typeof row.service_family === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.expires_on) && offsets.includes(row.days_left) &&
    Number.isInteger(row.committed_count) && row.committed_count >= 0
  )) throw Error('suppliers');
  return data;
}

export async function deviceRequest(client: SupabaseClient, action: Action, sub: PushSubscription | null,
  days?: number[], hour?: number, startDays?: number[], supplierDays?: number[]): Promise<DeviceSettings> {
  const {data, error} = await client.rpc('jc_push_device_v3', {
    p_action: action, p_endpoint: sub?.endpoint ?? null, p_days: days ?? null, p_hour: hour ?? null,
    p_start_days: startDays ?? null, p_supplier_days: supplierDays ?? null,
  });
  if (error) throw Error(error.code);
  if (!data || typeof data.active !== 'boolean' ||
    (data.key !== null && !/^B[A-Za-z0-9_-]{86}$/.test(data.key)) ||
    (data.active && (!Number.isInteger(data.hour) || data.hour < 0 || data.hour > 23 ||
      !validDays(data.days) || !validDays(data.start_days) || !validDays(data.supplier_days) ||
      data.days.length + data.start_days.length + data.supplier_days.length === 0))) {
    throw Error('invalid');
  }
  return data;
}

export async function enableDevice(client: SupabaseClient, key: string, days: number[], hour: number, startDays: number[], supplierDays: number[]) {
  // Called directly from a user gesture, including on browsers requiring an installed web app.
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') {
    throw Error('permission');
  }
  const registration = await navigator.serviceWorker.register(worker, {scope, updateViaCache: 'none'});
  if (!registration.active) {
    const installing = registration.installing ?? registration.waiting;
    if (!installing) throw Error('worker');
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => finish(false), 12000);
      function finish(ok: boolean) {
        clearTimeout(timeout);
        installing!.removeEventListener('statechange', changed);
        if (ok) resolve(); else reject(Error('worker'));
      }
      function changed() {
        if (installing!.state === 'activated') finish(true);
        else if (installing!.state === 'redundant') finish(false);
      }
      installing!.addEventListener('statechange', changed);
      changed();
    });
  }
  const manager = registration.pushManager;
  const previous = await manager.getSubscription();
  const encoded = key.replace(/-/g, '+').replace(/_/g, '/') + '=';
  const applicationServerKey = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const sub = previous ?? await manager.subscribe({userVisibleOnly: true, applicationServerKey});
  try {
    const settings = await deviceRequest(client, 'save', sub, days, hour, startDays, supplierDays);
    const sameDays = (actual: number[] | null, chosen: number[]) =>
      actual?.length === chosen.length && chosen.every(day => actual.includes(day));
    if (!settings.active || settings.hour !== hour || !sameDays(settings.days, days) ||
        !sameDays(settings.start_days, startDays) || !sameDays(settings.supplier_days, supplierDays)) {
      throw Error('unconfirmed');
    }
    return {sub, settings};
  } catch (e) {
    if (!previous) await sub.unsubscribe().catch(() => {});
    throw e;
  }
}

export async function removeDevice(client: SupabaseClient, sub: PushSubscription) {
  // The database must stop sending even if the browser cannot remove a stale registration.
  const result = await deviceRequest(client, 'remove', sub);
  if (result.active) throw Error('active');
  await sub.unsubscribe().catch(() => {});
}

export async function stopDeviceOnLogout(client: SupabaseClient) {
  const sub = await deviceSubscription();
  if (!sub) return;
  await Promise.allSettled([sub.unsubscribe(), deviceRequest(client, 'remove', sub)]);
}
