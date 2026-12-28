import type { SupabaseClient } from '@supabase/supabase-js';

type TrackingView = 'accounts' | 'followups' | 'calendar';

// Reject partial totals if the register changes during pagination.
export async function readTrackingRows<T extends { id: string }>(
  client: SupabaseClient, view: TrackingView, signal?: AbortSignal
): Promise<{ today: string; rows: T[] }> {
  const rows: T[] = [];
  const ids = new Set<string>();
  let today = '';
  let count: number | undefined;
  do {
    signal?.throwIfAborted();
    const request = client.rpc('jc_subscription_tracking_v2', { p_view: view, p_offset: rows.length });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || !data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.count) ||
        data.count < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(data.today) ||
        (count !== undefined && (data.count !== count || today !== data.today)) ||
        (!data.rows.length && rows.length < data.count)) throw Error('Incomplete register');
    today = data.today;
    count = data.count;
    for (const row of data.rows as T[]) {
      if (!row?.id || ids.has(row.id)) throw Error('Register changed');
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length > data.count) throw Error('Register changed');
  } while (count !== undefined && rows.length < count);
  return { today, rows };
}
