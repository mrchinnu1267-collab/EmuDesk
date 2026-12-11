const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalUserStore, isValidEmail, deriveDisplayName } = require('../electron/userStore.cjs');

test('isValidEmail and deriveDisplayName handle valid and invalid inputs', () => {
  assert.equal(isValidEmail('player@example.com'), true);
  assert.equal(isValidEmail('  PLAYER.One@Domain.CO '), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail(''), false);

  assert.equal(deriveDisplayName('john.doe@example.com', ''), 'John Doe');
  assert.equal(deriveDisplayName('john.doe@example.com', 'Chinnu'), 'Chinnu');
});

test('LocalUserStore enforces unique email, password login, and OTP reset without data loss', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-users-'));
  const filePath = path.join(tmpDir, 'users.json');

  try {
    const store = new LocalUserStore(filePath);
    assert.equal(store.getState().activeUser, null);

    // Register requires valid email & password >= 6 chars
    assert.throws(() => store.register('invalid-email', 'secret123'), /valid email/i);
    assert.throws(() => store.register('player@example.com', '123'), /at least 6/i);

    const registered = store.register('Player.One@Example.com', 'Secret123!', 'Player One');
    assert.equal(registered.activeUser.email, 'player.one@example.com');
    assert.equal(registered.activeUser.name, 'Player One');
    assert.equal('passwordHash' in registered.activeUser, false);

    // One account per email
    assert.throws(
      () => store.register('player.one@example.com', 'AnotherPass123!'),
      /already exists/i
    );

    // Save local user data
    store.saveUserData('player.one@example.com', {
      hudOpacity: 0.35,
      audioBoost: 2.5,
      activeProfileId: 'free-fire'
    });

    // Logout and test password login
    store.logout();
    assert.equal(store.getState().activeUser, null);
    assert.throws(() => store.login('player.one@example.com', 'WrongPass'), /Incorrect email or password/i);

    const loggedIn = store.login('player.one@example.com', 'Secret123!');
    assert.equal(loggedIn.activeUser.email, 'player.one@example.com');
    assert.equal(loggedIn.activeUser.data.audioBoost, 2.5);

    // Forgot password via OTP must preserve user data
    store.logout();
    const { otp } = store.requestPasswordOtp('player.one@example.com');
    assert.match(otp, /^\d{6}$/);
    assert.throws(
      () => store.resetPasswordWithOtp('player.one@example.com', '000000', 'NewSecret99!'),
      /Invalid OTP/i
    );

    const resetState = store.resetPasswordWithOtp('player.one@example.com', otp, 'NewSecret99!');
    assert.equal(resetState.activeUser.email, 'player.one@example.com');
    assert.equal(resetState.activeUser.data.hudOpacity, 0.35);
    assert.equal(resetState.activeUser.data.audioBoost, 2.5);
    assert.equal(resetState.activeUser.data.activeProfileId, 'free-fire');

    // Old password no longer works, new password works
    store.logout();
    assert.throws(() => store.login('player.one@example.com', 'Secret123!'), /Incorrect email or password/i);
    const relogin = store.login('player.one@example.com', 'NewSecret99!');
    assert.equal(relogin.activeUser.data.activeProfileId, 'free-fire');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
