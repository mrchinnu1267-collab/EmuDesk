import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Eye, EyeOff, KeyRound, Layers3, Lock, LogIn, Mail, RefreshCw, User, UserPlus
} from 'lucide-react';

export default function LoginPage({
  legacyAccounts = [],
  onLogin,
  onRegister,
  onResendVerification,
  onForgotPassword,
  onResetPassword,
  onSkip,
  busy = false,
  error = '',
  notice = '',
  pendingVerificationEmail = '',
  passwordRecoveryMode = false,
}) {
  const [mode, setMode] = useState(passwordRecoveryMode ? 'reset' : 'login'); // 'login' | 'register' | 'forgot' | 'reset'
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (passwordRecoveryMode) {
      setMode('reset');
      setLocalError('');
      setPassword('');
      setConfirmPassword('');
    }
  }, [passwordRecoveryMode]);

  const switchMode = nextMode => {
    setMode(nextMode);
    setLocalError('');
    setPassword('');
    setConfirmPassword('');
    setResetSent(false);
  };

  const handleLoginSubmit = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }
    setLocalError('');
    try {
      await onLogin({ email: trimmed, password });
    } catch {
      // error surfaced via props.error
    }
  };

  const handleRegisterSubmit = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setLocalError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLocalError('');
    try {
      await onRegister({ email: trimmed, password, displayName: name.trim() });
    } catch {
      // error surfaced via props.error
    }
  };

  const handleForgotSubmit = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalError('Please enter your registered email address.');
      return;
    }
    setLocalError('');
    const res = await onForgotPassword(trimmed);
    if (res?.ok) setResetSent(true);
  };

  const handleResetSubmit = async event => {
    event.preventDefault();
    if (password.length < 8) {
      setLocalError('New password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLocalError('');
    await onResetPassword(password);
  };

  const displayError = localError || error;
  const verifyTargetEmail = pendingVerificationEmail || email.trim().toLowerCase();

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-mark">
            <Layers3 size={18} />
          </div>
          <div>
            <strong>EmuDesk</strong>
            <span>EMUDESK ACCOUNT</span>
          </div>
        </div>

        {mode !== 'forgot' && mode !== 'reset' && (
          <div className="login-tabs" role="tablist">
            <button
              type="button"
              className={`login-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              className={`login-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
            >
              Create account
            </button>
          </div>
        )}

        {notice && <div className="login-info" role="status">{notice}</div>}

        {pendingVerificationEmail && onResendVerification && (
          <div className="login-info" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span>Verify <strong>{pendingVerificationEmail}</strong> to sign in.</span>
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
              disabled={busy}
              onClick={() => onResendVerification(verifyTargetEmail)}
            >
              <RefreshCw size={12} />
              Resend verification
            </button>
          </div>
        )}

        {mode === 'login' && (
          <>
            <h1>Sign in</h1>
            <p className="login-subtitle">
              Sign in with your verified EmuDesk account to sync your profile and plan entitlement.
            </p>

            <form className="login-form" onSubmit={handleLoginSubmit}>
              <label className="login-field">
                <span>Email address</span>
                <div className="login-input-wrap">
                  <Mail size={15} />
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoFocus
                    required
                  />
                </div>
              </label>

              <label className="login-field">
                <span>Password</span>
                <div className="login-input-wrap">
                  <Lock size={15} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword(v => !v)}
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              <div className="login-row-links">
                <button
                  type="button"
                  className="login-link-btn"
                  onClick={() => switchMode('forgot')}
                >
                  Forgot password?
                </button>
              </div>

              {displayError && <div className="login-error" role="alert">{displayError}</div>}

              <button type="submit" className="primary-btn login-submit" disabled={busy}>
                <LogIn size={15} />
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </>
        )}

        {mode === 'register' && (
          <>
            <h1>Create account</h1>
            <p className="login-subtitle">
              Create your verified EmuDesk account. Password must be at least 8 characters.
            </p>

            <form className="login-form" onSubmit={handleRegisterSubmit}>
              <label className="login-field">
                <span>Email address</span>
                <div className="login-input-wrap">
                  <Mail size={15} />
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoFocus
                    required
                  />
                </div>
              </label>

              <label className="login-field">
                <span>Display name (optional)</span>
                <div className="login-input-wrap">
                  <User size={15} />
                  <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Player name"
                    maxLength={60}
                  />
                </div>
              </label>

              <label className="login-field">
                <span>Password</span>
                <div className="login-input-wrap">
                  <Lock size={15} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword(v => !v)}
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              <label className="login-field">
                <span>Confirm password</span>
                <div className="login-input-wrap">
                  <Lock size={15} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    required
                  />
                </div>
              </label>

              {displayError && <div className="login-error" role="alert">{displayError}</div>}

              <button type="submit" className="primary-btn login-submit" disabled={busy}>
                <UserPlus size={15} />
                {busy ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          </>
        )}

        {mode === 'forgot' && (
          <>
            <button
              type="button"
              className="login-back-btn"
              onClick={() => switchMode('login')}
            >
              <ArrowLeft size={14} />
              Back to sign in
            </button>

            <h1>Forgot password</h1>
            <p className="login-subtitle">
              Enter your registered email address to receive a secure password reset link.
            </p>

            <form className="login-form" onSubmit={handleForgotSubmit}>
              <label className="login-field">
                <span>Registered email</span>
                <div className="login-input-wrap">
                  <Mail size={15} />
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoFocus
                    required
                  />
                </div>
              </label>

              {displayError && <div className="login-error" role="alert">{displayError}</div>}

              <button type="submit" className="primary-btn login-submit" disabled={busy}>
                <KeyRound size={15} />
                {busy ? 'Sending reset link…' : resetSent ? 'Resend reset link' : 'Send reset link'}
              </button>
            </form>
          </>
        )}

        {mode === 'reset' && (
          <>
            <h1>Set new password</h1>
            <p className="login-subtitle">
              Choose a new password (at least 8 characters) for your EmuDesk account.
            </p>

            <form className="login-form" onSubmit={handleResetSubmit}>
              <label className="login-field">
                <span>New password</span>
                <div className="login-input-wrap">
                  <Lock size={15} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    autoFocus
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword(v => !v)}
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              <label className="login-field">
                <span>Confirm new password</span>
                <div className="login-input-wrap">
                  <Lock size={15} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                    required
                  />
                </div>
              </label>

              {displayError && <div className="login-error" role="alert">{displayError}</div>}

              <button type="submit" className="primary-btn login-submit" disabled={busy}>
                <KeyRound size={15} />
                {busy ? 'Updating password…' : 'Update password'}
              </button>
            </form>
          </>
        )}

        {mode === 'login' && legacyAccounts.length > 0 && (
          <div className="saved-accounts">
            <div className="saved-accounts-label">
              LEGACY LOCAL PROFILES (REGISTER WITH SUPABASE TO MIGRATE)
            </div>
            <div className="saved-accounts-list">
              {legacyAccounts.map(account => (
                <div key={account.email} className="saved-account-row">
                  <button
                    type="button"
                    className="saved-account-btn"
                    disabled={busy}
                    onClick={() => {
                      setEmail(account.email);
                      setLocalError('');
                    }}
                    title="Fill email (requires verified Supabase account)"
                  >
                    <div className="avatar">
                      {(account.name || account.email).slice(0, 2).toUpperCase()}
                    </div>
                    <div className="saved-account-meta">
                      <strong>{account.name || account.email}</strong>
                      <span>{account.email}</span>
                    </div>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {onSkip && (
          <button
            type="button"
            className="login-skip"
            disabled={busy}
            onClick={onSkip}
          >
            Continue without account
          </button>
        )}
      </div>
    </div>
  );
}
