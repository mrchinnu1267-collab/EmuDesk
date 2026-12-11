const crypto = require('node:crypto');
const fs = require('fs');
const path = require('path');

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

function deriveDisplayName(email, name) {
  const cleaned = String(name || '').trim();
  if (cleaned) return cleaned.slice(0, 60);
  const localPart = normalizeEmail(email).split('@')[0] || 'User';
  return localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .slice(0, 60) || 'User';
}

function hashPassword(password, saltHex = crypto.randomBytes(16).toString('hex')) {
  const raw = String(password || '');
  if (raw.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  const derived = crypto.scryptSync(raw, saltHex, 64).toString('hex');
  return { salt: saltHex, hash: derived };
}

function verifyPassword(password, saltHex, expectedHashHex) {
  if (!saltHex || !expectedHashHex) return false;
  const raw = String(password || '');
  const derived = crypto.scryptSync(raw, saltHex, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function toPublicUser(user) {
  if (!user) return null;
  return {
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    data: user.data && typeof user.data === 'object' ? user.data : {}
  };
}

class LocalUserStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  _readRaw() {
    try {
      if (!fs.existsSync(this.filePath)) {
        return { activeEmail: null, users: {} };
      }
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const users = parsed && typeof parsed.users === 'object' && parsed.users ? parsed.users : {};
      const activeEmail = typeof parsed?.activeEmail === 'string' && users[parsed.activeEmail]
        ? parsed.activeEmail
        : null;
      return { activeEmail, users };
    } catch {
      return { activeEmail: null, users: {} };
    }
  }

  _writeRaw(data) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  getState() {
    const state = this._readRaw();
    const accounts = Object.values(state.users)
      .sort((a, b) => String(b.lastLoginAt || '').localeCompare(String(a.lastLoginAt || '')))
      .map(toPublicUser);
    const activeUser = state.activeEmail ? toPublicUser(state.users[state.activeEmail]) : null;
    return { activeUser, accounts };
  }

  register(email, password, name) {
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      throw new Error('Please enter a valid email address.');
    }

    const state = this._readRaw();
    if (state.users[normalized]) {
      throw new Error('An account with this email already exists. Please sign in.');
    }

    const { salt, hash } = hashPassword(password);
    const now = new Date().toISOString();

    state.users[normalized] = {
      email: normalized,
      name: deriveDisplayName(normalized, name),
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      lastLoginAt: now,
      data: {}
    };
    state.activeEmail = normalized;
    this._writeRaw(state);
    return this.getState();
  }

  login(email, password) {
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      throw new Error('Please enter a valid email address.');
    }

    const state = this._readRaw();
    const existing = state.users[normalized];
    if (!existing) {
      throw new Error('No account found for this email. Please create an account first.');
    }

    if (!verifyPassword(password, existing.passwordSalt, existing.passwordHash)) {
      throw new Error('Incorrect email or password.');
    }

    existing.lastLoginAt = new Date().toISOString();
    state.activeEmail = normalized;
    this._writeRaw(state);
    return this.getState();
  }

  requestPasswordOtp(email) {
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      throw new Error('Please enter a valid email address.');
    }

    const state = this._readRaw();
    const existing = state.users[normalized];
    if (!existing) {
      throw new Error('No account found for this email.');
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + 10 * 60 * 1000;
    existing.resetOtp = otp;
    existing.resetOtpExpiresAt = expiresAt;
    this._writeRaw(state);

    return {
      email: normalized,
      otp,
      expiresAt
    };
  }

  resetPasswordWithOtp(email, otp, newPassword) {
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      throw new Error('Please enter a valid email address.');
    }

    const state = this._readRaw();
    const existing = state.users[normalized];
    if (!existing) {
      throw new Error('No account found for this email.');
    }

    const submittedOtp = String(otp || '').trim();
    if (!existing.resetOtp || !existing.resetOtpExpiresAt || Date.now() > existing.resetOtpExpiresAt) {
      throw new Error('OTP has expired. Please request a new OTP.');
    }
    if (submittedOtp !== existing.resetOtp) {
      throw new Error('Invalid OTP code.');
    }

    const { salt, hash } = hashPassword(newPassword);
    existing.passwordSalt = salt;
    existing.passwordHash = hash;
    delete existing.resetOtp;
    delete existing.resetOtpExpiresAt;
    existing.lastLoginAt = new Date().toISOString();
    state.activeEmail = normalized;
    this._writeRaw(state);
    return this.getState();
  }

  saveUserData(email, partialData) {
    const normalized = normalizeEmail(email);
    const state = this._readRaw();
    const target = state.users[normalized];
    if (!target) {
      throw new Error('User account not found.');
    }
    if (partialData && typeof partialData === 'object') {
      target.data = {
        ...(target.data && typeof target.data === 'object' ? target.data : {}),
        ...partialData,
        updatedAt: new Date().toISOString()
      };
      this._writeRaw(state);
    }
    return this.getState();
  }

  logout() {
    const state = this._readRaw();
    state.activeEmail = null;
    this._writeRaw(state);
    return this.getState();
  }

  removeAccount(email) {
    const normalized = normalizeEmail(email);
    const state = this._readRaw();
    delete state.users[normalized];
    if (state.activeEmail === normalized) {
      state.activeEmail = null;
    }
    this._writeRaw(state);
    return this.getState();
  }
}

module.exports = {
  LocalUserStore,
  normalizeEmail,
  isValidEmail,
  deriveDisplayName
};
