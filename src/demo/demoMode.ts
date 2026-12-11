import type {StaffRole} from '../projects/manager/domain/dashboard';

export const DEMO_MODE_KEY = 'jc-demo-mode-v1';
export const DEMO_ROLE_KEY = 'jc-demo-role-v1';
export const DEMO_STATE_KEY = 'jc-demo-db-v1';
export const DEMO_LOCAL_KEY = 'jc-demo-local-v1';
export const DEMO_AUTH_KEY = 'jc-demo-auth-v1';

export type DemoAccessScreen = 'workspace' | 'login' | 'recovery' | 'invite' | 'denied' | 'unconfigured';

export const DEMO_PAYMENT_TOKENS = {
  pending: '1111111111111111111111111111111111111111111111111111111111111111',
  submitted: '2222222222222222222222222222222222222222222222222222222222222222',
  verified: '3333333333333333333333333333333333333333333333333333333333333333',
} as const;

const hasWindow = () => typeof window !== 'undefined';

function readSession(key: string): string | null {
  try {
    return hasWindow() ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string | null): void {
  try {
    if (!hasWindow()) return;
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function isDemoAllowed(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env !== undefined) {
      return import.meta.env.VITE_DEMO_MODE === 'true';
    }
  } catch {
    // Fallback for non-Vite runtimes (Node unit tests)
  }
  return typeof process !== 'undefined' && process.env?.VITE_DEMO_MODE === 'true';
}

export function isDemoBarVisible(): boolean {
  return isDemoAllowed();
}

export function isSupabaseConfigured(): boolean {
  try {
    const env = (import.meta as {env?: Record<string, string | undefined>}).env;
    return Boolean(env?.VITE_SUPABASE_URL || env?.VITE_SUPABASE_PUBLISHABLE_KEY);
  } catch {
    return false;
  }
}

export function isDevPreview(): boolean {
  try {
    return Boolean((import.meta as {env?: {DEV?: boolean}}).env?.DEV);
  } catch {
    return false;
  }
}

export function syncDemoFromUrl(search?: string): boolean {
  if (!isDemoAllowed()) return false;
  const query = search ?? (hasWindow() ? window.location.search : '');
  const params = new URLSearchParams(query);
  const demo = params.get('demo');
  if (demo === '1' || demo === 'true') {
    writeSession(DEMO_MODE_KEY, '1');
  } else if (demo === '0' || demo === 'false') {
    writeSession(DEMO_MODE_KEY, '0');
  }
  const role = params.get('demo_role');
  if (role === 'owner' || role === 'operator') {
    writeSession(DEMO_ROLE_KEY, role);
  }
  return isDemoMode();
}

export function isDemoMode(): boolean {
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_ISOLATED === 'true') return true;
  if (!isDemoAllowed()) return false;
  const stored = readSession(DEMO_MODE_KEY);
  if (stored === '0') return false;
  if (stored === '1') return true;
  return true;
}

export function setDemoMode(enabled: boolean): void {
  if (!isDemoAllowed()) return;
  writeSession(DEMO_MODE_KEY, enabled ? '1' : '0');
  if (enabled && readSession(DEMO_AUTH_KEY) === null) {
    writeSession(DEMO_AUTH_KEY, 'signed_in');
  }
}

export function getDemoRole(): StaffRole {
  if (!isDemoAllowed()) return 'owner';
  return readSession(DEMO_ROLE_KEY) === 'operator' ? 'operator' : 'owner';
}

export function setDemoRole(role: StaffRole): void {
  if (!isDemoAllowed()) return;
  writeSession(DEMO_ROLE_KEY, role);
}

export function getDemoAuthState(): 'signed_in' | 'signed_out' | 'denied' {
  if (!isDemoAllowed()) return 'signed_out';
  const value = readSession(DEMO_AUTH_KEY);
  if (value === 'signed_out' || value === 'denied') return value;
  return 'signed_in';
}

export function setDemoAuthState(state: 'signed_in' | 'signed_out' | 'denied'): void {
  if (!isDemoAllowed()) return;
  writeSession(DEMO_AUTH_KEY, state);
}

export function getDemoAccessScreen(search?: string): DemoAccessScreen {
  if (!isDemoMode()) return 'workspace';
  const query = search ?? (hasWindow() ? window.location.search : '');
  const screen = new URLSearchParams(query).get('demo_screen');
  if (
    screen === 'login' ||
    screen === 'recovery' ||
    screen === 'invite' ||
    screen === 'denied' ||
    screen === 'unconfigured'
  ) {
    return screen;
  }
  return 'workspace';
}

export function isDemoV2Enabled(
  flag: 'VITE_MANAGER_V2' | 'VITE_MANAGER_V2_DASHBOARD' | 'VITE_MANAGER_V2_FINANCE' | 'VITE_MANAGER_V2_MIGRATION',
): boolean {
  if (isDemoMode()) return true;
  try {
    return (import.meta as {env?: Record<string, string | undefined>}).env?.[flag] === 'true';
  } catch {
    return false;
  }
}

export function clearDemoState(): void {
  writeSession(DEMO_STATE_KEY, null);
  writeSession(DEMO_LOCAL_KEY, null);
  if (isDemoAllowed()) {
    writeSession(DEMO_AUTH_KEY, 'signed_in');
  } else {
    writeSession(DEMO_AUTH_KEY, null);
  }
  writeSession('jc-checkout-resume-v1', null);
  writeSession('jc-checkout-last-confirmed-v1', null);
}
