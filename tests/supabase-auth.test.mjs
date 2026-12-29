import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

import {
  DESKTOP_AUTH_REDIRECT_URL,
  HOSTED_AUTH_REDIRECT_URL,
  getAuthRedirectUrl,
  handleAuthCallbackUrl,
  isValidEmail,
  normalizeAuthError,
  parseAuthCallbackUrl,
} from '../src/services/authService.js';

function loadDotEnv() {
  const envPath = path.resolve('.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('Electron & bundle security: no service_role key in src/ or dist/, and BrowserWindow security intact', () => {
  const mainCjs = fs.readFileSync(path.resolve('electron', 'main.cjs'), 'utf8');
  assert.match(mainCjs, /contextIsolation:\s*true/);
  assert.match(mainCjs, /nodeIntegration:\s*false/);
  assert.match(mainCjs, /sandbox:\s*true/);

  const scanFiles = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scanFiles(full);
      else if (/\.(js|jsx|mjs|html|css)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        assert.equal(/sb_secret_[A-Za-z0-9_-]{12,}/.test(content), false, `Secret key found in ${full}`);
        assert.equal(/SERVICE_ROLE/i.test(content), false, `SERVICE_ROLE found in ${full}`);
      }
    }
  };

  scanFiles(path.resolve('src'));
  scanFiles(path.resolve('dist'));
});

test('Auth helpers: email validation and friendly error normalization', () => {
  assert.equal(isValidEmail('user@example.com'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.match(normalizeAuthError(new Error('Invalid login credentials')), /Incorrect email or password/i);
  assert.match(normalizeAuthError(new Error('Failed to fetch')), /Network error/i);
  assert.match(normalizeAuthError(new Error('Email not confirmed')), /verify your email/i);
});

test('Live Supabase Auth, RLS, cross-account isolation, and Pro-upgrade prevention', async (t) => {
  const env = loadDotEnv();
  const url = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if ((!url || !key) && process.env.CI) {
    t.skip('Supabase .env credentials are not configured in CI environment');
    return;
  }
  assert.ok(url && key, '.env must define VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');

  const storageA = createMemoryStorage();
  const clientA = createClient(url, key, { auth: { storage: storageA, persistSession: true, autoRefreshToken: false } });
  const clientAnon = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1. Unauthenticated (anon) cannot access protected tables or entitlement RPC
  const anonProf = await clientAnon.from('profiles').select('*');
  assert.equal((anonProf.data || []).length, 0);
  const anonSub = await clientAnon.from('subscriptions').select('*');
  assert.equal((anonSub.data || []).length, 0);
  const anonUsage = await clientAnon.from('daily_usage').select('*');
  assert.equal((anonUsage.data || []).length, 0);
  const anonRpc = await clientAnon.rpc('get_my_entitlement');
  assert.ok(anonRpc.error);

  // 2. Incorrect password rejected
  const badLogin = await clientA.auth.signInWithPassword({
    email: 'emudesk-test-a@example.com',
    password: 'WrongPassword123!',
  });
  assert.ok(badLogin.error);

  // 3. Login User A
  const loginA = await clientA.auth.signInWithPassword({
    email: 'emudesk-test-a@example.com',
    password: 'TestUserA#2026!',
  });
  assert.equal(loginA.error, null);
  const uidA = loginA.data.user.id;
  assert.ok(uidA);

  // 4. Duplicate registration check
  const dup = await clientA.auth.signUp({
    email: 'emudesk-test-a@example.com',
    password: 'TestUserA#2026!',
  });
  if (!dup.error) {
    assert.equal(dup.data?.user?.identities?.length || 0, 0);
  }

  // 5. Login User B in separate client to get uidB and verify cross-account isolation
  const clientB = createClient(url, key, { auth: { storage: createMemoryStorage(), persistSession: true, autoRefreshToken: false } });
  const loginB = await clientB.auth.signInWithPassword({
    email: 'emudesk-test-b@example.com',
    password: 'TestUserB#2026!',
  });
  assert.equal(loginB.error, null);
  const uidB = loginB.data.user.id;
  assert.notEqual(uidA, uidB);

  // User A reads own profile, subscription, and usage
  const profA = await clientA.from('profiles').select('*').eq('id', uidA);
  assert.equal(profA.data.length, 1);
  const subA = await clientA.from('subscriptions').select('*').eq('user_id', uidA);
  assert.equal(subA.data.length, 1);
  assert.equal(subA.data[0].plan, 'free');
  const usageA = await clientA.from('daily_usage').select('*').eq('user_id', uidA);
  assert.equal(usageA.data.length, 1);
  assert.equal(usageA.data[0].active_seconds, 1200);

  // User A CANNOT read User B's profile or subscription
  const aReadsBProf = await clientA.from('profiles').select('*').eq('id', uidB);
  assert.equal((aReadsBProf.data || []).length, 0);
  const aReadsBSub = await clientA.from('subscriptions').select('*').eq('user_id', uidB);
  assert.equal((aReadsBSub.data || []).length, 0);

  // User B CANNOT read User A's profile, subscription, or daily_usage
  const bReadsAProf = await clientB.from('profiles').select('*').eq('id', uidA);
  assert.equal((bReadsAProf.data || []).length, 0);
  const bReadsAUsage = await clientB.from('daily_usage').select('*').eq('user_id', uidA);
  assert.equal((bReadsAUsage.data || []).length, 0);

  // 6. User A CANNOT grant themselves Pro or change profile ID
  const proAttempt = await clientA.from('subscriptions').update({ plan: 'pro' }).eq('user_id', uidA).select();
  assert.equal((proAttempt.data || []).length, 0);
  const entA = await clientA.rpc('get_my_entitlement');
  assert.equal(entA.error, null);
  assert.equal(entA.data[0].effective_plan, 'free');
  assert.equal(entA.data[0].daily_limit_seconds, 7200);
  assert.equal(entA.data[0].ads_enabled, true);

  const idAttempt = await clientA.from('profiles').update({ id: uidB }).eq('id', uidA);
  assert.ok(idAttempt.error);

  // User A CAN update permitted profile field (display_name)
  const updName = await clientA.from('profiles').update({ display_name: 'Test User A' }).eq('id', uidA).select().single();
  assert.equal(updName.error, null);
  assert.equal(updName.data.display_name, 'Test User A');

  // 7. Session restoration using shared storageA
  const restoredClient = createClient(url, key, { auth: { storage: storageA, persistSession: true, autoRefreshToken: false } });
  const restoredSession = await restoredClient.auth.getSession();
  assert.equal(restoredSession.data.session?.user?.id, uidA);

  // 8. Logout & account switch on clientA -> User B
  await clientA.auth.signOut();
  const afterLogout = await clientA.auth.getSession();
  assert.equal(afterLogout.data.session, null);

  const switchToB = await clientA.auth.signInWithPassword({
    email: 'emudesk-test-b@example.com',
    password: 'TestUserB#2026!',
  });
  assert.equal(switchToB.data.user.id, uidB);
  const usageAfterSwitch = await clientA.from('daily_usage').select('*');
  assert.equal((usageAfterSwitch.data || []).length, 0); // User A's 1200s row is NOT visible after switching to B

  await clientA.auth.signOut();
  await clientB.auth.signOut();
});

test('Deep link & callback parser: supports PKCE, OTP, implicit, error callbacks, and Electron protocol setup', async () => {
  assert.equal(DESKTOP_AUTH_REDIRECT_URL, 'emudesk://auth/callback');
  assert.equal(getAuthRedirectUrl(), HOSTED_AUTH_REDIRECT_URL);

  const pkce = parseAuthCallbackUrl('emudesk://auth/callback?code=abc-123&type=signup');
  assert.equal(pkce.valid, true);
  assert.equal(pkce.code, 'abc-123');
  assert.equal(pkce.type, 'signup');

  const recovery = parseAuthCallbackUrl('emudesk://auth/callback?token_hash=th_1&type=recovery');
  assert.equal(recovery.valid, true);
  assert.equal(recovery.tokenHash, 'th_1');
  assert.equal(recovery.type, 'recovery');

  const implicit = parseAuthCallbackUrl('emudesk://auth/callback#access_token=at1&refresh_token=rt1&type=signup');
  assert.equal(implicit.valid, true);
  assert.equal(implicit.accessToken, 'at1');
  assert.equal(implicit.refreshToken, 'rt1');

  const expired = parseAuthCallbackUrl('emudesk://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  assert.equal(expired.valid, true);
  assert.equal(expired.errorCode, 'otp_expired');

  assert.equal(parseAuthCallbackUrl('javascript://auth/callback').valid, false);
  assert.equal(parseAuthCallbackUrl('emudesk://evil/callback?code=1').valid, false);

  await assert.rejects(() => handleAuthCallbackUrl('emudesk://auth/callback'), /missing a verification code/i);
  await assert.rejects(
    () => handleAuthCallbackUrl('emudesk://auth/callback#error=access_denied&error_code=otp_expired'),
    /expired/i
  );

  const mainCjs = fs.readFileSync(path.resolve('electron', 'main.cjs'), 'utf8');
  assert.match(mainCjs, /setAsDefaultProtocolClient\('emudesk'/);
  assert.match(mainCjs, /requestSingleInstanceLock/);
  assert.match(mainCjs, /second-instance/);
  assert.match(mainCjs, /desk:consume-auth-callback/);

  const preloadCjs = fs.readFileSync(path.resolve('electron', 'preload.cjs'), 'utf8');
  assert.match(preloadCjs, /consumePendingAuthCallback/);
  assert.match(preloadCjs, /onAuthCallback/);

  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.equal(pkg.build.protocols[0].schemes[0], 'emudesk');
});
