import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLocalPreviewHost,
  isPrivateRoute,
  isSafeHttpsUrl,
  resetAnalyticsDedupe,
  resolveAnalyticsConfig,
  sanitizeAnalyticsProps,
  trackStoreEvent,
} from '../src/projects/store/domain/analytics.ts';

test('resolveAnalyticsConfig defaults to disabled when no provider is configured or explicitly turned off', () => {
  const cfg = resolveAnalyticsConfig({});
  assert.equal(cfg.provider, 'none');
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.scriptUrl, null);
  assert.equal(cfg.disabledReason, 'missing_id');

  const disabled = resolveAnalyticsConfig({
    VITE_UMAMI_ENABLED: 'false',
    VITE_UMAMI_WEBSITE_ID: '12345678-abcd-efgh-ijkl',
  });
  assert.equal(disabled.provider, 'none');
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.disabledReason, 'explicitly_disabled');
});

test('resolveAnalyticsConfig isolates localhost/test environments and private Manager/Identity routes', () => {
  assert.equal(isLocalPreviewHost('localhost'), true);
  assert.equal(isLocalPreviewHost('127.0.0.1'), true);
  assert.equal(isLocalPreviewHost('jcservic.vercel.app'), false);
  assert.equal(isPrivateRoute('/manager/'), true);
  assert.equal(isPrivateRoute('/', '?identite=1'), true);
  assert.equal(isPrivateRoute('/', ''), false);

  const localCfg = resolveAnalyticsConfig(
    { VITE_UMAMI_WEBSITE_ID: '12345678-abcd-efgh-ijkl' },
    { hostname: 'localhost', pathname: '/' }
  );
  assert.equal(localCfg.enabled, false);
  assert.equal(localCfg.disabledReason, 'local_host');

  const managerCfg = resolveAnalyticsConfig(
    { VITE_UMAMI_ENABLED: 'true', VITE_UMAMI_WEBSITE_ID: '12345678-abcd-efgh-ijkl' },
    { hostname: 'jcservic.vercel.app', pathname: '/manager/' }
  );
  assert.equal(managerCfg.enabled, false);
  assert.equal(managerCfg.disabledReason, 'private_route');
});

test('resolveAnalyticsConfig configures Umami and rejects non-HTTPS script URLs', () => {
  const cfg = resolveAnalyticsConfig(
    {
      VITE_UMAMI_ENABLED: 'true',
      VITE_UMAMI_WEBSITE_ID: '12345678-abcd-efgh-ijkl',
      VITE_UMAMI_SCRIPT_URL: 'http://insecure.example.com/script.js',
    },
    { hostname: 'jcservic.vercel.app', pathname: '/' }
  );
  assert.equal(cfg.provider, 'umami');
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.websiteId, '12345678-abcd-efgh-ijkl');
  assert.equal(cfg.scriptUrl, 'https://cloud.umami.is/script.js');

  const custom = resolveAnalyticsConfig(
    {
      VITE_UMAMI_ENABLED: 'true',
      VITE_UMAMI_WEBSITE_ID: '12345678-abcd-efgh-ijkl',
      VITE_UMAMI_SCRIPT_URL: 'https://analytics.jcservices.bf/script.js',
    },
    { hostname: 'jcservic.vercel.app', pathname: '/' }
  );
  assert.equal(custom.scriptUrl, 'https://cloud.umami.is/script.js');
  assert.equal(isSafeHttpsUrl('javascript:alert(1)'), null);
});

test('sanitizeAnalyticsProps strictly strips PII keys and keeps only safe scalar fields', () => {
  const safe = sanitizeAnalyticsProps({
    offer_id: 'chatgpt-plus',
    category: 'ia',
    duration: '1 mois',
    quantity: 2,
    method: 'wave',
    item_count: 3,
    source: 'faq',
    name: 'Aminata Ouédraogo',
    phone: '+22670000000',
    email: 'client@example.com',
    reference: 'OM-998877',
    token: 'secret-token',
    password: 'hidden',
  });

  assert.deepEqual(safe, {
    offer_id: 'chatgpt-plus',
    category: 'ia',
    duration: '1 mois',
    quantity: 2,
    method: 'wave',
    item_count: 3,
    source: 'faq',
  });
});

test('trackStoreEvent dispatches sanitized events, prevents rapid double counting, and safely no-ops when Umami is unavailable', () => {
  resetAnalyticsDedupe();
  assert.equal(trackStoreEvent('view_offer', { offer_id: 'netflix' }, {}, 1000), false);

  const calls = [];
  const win = {
    umami: {
      track: (event, data) => calls.push({ event, data }),
    },
  };

  assert.equal(
    trackStoreEvent(
      'add_to_cart',
      { offer_id: 'chatgpt-plus', duration: '1 mois', phone: '+22670000000' },
      win,
      2000
    ),
    true
  );
  // Rapid duplicate within dedupe window is suppressed
  assert.equal(
    trackStoreEvent(
      'add_to_cart',
      { offer_id: 'chatgpt-plus', duration: '1 mois' },
      win,
      2500
    ),
    false
  );
  // After dedupe window, legitimate repeat fires normally
  assert.equal(
    trackStoreEvent(
      'add_to_cart',
      { offer_id: 'chatgpt-plus', duration: '1 mois' },
      win,
      4000
    ),
    true
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    event: 'add_to_cart',
    data: { offer_id: 'chatgpt-plus', duration: '1 mois' },
  });
});

test('production only, even when enabled: private payment and previews never load tracking',()=>{
const env={VITE_UMAMI_ENABLED:'true',VITE_UMAMI_WEBSITE_ID:'12345678-abcd-efgh-ijkl'};
for(const hostname of ['localhost','preview.vercel.app','example.test']) assert.equal(resolveAnalyticsConfig(env,{hostname,pathname:'/'}).enabled,false);
assert.equal(resolveAnalyticsConfig(env,{hostname:'jcservic.vercel.app',pathname:'/',search:'?paiement=1'}).enabled,false);
assert.equal(resolveAnalyticsConfig({VITE_UMAMI_WEBSITE_ID:env.VITE_UMAMI_WEBSITE_ID},{hostname:'jcservic.vercel.app',pathname:'/'}).enabled,false);
});

import { publicStorePayload } from '../src/projects/store/domain/analytics.ts';

test('the last check before dispatch removes the complete URL, title, private fields and referrer', () => {
  const location = {hostname:'jcservic.vercel.app', pathname:'/', search:'?offre=test', hash:'#catalogue'};
  const payload = {url:'/?offre=test#catalogue', title:'not public', referrer:'https://wa.me/example',
    name:'open_whatsapp_contact', data:{source:'mobile_bar', phone:'000000000', message:'not public'}};
  assert.deepEqual(publicStorePayload('event',payload,location),{
    url:'/', title:'JC Store', referrer:'', name:'open_whatsapp_contact', data:{source:'mobile_bar'}});
  for (const patch of [{hostname:'preview.vercel.app'}, {pathname:'/manager/'},
    {search:'?paiement=1'}, {search:'?paiement=0&paiement=1'}, {hash:'#identite'}]) {
    assert.equal(publicStorePayload('event', payload, {...location,...patch}), false);
  }
  assert.equal(publicStorePayload('identify', payload, location), false);
  assert.equal(resolveAnalyticsConfig({VITE_UMAMI_ENABLED:'true', VITE_UMAMI_WEBSITE_ID:'12345678'},
    {...location,hash:'#identite'}).enabled,false);
});

test('V5.5 — seules les propriétés prévues sont envoyées, y compris lors de deux ouvertures rapides', () => {
  const calls = [];
  const win = { umami: { track: (event, data) => calls.push({event, data}) } };
  for (const [event, key, value] of [
    ['click_hero_featured', 'offer_id', 'canva'],
    ['select_mobile_mode', 'mode', 'promos'],
    ['open_renewal_modal', 'source', 'mobile_bar'],
    ['expand_faq', 'faq_id', 'faq-7'],
  ]) {
    for (const invalid of ['unknown', 'faq-2', 42, true, undefined]) {
      assert.equal(trackStoreEvent(event, {[key]:invalid}, win, 100), false);
    }
    for (const time of [100, 200]) {
      assert.equal(trackStoreEvent(event, {category:'private', name:'client', [key]:value}, win, time), true);
      assert.deepEqual(calls.at(-1), {event, data:{[key]:value}});
    }
  }
  assert.equal(calls.length, 8);
  assert.deepEqual(sanitizeAnalyticsProps({mode:'custom',faq_id:'faq-4'}), {});
});
