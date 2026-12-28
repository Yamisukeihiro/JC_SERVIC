// The endpoint is a delivery capability. Never print it or follow redirects.
const providers = /^https:\/\/(fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/)[A-Za-z0-9_~:.-]{20,}$/;
export const validEndpoint = endpoint => typeof endpoint === 'string' && endpoint.length <= 1800 &&
  providers.test(endpoint) && !/\s/.test(endpoint);

export async function deliver(endpoint, keys, webpush, send = fetch) {
  if (!validEndpoint(endpoint)) return 410;
  try {
    // No payload. The worker builds the same private notice for every reminder.
    const request = webpush.generateRequestDetails({endpoint}, null, {
      TTL: 3600, urgency: 'normal',
      vapidDetails: { subject: 'https://jcservic.vercel.app/manager/', ...keys },
    });
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    const reply = await send(endpoint, {
      method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    await reply.body?.cancel().catch(() => {});
    return reply.status;
  } catch {
    return 503;
  }
}

export function readTicket(request) {
  const value = request.headers.get('x-jc-ticket');
  return request.method === 'POST' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value ?? '') ? value : null;
}
