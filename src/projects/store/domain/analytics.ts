export type StoreAnalyticsEvent =
  | 'view_catalogue'
  | 'view_offer'
  | 'select_plan'
  | 'add_to_cart'
  | 'start_direct_payment'
  | 'open_whatsapp_order'
  | 'open_whatsapp_contact'
  | 'submit_payment_proof';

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
]);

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

export function isPrivateRoute(pathname: string, search = ''): boolean {
  if (pathname.startsWith('/manager')) return true;
  const params = new URLSearchParams(search);
  return params.get('identite') === '1' || params.get('paiement') === '1';
}

export function resolveAnalyticsConfig(
  env: AnalyticsEnv,
  context?: { hostname?: string; pathname?: string; search?: string }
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

  if (context?.pathname && isPrivateRoute(context.pathname, context.search)) {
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
    if (typeof value === 'string') {
      const trimmed = value.trim().slice(0, 64);
      if (trimmed) clean[key] = trimmed;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = Math.round(value);
    } else if (typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

type AnalyticsWindow = {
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
  if (!win && (window.location.hostname !== 'jcservic.vercel.app' || isPrivateRoute(window.location.pathname, window.location.search) || window.location.hash === '#identite')) return false;

  const props = sanitizeAnalyticsProps(rawProps);
  for (const [key, at] of recentEvents) if (nowMs - at >= DEDUPE_WINDOW_MS) recentEvents.delete(key);
  const signature = `${event}:${JSON.stringify(props)}`;
  const previous = recentEvents.get(signature);
  if (previous !== undefined && nowMs - previous < DEDUPE_WINDOW_MS) {
    return false;
  }

  let dispatched = false;
  try {
    if (typeof target.umami?.track === 'function') {
      target.umami.track(event, props);
      recentEvents.set(signature, nowMs);
      dispatched = true;
    }
  } catch {
    // Analytics must never interrupt shopping or checkout flows.
  }

  return dispatched;
}
