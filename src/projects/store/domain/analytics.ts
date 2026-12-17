import { PUBLIC_FAQ } from './publicFaq.ts';

export type StoreAnalyticsEvent =
  | 'click_hero_featured'
  | 'select_mobile_mode'
  | 'open_renewal_modal'
  | 'expand_faq'
  | 'view_catalogue'
  | 'view_offer'
  | 'select_plan'
  | 'add_to_cart'
  | 'start_direct_payment'
  | 'open_whatsapp_order'
  | 'open_whatsapp_contact';

export type AnalyticsProvider = 'umami' | 'none';

export interface AnalyticsConfig {
  provider: AnalyticsProvider;
  enabled: boolean;
  scriptUrl: string | null;
  websiteId: string | null;
  disabledReason?: 'missing_id' | 'explicitly_disabled' | 'local_host' | 'private_route' | 'non_production';
}

export type AnalyticsEnv = {
  VITE_UMAMI_ENABLED?: string;
  VITE_UMAMI_WEBSITE_ID?: string;
  VITE_UMAMI_SCRIPT_URL?: string;
};

type AnalyticsScalar = string | number | boolean;
export type AnalyticsProps = Record<string, AnalyticsScalar>;

const DEFAULT_UMAMI_SCRIPT = 'https://cloud.umami.is/script.js';

const ALLOWED_PROP_KEYS = new Set([
  'offer_id',
  'category',
  'duration',
  'quantity',
  'method',
  'item_count',
  'source',
  'mode',
  'faq_id',
]);

const modeValues = ['selection', 'budget', 'need', 'promos'];
const faqIds = PUBLIC_FAQ.map(({ id }) => id);
const interactionProps = new Map<string, [string, string[]]>([
  ['click_hero_featured', ['offer_id', ['netflix', 'spotify', 'chatgpt', 'canva']]],
  ['select_mobile_mode', ['mode', modeValues]],
  ['open_renewal_modal', ['source', ['mobile_bar']]],
  ['expand_faq', ['faq_id', faqIds]],
]);

function eventProps(event: unknown, data?: Record<string, unknown>): AnalyticsProps | null {
  const rule = typeof event === 'string' && interactionProps.get(event);
  if (!rule) return sanitizeAnalyticsProps(data);
  const [key, allowed] = rule;
  const value = data?.[key];
  return typeof value === 'string' && allowed.includes(value) ? { [key]: value } : null;
}

export function isSafeHttpsUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function isLocalPreviewHost(hostname: string | undefined): boolean {
  if (!hostname) return false;
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '0.0.0.0' ||
    normalized === '::1' ||
    normalized.endsWith('.local')
  );
}

export function isPrivateRoute(pathname: string, search = '', hash = ''): boolean {
  if (pathname.startsWith('/manager') || /^#identite(?:$|[?&/])/i.test(hash)) return true;
  const params = new URLSearchParams(search);
  return params.getAll('identite').includes('1') || params.getAll('paiement').includes('1');
}

export function resolveAnalyticsConfig(
  env: AnalyticsEnv,
  context?: { hostname?: string; pathname?: string; search?: string; hash?: string }
): AnalyticsConfig {
  const flag = env.VITE_UMAMI_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off') {
    return {
      provider: 'none',
      enabled: false,
      scriptUrl: null,
      websiteId: null,
      disabledReason: 'explicitly_disabled',
    };
  }

  if (context?.pathname && isPrivateRoute(context.pathname, context.search, context.hash)) {
    return {
      provider: 'none',
      enabled: false,
      scriptUrl: null,
      websiteId: null,
      disabledReason: 'private_route',
    };
  }

  if (context?.hostname && isLocalPreviewHost(context.hostname)) {
    return {
      provider: 'none',
      enabled: false,
      scriptUrl: null,
      websiteId: null,
      disabledReason: 'local_host',
    };
  }

  if (context?.hostname && context.hostname !== 'jcservic.vercel.app') return { provider: 'none', enabled: false, scriptUrl: null, websiteId: null, disabledReason: 'non_production' };
  const umamiId = env.VITE_UMAMI_WEBSITE_ID?.trim() ?? '';
  if (umamiId && flag !== 'true') return { provider: 'none', enabled: false, scriptUrl: null, websiteId: null, disabledReason: 'explicitly_disabled' };
  if (umamiId && /^[a-zA-Z0-9_-]{8,128}$/.test(umamiId)) {
    const requested = isSafeHttpsUrl(env.VITE_UMAMI_SCRIPT_URL);
    const scriptUrl = requested === DEFAULT_UMAMI_SCRIPT ? requested : DEFAULT_UMAMI_SCRIPT;
    return {
      provider: 'umami',
      enabled: true,
      scriptUrl,
      websiteId: umamiId,
    };
  }

  return {
    provider: 'none',
    enabled: false,
    scriptUrl: null,
    websiteId: null,
    disabledReason: 'missing_id',
  };
}

/**
 * Strips any key outside the strict non-PII allowlist so names, phone numbers,
 * emails, payment tokens, receipts, or transfer references can never leak to analytics.
 */
export function sanitizeAnalyticsProps(
  raw?: Record<string, unknown>
): AnalyticsProps {
  if (!raw || typeof raw !== 'object') return {};
  const clean: AnalyticsProps = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ALLOWED_PROP_KEYS.has(key)) continue;
    if (key === 'mode' && (typeof value !== 'string' || !modeValues.includes(value))) continue;
    if (key === 'faq_id' && (typeof value !== 'string' || !faqIds.includes(value))) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim().slice(0, 64);
      if (!trimmed || /[@?&#:/]|(?:\d[ .-]?){8}/.test(trimmed)) continue;
      if (key !== 'duration' && !/^[a-z0-9_-]+$/i.test(trimmed)) continue;
      clean[key] = trimmed;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = Math.round(value);
    } else if (typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

// Never forward a payment token, search query or referring URL to the tracker.
export function publicStorePayload(
  type: string, payload: Record<string, unknown>,
  location: Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>,
) {
  if (type !== 'event' || location.hostname !== 'jcservic.vercel.app' ||
      isPrivateRoute(location.pathname, location.search, location.hash)) return false;
  const safe = { ...payload, url: location.pathname, referrer: '', title: 'JC Store' };
  if (payload.data !== undefined || interactionProps.has(String(payload.name))) {
    const data = eventProps(payload.name, payload.data as Record<string, unknown>);
    return data ? { ...safe, data } : false;
  }
  return safe;
}

type AnalyticsWindow = {
  jcBeforeSend?: (type: string, payload: Record<string, unknown>) => unknown;
  umami?: { track?: (event: string, data?: AnalyticsProps) => void };
};

let initialized = false;
const recentEvents = new Map<string, number>();
const DEDUPE_WINDOW_MS = 1200;

export function resetAnalyticsDedupe(): void {
  recentEvents.clear();
}

export function initStoreAnalytics(env?: AnalyticsEnv): AnalyticsConfig {
  const runtimeEnv: AnalyticsEnv =
    env ?? ((import.meta as unknown as { env?: AnalyticsEnv }).env ?? {});
  const context =
    typeof window !== 'undefined'
      ? {
          hostname: window.location.hostname,
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
        }
      : undefined;
  const config = resolveAnalyticsConfig(runtimeEnv, context);

  if (
    initialized ||
    !config.enabled ||
    config.provider === 'none' ||
    !config.scriptUrl ||
    typeof document === 'undefined' ||
    typeof window === 'undefined'
  ) {
    return config;
  }

  if (document.querySelector('script[data-jc-analytics]')) {
    initialized = true;
    return config;
  }

  const script = document.createElement('script');
  script.defer = true;
  script.src = config.scriptUrl;
  script.setAttribute('data-jc-analytics', config.provider);
  (window as AnalyticsWindow).jcBeforeSend = (type, payload) =>
    publicStorePayload(type, payload, window.location);
  script.setAttribute('data-before-send', 'jcBeforeSend');
  script.setAttribute('data-auto-track', 'true');
  script.setAttribute('data-domains', 'jcservic.vercel.app');
  script.setAttribute('data-exclude-search', 'true');
  script.setAttribute('data-exclude-hash', 'true');
  if (config.provider === 'umami' && config.websiteId) {
    script.setAttribute('data-website-id', config.websiteId);
  }

  document.head.appendChild(script);
  initialized = true;
  return config;
}

export function trackStoreEvent(
  event: StoreAnalyticsEvent,
  rawProps?: Record<string, unknown>,
  win?: AnalyticsWindow,
  nowMs = Date.now()
): boolean {
  const target: AnalyticsWindow | undefined =
    win ?? (typeof window !== 'undefined' ? (window as unknown as AnalyticsWindow) : undefined);
  if (!target) return false;
  if (!win && (window.location.hostname !== 'jcservic.vercel.app' || isPrivateRoute(window.location.pathname, window.location.search, window.location.hash))) return false;

  const props = eventProps(event, rawProps);
  if (!props) return false;
  for (const [key, at] of recentEvents) if (nowMs - at >= DEDUPE_WINDOW_MS) recentEvents.delete(key);
  const signature = `${event}:${JSON.stringify(props)}`;
  const previous = recentEvents.get(signature);
  if (!interactionProps.has(event) && previous !== undefined && nowMs - previous < DEDUPE_WINDOW_MS) {
    return false;
  }

  let dispatched = false;
  try {
    if (typeof target.umami?.track === 'function') {
      void Promise.resolve(target.umami.track(event, props)).catch(() => {});
      recentEvents.set(signature, nowMs);
      dispatched = true;
    }
  } catch {
    // Analytics must never interrupt shopping or checkout flows.
  }

  return dispatched;
}
