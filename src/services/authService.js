import { getSupabaseClient } from './supabaseClient.js';

export const DESKTOP_AUTH_REDIRECT_URL = 'emudesk://auth/callback';
export const HOSTED_AUTH_REDIRECT_URL = 'https://emudesk.pages.dev/auth/callback';

export function getAuthRedirectUrl() {
  if (typeof window !== 'undefined') {
    if (window.androidDesk?.consumePendingAuthCallback) {
      return HOSTED_AUTH_REDIRECT_URL;
    }
    if (window.location?.origin && window.location.origin.startsWith('http')) {
      return `${window.location.origin}/auth/callback`;
    }
  }
  return HOSTED_AUTH_REDIRECT_URL;
}

export function normalizeAuthError(err, fallback = 'Authentication failed.') {
  const msg = String(err?.message || '').trim();
  const lower = msg.toLowerCase();
  if (!msg) return fallback;
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('fetch failed')) {
    return 'Network error: unable to reach authentication server. Check your internet connection.';
  }
  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please verify your email address before signing in. You can resend the verification email below.';
  }
  if (lower.includes('otp_expired') || lower.includes('expired') || lower.includes('invalid flow state')) {
    return 'This verification or recovery link has expired or was already used. Please request a new one.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many requests. Please wait a moment before trying again.';
  }
  return msg;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim().toLowerCase());
}

export async function registerWithEmail({ email, password, displayName = '', emailRedirectTo = getAuthRedirectUrl() } = {}) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');

  const normalized = String(email || '').trim().toLowerCase();
  if (!isValidEmail(normalized)) throw new Error('Please enter a valid email address.');
  if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');

  const { data, error } = await client.auth.signUp({
    email: normalized,
    password,
    options: {
      emailRedirectTo,
      data: {
        display_name: String(displayName || '').trim().slice(0, 60) || undefined,
      },
    },
  });

  if (error) throw new Error(normalizeAuthError(error, 'Could not create account.'));
  // Supabase returns identities = [] for existing confirmed email when signup enumeration protection is on
  if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
    throw new Error('An account with this email already exists. Please sign in instead.');
  }

  return {
    user: data?.user || null,
    session: data?.session || null,
    needsEmailVerification: Boolean(data?.user && !data?.session),
  };
}

export async function loginWithEmail({ email, password } = {}) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');

  const normalized = String(email || '').trim().toLowerCase();
  if (!isValidEmail(normalized)) throw new Error('Please enter a valid email address.');
  if (!password) throw new Error('Please enter your password.');

  const { data, error } = await client.auth.signInWithPassword({ email: normalized, password });
  if (error) throw new Error(normalizeAuthError(error, 'Invalid email or password.'));

  return {
    user: data?.user || null,
    session: data?.session || null,
  };
}

export async function resendVerificationEmail(email, emailRedirectTo = getAuthRedirectUrl()) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');

  const normalized = String(email || '').trim().toLowerCase();
  if (!isValidEmail(normalized)) throw new Error('Please enter a valid email address.');

  const { error } = await client.auth.resend({
    type: 'signup',
    email: normalized,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });
  if (error) throw new Error(normalizeAuthError(error, 'Could not resend verification email.'));
  return { ok: true };
}

export async function requestPasswordReset(email, redirectTo = getAuthRedirectUrl()) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');

  const normalized = String(email || '').trim().toLowerCase();
  if (!isValidEmail(normalized)) throw new Error('Please enter a valid email address.');

  const { error } = await client.auth.resetPasswordForEmail(
    normalized,
    redirectTo ? { redirectTo } : undefined
  );
  if (error) throw new Error(normalizeAuthError(error, 'Could not send password reset email.'));
  return { ok: true };
}

export async function updatePassword(newPassword) {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');
  if (String(newPassword || '').length < 8) throw new Error('New password must be at least 8 characters.');

  const { data, error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new Error(normalizeAuthError(error, 'Could not update password.'));
  return { user: data?.user || null };
}

export async function logout() {
  const client = getSupabaseClient();
  if (!client) return { ok: true };
  const { error } = await client.auth.signOut();
  if (error) throw new Error(normalizeAuthError(error, 'Sign out failed.'));
  return { ok: true };
}

export async function getCurrentSession() {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data?.session || null;
}

export function subscribeAuthState(callback) {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session || null);
  });
  return () => data?.subscription?.unsubscribe();
}

export function parseAuthCallbackUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, error: 'Empty authentication callback URL.' };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    const allowedProtocol =
      parsed.protocol === 'emudesk:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:';
    if (!allowedProtocol) {
      return { valid: false, error: 'Unsupported callback protocol.' };
    }
    if (parsed.protocol === 'emudesk:' && parsed.hostname !== 'auth') {
      return { valid: false, error: 'Invalid desktop callback host.' };
    }

    const query = parsed.searchParams;
    const hash = new URLSearchParams(parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash);

    const error = query.get('error') || hash.get('error') || '';
    const errorCode = query.get('error_code') || hash.get('error_code') || '';
    const errorDescription = query.get('error_description') || hash.get('error_description') || '';
    const code = query.get('code') || '';
    const tokenHash = query.get('token_hash') || hash.get('token_hash') || '';
    const type = query.get('type') || hash.get('type') || '';
    const accessToken = hash.get('access_token') || '';
    const refreshToken = hash.get('refresh_token') || '';

    return {
      valid: true,
      error,
      errorCode,
      errorDescription,
      code,
      tokenHash,
      type,
      accessToken,
      refreshToken,
    };
  } catch {
    return { valid: false, error: 'Malformed authentication callback URL.' };
  }
}

export async function handleAuthCallbackUrl(rawUrl) {
  const parsed = parseAuthCallbackUrl(rawUrl);
  if (!parsed.valid) {
    throw new Error(parsed.error || 'Invalid authentication callback.');
  }

  if (parsed.error || parsed.errorCode) {
    const detail = parsed.errorDescription || parsed.errorCode || parsed.error;
    throw new Error(normalizeAuthError({ message: detail }, 'Authentication callback failed.'));
  }

  const hasCode = Boolean(parsed.code);
  const hasOtp = Boolean(parsed.tokenHash && parsed.type);
  const hasTokens = Boolean(parsed.accessToken && parsed.refreshToken);
  if (!hasCode && !hasOtp && !hasTokens) {
    throw new Error('Authentication callback is missing a verification code or token.');
  }

  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase authentication is not configured.');

  if (parsed.code) {
    const { data, error } = await client.auth.exchangeCodeForSession(parsed.code);
    if (error) throw new Error(normalizeAuthError(error, 'Could not verify authorization code.'));
    if (!data?.session) throw new Error('Verification did not establish an active session.');
    return { user: data.user || data.session.user, session: data.session, type: parsed.type || 'signup' };
  }

  if (parsed.tokenHash && parsed.type) {
    const { data, error } = await client.auth.verifyOtp({
      token_hash: parsed.tokenHash,
      type: parsed.type,
    });
    if (error) throw new Error(normalizeAuthError(error, 'Could not verify token.'));
    if (!data?.session) throw new Error('Verification did not establish an active session.');
    return { user: data.user || data.session.user, session: data.session, type: parsed.type };
  }

  if (parsed.accessToken && parsed.refreshToken) {
    const { data, error } = await client.auth.setSession({
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken,
    });
    if (error) throw new Error(normalizeAuthError(error, 'Could not establish verified session.'));
    if (!data?.session) throw new Error('Verification did not establish an active session.');
    return { user: data.user || data.session.user, session: data.session, type: parsed.type || 'signup' };
  }

  throw new Error('Authentication callback is missing a verification code or token.');
}
