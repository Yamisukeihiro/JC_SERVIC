import {beforeEach, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_AUTH_KEY,
  DEMO_MODE_KEY,
  DEMO_ROLE_KEY,
  getDemoAccessScreen,
  getDemoAuthState,
  getDemoRole,
  isDemoAllowed,
  isDemoBarVisible,
  isDemoMode,
  isDemoV2Enabled,
  setDemoAuthState,
  setDemoMode,
  setDemoRole,
  syncDemoFromUrl,
} from '../src/demo/demoMode.ts';

function installMemoryWindow(search = '') {
  const store = new Map();
  const storage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  globalThis.window = {
    location: {search, pathname: '/', hash: '', origin: 'http://127.0.0.1:4173'},
    sessionStorage: storage,
    localStorage: storage,
  };
}

describe('Mode démonstration : sécurité et verrouillage VITE_DEMO_MODE', () => {
  beforeEach(() => {
    delete process.env.VITE_DEMO_MODE;
    installMemoryWindow('');
  });

  it('refuse toute activation par URL, sessionStorage ou API sans VITE_DEMO_MODE=true', () => {
    for (const flag of [undefined, '', 'false', '0', '1', 'TRUE', 'yes']) {
      if (flag === undefined) delete process.env.VITE_DEMO_MODE;
      else process.env.VITE_DEMO_MODE = flag;

      installMemoryWindow('?demo=1&demo_role=operator&demo_screen=login');
      assert.equal(isDemoAllowed(), false);
      assert.equal(isDemoBarVisible(), false);
      assert.equal(isDemoMode(), false);
      assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);
      assert.equal(getDemoAccessScreen('?demo_screen=login'), 'workspace');
      assert.equal(getDemoAuthState(), 'signed_out');

      // Paramètres URL ignorés sans rien écrire en session
      assert.equal(syncDemoFromUrl('?demo=1&demo_role=operator&demo_screen=invite'), false);
      assert.equal(globalThis.window.sessionStorage.getItem(DEMO_MODE_KEY), null);
      assert.equal(globalThis.window.sessionStorage.getItem(DEMO_ROLE_KEY), null);
      assert.equal(isDemoMode(), false);

      // Injection directe en sessionStorage strictement ignorée
      globalThis.window.sessionStorage.setItem(DEMO_MODE_KEY, '1');
      globalThis.window.sessionStorage.setItem(DEMO_ROLE_KEY, 'operator');
      globalThis.window.sessionStorage.setItem(DEMO_AUTH_KEY, 'signed_in');
      assert.equal(isDemoMode(), false);
      assert.equal(isDemoBarVisible(), false);
      assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);
      assert.equal(getDemoAccessScreen('?demo_screen=denied'), 'workspace');
      assert.equal(getDemoRole(), 'owner');
      assert.equal(getDemoAuthState(), 'signed_out');

      // Appels programmatiques bloqués
      setDemoMode(true);
      setDemoRole('operator');
      setDemoAuthState('signed_in');
      assert.equal(isDemoMode(), false);
    }
  });

  it('autorise le mode démonstration et la barre de prévisualisation uniquement avec VITE_DEMO_MODE=true', () => {
    process.env.VITE_DEMO_MODE = 'true';
    installMemoryWindow('');

    assert.equal(isDemoAllowed(), true);
    assert.equal(isDemoBarVisible(), true);
    assert.equal(isDemoMode(), true);
    assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), true);

    assert.equal(syncDemoFromUrl('?demo=0'), false);
    assert.equal(isDemoMode(), false);
    assert.equal(isDemoV2Enabled('VITE_MANAGER_V2'), false);

    assert.equal(syncDemoFromUrl('?demo=1&demo_role=operator'), true);
    assert.equal(isDemoMode(), true);
    assert.equal(getDemoRole(), 'operator');
    assert.equal(getDemoAccessScreen('?demo_screen=login'), 'login');
  });
});
