import postgres from 'npm:postgres@3.4.7';
import webpush from 'npm:web-push@3.6.7';
import { deliver, readTicket } from './delivery.mjs';

// This endpoint is not called by browsers. The private database scheduler issues
// one random, single-use ticket. The caller cannot select recipients or content.
Deno.serve(async request => {
  const ticket = readTicket(request);
  if (!ticket) return new Response(null, {status: 403});
  const db = Deno.env.get('SUPABASE_DB_URL');
  if (!db) return new Response(null, {status: 503});
  const sql = postgres(db, {prepare: false, max: 1, connect_timeout: 6, onnotice: () => {}});
  try {
    const batch = await sql.begin(async tx => {
      const [config] = await tx`
        update jc_private.push_config_v2 set ticket=null,acknowledged_at=now()
        where singleton and enabled and ticket=${ticket}::uuid
          and issued_at>now()-interval '2 minutes'
        returning public_key,vault_id`;
      if (!config) return null;
      if (!config.public_key) {
        const keys = webpush.generateVAPIDKeys();
        const [secret] = await tx`select vault.create_secret(${keys.privateKey}) as id`;
        await tx`update jc_private.push_config_v2 set public_key=${keys.publicKey},
          vault_id=${secret.id}::uuid where singleton`;
        return {keys, devices: []};
      }
      const [secret] = await tx`select decrypted_secret as key from vault.decrypted_secrets
        where id=${config.vault_id}::uuid`;
      if (!secret?.key) throw new Error('Sender not configured');
      const devices = await tx`select endpoint,lease,send_day::text,is_test
        from jc_private.push_take_v2(now())`;
      return {keys: {publicKey: config.public_key, privateKey: secret.key}, devices};
    });
    if (!batch) return new Response(null, {status: 403});
    const statuses = await Promise.all(batch.devices.map(async device => {
      const status = await deliver(device.endpoint, batch.keys, webpush);
      await sql`select jc_private.push_finish_v2(${device.lease}::uuid,${device.send_day}::date,
        ${device.is_test}::boolean,${status}::integer)`;
      return status;
    }));
    const failed = statuses.some(s => s !== 404 && s !== 410 && (s < 200 || s >= 300));
    return new Response(null, {status: failed ? 503 : 204});
  } catch {
    // No stack traces, credentials, endpoints or customer details in logs.
    return new Response(null, {status: 503});
  } finally {
    await sql.end({timeout: 2}).catch(() => {});
  }
});
