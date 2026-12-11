import React, { useState } from 'react';
import {
  ArrowLeft, Eye, EyeOff, KeyRound, Layers3, Lock, LogIn, Mail, Trash2, User, UserPlus
} from 'lucide-react';

export default function LoginPage({
  accounts = [],
  onLogin,
  onRegister,
  onRequestOtp,
  onResetPassword,
  onRemoveAccount,
  onSkip,
  busy = false,
  error = ''
}) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpBanner, setOtpBanner] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  const switchMode = nextMode => {
    setMode(nextMode);
    setLocalError('');
    setPassword('');
    setConfirmPassword('');
    setOtp('');
    setOtpBanner('');
    setOtpSent(false);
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
    await onLogin(trimmed, password);
  };

  const handleRegisterSubmit = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLocalError('');
    await onRegister(trimmed, password, name.trim());
  };

  const handleSendOtp = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalError('Please enter your registered email address.');
      return;
    }
    setLocalError('');
    const result = await onRequestOtp(trimmed);
    if (result?.otp) {
      setOtpSent(true);
      setOtpBanner(`Your 6-digit OTP for ${result.email} is ${result.otp} (valid for 10 minutes). Your saved app data will not be deleted.`);
    }
  };

  const handleResetSubmit = async event => {
    event.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!otp.trim()) {
      setLocalError('Please enter the 6-digit OTP.');
      return;
    }
    if (password.length < 6) {
      setLocalError('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLocalError('');
    await onResetPassword(trimmed, otp.trim(), password);
  };

  const displayError = localError || error;

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-mark">
            <Layers3 size={18} />
          </div>
          <div>
            <strong>EmuDesk</strong>
            <span>LOCAL WORKSPACE ACCOUNT</span>
          </div>
        </div>

        {mode !== 'forgot' && (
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

        {mode === 'login' && (
          <>
            <h1>Sign in</h1>
            <p className="login-subtitle">
              Sign in with your registered email and password to load your saved local settings.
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

              {displayError && <div className="login-error">{displayError}</div>}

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
              Register one local account per email to save your HUD controls and audio preferences.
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
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword(v => !v)}
                    tabIndex={-1}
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

              {displayError && <div className="login-error">{displayError}</div>}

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

            <h1>Reset password via OTP</h1>
            <p className="login-subtitle">
              Create a new password using a 6-digit OTP. All your saved app data stays intact.
            </p>

            {!otpSent ? (
              <form className="login-form" onSubmit={handleSendOtp}>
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

                {displayError && <div className="login-error">{displayError}</div>}

                <button type="submit" className="primary-btn login-submit" disabled={busy}>
                  <KeyRound size={15} />
                  {busy ? 'Generating OTP…' : 'Send OTP'}
                </button>
              </form>
            ) : (
              <form className="login-form" onSubmit={handleResetSubmit}>
                {otpBanner && <div className="login-info">{otpBanner}</div>}

                <label className="login-field">
                  <span>6-digit OTP</span>
                  <div className="login-input-wrap">
                    <KeyRound size={15} />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={otp}
                      onChange={e => setOtp(e.target.value)}
                      placeholder="123456"
                      maxLength={6}
                      autoFocus
                      required
                    />
                  </div>
                </label>

                <label className="login-field">
                  <span>New password</span>
                  <div className="login-input-wrap">
                    <Lock size={15} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      required
                    />
                    <button
                      type="button"
                      className="login-eye-btn"
                      onClick={() => setShowPassword(v => !v)}
                      tabIndex={-1}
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

                {displayError && <div className="login-error">{displayError}</div>}

                <button type="submit" className="primary-btn login-submit" disabled={busy}>
                  <KeyRound size={15} />
                  {busy ? 'Resetting…' : 'Set new password & sign in'}
                </button>
              </form>
            )}
          </>
        )}

        {mode === 'login' && accounts.length > 0 && (
          <div className="saved-accounts">
            <div className="saved-accounts-label">REGISTERED ACCOUNTS ON THIS PC</div>
            <div className="saved-accounts-list">
              {accounts.map(account => (
                <div key={account.email} className="saved-account-row">
                  <button
                    type="button"
                    className="saved-account-btn"
                    disabled={busy}
                    onClick={() => {
                      setEmail(account.email);
                      setLocalError('');
                    }}
                    title="Fill email to sign in with password"
                  >
                    <div className="avatar">
                      {(account.name || account.email).slice(0, 2).toUpperCase()}
                    </div>
                    <div className="saved-account-meta">
                      <strong>{account.name || account.email}</strong>
                      <span>{account.email}</span>
                    </div>
                  </button>
                  {onRemoveAccount && (
                    <button
                      type="button"
                      className="saved-account-remove"
                      title={`Remove ${account.email}`}
                      disabled={busy}
                      onClick={() => onRemoveAccount(account.email)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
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
