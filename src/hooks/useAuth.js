import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getCurrentSession,
  handleAuthCallbackUrl,
  loginWithEmail,
  logout as authLogout,
  registerWithEmail,
  requestPasswordReset,
  resendVerificationEmail,
  subscribeAuthState,
  updatePassword,
} from '../services/authService.js';
import { getMyProfile } from '../services/profileService.js';
import { DEFAULT_FREE_ENTITLEMENT, getMyEntitlement } from '../services/subscriptionService.js';
import { getSupabaseClient, isSupabaseConfigured } from '../services/supabaseClient.js';

export function useAuth() {
  const [authLoaded, setAuthLoaded] = useState(false);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [entitlement, setEntitlement] = useState(() => ({ ...DEFAULT_FREE_ENTITLEMENT }));
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const lastUserIdRef = useRef(null);

  const loadAccountContext = useCallback(async (nextSession) => {
    const uid = nextSession?.user?.id || null;
    if (!uid) {
      lastUserIdRef.current = null;
      setProfile(null);
      setEntitlement({ ...DEFAULT_FREE_ENTITLEMENT });
      return;
    }

    // Clear previous user's state immediately on account switch
    if (lastUserIdRef.current && lastUserIdRef.current !== uid) {
      setProfile(null);
      setEntitlement({ ...DEFAULT_FREE_ENTITLEMENT });
    }
    lastUserIdRef.current = uid;

    try {
      const [prof, ent] = await Promise.all([
        getMyProfile(uid).catch(() => null),
        getMyEntitlement().catch(() => ({ ...DEFAULT_FREE_ENTITLEMENT })),
      ]);
      // Guard against stale async resolution if user switched again
      if (lastUserIdRef.current === uid) {
        setProfile(prof);
        setEntitlement(ent || { ...DEFAULT_FREE_ENTITLEMENT });
      }
    } catch {
      if (lastUserIdRef.current === uid) {
        setEntitlement({ ...DEFAULT_FREE_ENTITLEMENT });
      }
    }
  }, []);

  const processAuthCallback = useCallback(async (rawUrl) => {
    if (!rawUrl || !isSupabaseConfigured()) return;
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const res = await handleAuthCallbackUrl(rawUrl);
      setPendingVerificationEmail('');
      setSession(res.session);
      await loadAccountContext(res.session);
      if (res.type === 'recovery') {
        setPasswordRecoveryMode(true);
        setAuthNotice('Email verified for password recovery. Please set your new password.');
      } else {
        setPasswordRecoveryMode(false);
        setAuthNotice('Email verified! You are now signed in.');
      }
    } catch (err) {
      setAuthError(err?.message || 'Invalid or expired verification link.');
    } finally {
      setAuthBusy(false);
      setAuthLoaded(true);
    }
  }, [loadAccountContext]);

  useEffect(() => {
    let active = true;

    const init = async () => {
      if (!isSupabaseConfigured()) {
        if (active) setAuthLoaded(true);
        return;
      }
      try {
        const pendingUrl = await window.androidDesk?.consumePendingAuthCallback?.();
        if (pendingUrl && active) {
          await processAuthCallback(pendingUrl);
          return;
        }
        const current = await getCurrentSession();
        if (!active) return;
        setSession(current);
        await loadAccountContext(current);
      } finally {
        if (active) setAuthLoaded(true);
      }
    };

    init();

    const unsubscribe = subscribeAuthState(async (event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecoveryMode(false);
      }
      setSession(nextSession);
      await loadAccountContext(nextSession);
      setAuthLoaded(true);
    });

    const unsubscribeDeepLink = window.androidDesk?.onAuthCallback
      ? window.androidDesk.onAuthCallback((url) => {
          if (active) processAuthCallback(url);
        })
      : () => {};

    return () => {
      active = false;
      unsubscribe();
      unsubscribeDeepLink();
    };
  }, [loadAccountContext, processAuthCallback]);

  const register = useCallback(async ({ email, password, displayName }) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const res = await registerWithEmail({ email, password, displayName });
      if (res.needsEmailVerification) {
        setPendingVerificationEmail(String(email).trim().toLowerCase());
        setAuthNotice('Account created! Please check your email and click the verification link before signing in.');
      } else {
        setPendingVerificationEmail('');
      }
      return res;
    } catch (err) {
      setAuthError(err?.message || 'Could not create account.');
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const login = useCallback(async ({ email, password }) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const res = await loginWithEmail({ email, password });
      setPendingVerificationEmail('');
      if (res?.session) {
        setSession(res.session);
        await loadAccountContext(res.session);
      }
      return res;
    } catch (err) {
      const msg = err?.message || 'Sign in failed.';
      if (msg.toLowerCase().includes('verify your email')) {
        setPendingVerificationEmail(String(email).trim().toLowerCase());
      }
      setAuthError(msg);
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, [loadAccountContext]);

  const resendVerification = useCallback(async (email) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await resendVerificationEmail(email);
      setAuthNotice(`Verification email sent to ${email}.`);
    } catch (err) {
      setAuthError(err?.message || 'Could not resend verification email.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const forgotPassword = useCallback(async (email) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await requestPasswordReset(email);
      setAuthNotice(`Password reset link sent to ${email}.`);
      return { ok: true };
    } catch (err) {
      setAuthError(err?.message || 'Could not send reset email.');
      return { ok: false };
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const resetPassword = useCallback(async (newPassword) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await updatePassword(newPassword);
      setPasswordRecoveryMode(false);
      setAuthNotice('Password updated successfully.');
      return { ok: true };
    } catch (err) {
      setAuthError(err?.message || 'Could not update password.');
      return { ok: false };
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await authLogout();
      lastUserIdRef.current = null;
      setSession(null);
      setProfile(null);
      setEntitlement({ ...DEFAULT_FREE_ENTITLEMENT });
    } catch (err) {
      setAuthError(err?.message || 'Sign out failed.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const refreshAccountData = useCallback(async () => {
    if (!session?.user?.id) {
      setProfile(null);
      setEntitlement({ ...DEFAULT_FREE_ENTITLEMENT });
      return { ...DEFAULT_FREE_ENTITLEMENT };
    }
    const uid = session.user.id;
    const [prof, ent] = await Promise.all([
      getMyProfile(uid).catch(() => null),
      getMyEntitlement().catch(() => ({ ...DEFAULT_FREE_ENTITLEMENT })),
    ]);
    if (lastUserIdRef.current === uid) {
      setProfile(prof);
      setEntitlement(ent || { ...DEFAULT_FREE_ENTITLEMENT });
    }
    return ent || { ...DEFAULT_FREE_ENTITLEMENT };
  }, [session?.user?.id]);

  // Real-time subscription entitlement listener: automatically detects Pro activation/expiry
  useEffect(() => {
    const uid = session?.user?.id;
    const client = getSupabaseClient();
    if (!uid || !client || typeof client.channel !== 'function') return undefined;

    const channel = client
      .channel(`entitlement-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'subscriptions',
          filter: `user_id=eq.${uid}`,
        },
        () => {
          refreshAccountData().catch(() => {});
        }
      )
      .subscribe();

    return () => {
      client.removeChannel?.(channel);
    };
  }, [session?.user?.id, refreshAccountData]);

  return {
    configured: isSupabaseConfigured(),
    authLoaded,
    session,
    user: session?.user || null,
    userId: session?.user?.id || null,
    profile,
    entitlement,
    authBusy,
    authError,
    authNotice,
    pendingVerificationEmail,
    passwordRecoveryMode,
    setAuthError,
    setAuthNotice,
    refreshAccountData,
    register,
    login,
    resendVerification,
    forgotPassword,
    resetPassword,
    logout,
  };
}
