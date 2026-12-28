import { WebUsbAdbClient } from './webusb-adb.js';

const STORAGE_KEY = 'emudesk.web.users.v1';
const adb = new WebUsbAdbClient();

const DEFAULT_PROFILES = [
  {
    id: 'free-fire',
    name: 'Free Fire Custom HUD',
    packageName: 'com.dts.freefireth',
    controls: [
      { id: 'joy-1', type: 'joystick', label: 'Move (WASD)', keys: 'WASD', x: 0.16, y: 0.75 },
      { id: 'aim-1', type: 'aim', label: 'Aim / Fire / Free Look', keys: '~ / LMB', x: 0.72, y: 0.48 },
      { id: 'tap-jump', type: 'tap', label: 'Jump', key: 'Space', x: 0.88, y: 0.65 },
      { id: 'tap-crouch', type: 'tap', label: 'Crouch', key: 'C', x: 0.83, y: 0.82 }
    ]
  },
  {
    id: 'fps-default',
    name: 'FPS Shooter Preset',
    packageName: 'com.tencent.ig',
    controls: [
      { id: 'joy-fps', type: 'joystick', label: 'Move (WASD)', keys: 'WASD', x: 0.15, y: 0.74 },
      { id: 'tap-reload', type: 'tap', label: 'Reload', key: 'R', x: 0.78, y: 0.85 }
    ]
  }
];

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : { activeEmail: null, users: {} };
    return {
      activeEmail: parsed?.activeEmail || null,
      users: parsed?.users && typeof parsed.users === 'object' ? parsed.users : {}
    };
  } catch {
    return { activeEmail: null, users: {} };
  }
}

function writeStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

async function hashPassword(password, salt) {
  const s = salt || crypto.randomUUID();
  const data = new TextEncoder().encode(`${s}:${password}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  const hash = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  return { salt: s, hash };
}

function getDefaultUserData() {
  return {
    hudOpacity: 85,
    hudScale: 100,
    audioBoost: 150,
    audioMuted: false,
    activeProfileId: 'free-fire',
    profiles: structuredClone(DEFAULT_PROFILES)
  };
}

// ==========================================
// DOM REFS & AUTH STATE
// ==========================================
const loginView = document.getElementById('login-view');
const workspaceView = document.getElementById('workspace-view');
const authTabs = document.getElementById('auth-tabs');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const panelLogin = document.getElementById('panel-login');
const panelRegister = document.getElementById('panel-register');
const panelForgot = document.getElementById('panel-forgot');

let activeUserEmail = null;
let userData = getDefaultUserData();
let deviceResolution = { width: 1080, height: 2400 };
let autoCapTimer = null;
let lastPreviewUrl = '';

function showAlert(id, msg) {
  const el = document.getElementById(id);
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function switchAuthPanel(mode) {
  showAlert('login-error', '');
  showAlert('reg-error', '');
  showAlert('forgot-error', '');
  showAlert('reset-error', '');
  tabLogin.classList.toggle('active', mode === 'login');
  tabRegister.classList.toggle('active', mode === 'register');
  authTabs.classList.toggle('hidden', mode === 'forgot');
  panelLogin.classList.toggle('hidden', mode !== 'login');
  panelRegister.classList.toggle('hidden', mode !== 'register');
  panelForgot.classList.toggle('hidden', mode !== 'forgot');
  if (mode === 'forgot') {
    document.getElementById('otp-request-form').classList.remove('hidden');
    document.getElementById('otp-reset-form').classList.add('hidden');
  }
}

tabLogin.addEventListener('click', () => switchAuthPanel('login'));
tabRegister.addEventListener('click', () => switchAuthPanel('register'));
document.getElementById('open-forgot').addEventListener('click', () => switchAuthPanel('forgot'));
document.getElementById('back-to-login').addEventListener('click', () => switchAuthPanel('login'));

function enterWorkspace(user) {
  if (user) {
    activeUserEmail = user.email;
    userData = { ...getDefaultUserData(), ...(user.data || {}) };
    if (!Array.isArray(userData.profiles) || !userData.profiles.length) {
      userData.profiles = structuredClone(DEFAULT_PROFILES);
    }
    document.getElementById('profile-avatar').textContent = (user.name || user.email).slice(0, 2).toUpperCase();
    document.getElementById('profile-name').textContent = user.name || user.email;
    document.getElementById('profile-email').textContent = user.email;
    document.getElementById('logout-btn').textContent = 'Sign out';
  } else {
    activeUserEmail = null;
    userData = getDefaultUserData();
    document.getElementById('profile-avatar').textContent = 'ED';
    document.getElementById('profile-name').textContent = 'Guest';
    document.getElementById('profile-email').textContent = 'Not signed in';
    document.getElementById('logout-btn').textContent = 'Sign in';
  }
  syncControlsUI();
  loginView.classList.add('hidden');
  workspaceView.classList.remove('hidden');
}

function persistUserData() {
  if (!activeUserEmail) return;
  const store = readStore();
  if (store.users[activeUserEmail]) {
    store.users[activeUserEmail].data = userData;
    writeStore(store);
  }
}

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = normalizeEmail(document.getElementById('login-email').value);
  const password = document.getElementById('login-password').value;
  if (!isValidEmail(email)) return showAlert('login-error', 'Please enter a valid email address.');

  const store = readStore();
  const user = store.users[email];
  if (!user) return showAlert('login-error', 'No account found for this email. Create an account first.');

  const { hash } = await hashPassword(password, user.passwordSalt);
  if (hash !== user.passwordHash) return showAlert('login-error', 'Incorrect email or password.');

  user.lastLoginAt = new Date().toISOString();
  store.activeEmail = email;
  writeStore(store);
  showAlert('login-error', '');
  enterWorkspace(user);
});

document.getElementById('register-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = normalizeEmail(document.getElementById('reg-email').value);
  const name = document.getElementById('reg-name').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirm = document.getElementById('reg-confirm').value;

  if (!isValidEmail(email)) return showAlert('reg-error', 'Please enter a valid email address.');
  if (password.length < 6) return showAlert('reg-error', 'Password must be at least 6 characters.');
  if (password !== confirm) return showAlert('reg-error', 'Passwords do not match.');

  const store = readStore();
  if (store.users[email]) {
    return showAlert('reg-error', 'An account with this email already exists. Please sign in.');
  }

  const { salt, hash } = await hashPassword(password);
  const now = new Date().toISOString();
  const user = {
    email,
    name: name || email.split('@')[0],
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    lastLoginAt: now,
    data: getDefaultUserData()
  };
  store.users[email] = user;
  store.activeEmail = email;
  writeStore(store);
  showAlert('reg-error', '');
  enterWorkspace(user);
});

document.getElementById('otp-request-form').addEventListener('submit', e => {
  e.preventDefault();
  const email = normalizeEmail(document.getElementById('forgot-email').value);
  if (!isValidEmail(email)) return showAlert('forgot-error', 'Please enter a valid email address.');

  const store = readStore();
  const user = store.users[email];
  if (!user) return showAlert('forgot-error', 'No account found for this email.');

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  user.resetOtp = otp;
  user.resetOtpExpiresAt = Date.now() + 10 * 60 * 1000;
  writeStore(store);

  showAlert('forgot-error', '');
  document.getElementById('otp-banner').textContent =
    `Your 6-digit OTP for ${email} is ${otp} (valid 10 min). Your saved app data will not be deleted.`;
  document.getElementById('otp-request-form').classList.add('hidden');
  document.getElementById('otp-reset-form').classList.remove('hidden');
});

document.getElementById('otp-reset-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = normalizeEmail(document.getElementById('forgot-email').value);
  const otp = document.getElementById('forgot-otp').value.trim();
  const newPass = document.getElementById('forgot-new-pass').value;
  const confirmPass = document.getElementById('forgot-confirm-pass').value;

  if (newPass.length < 6) return showAlert('reset-error', 'New password must be at least 6 characters.');
  if (newPass !== confirmPass) return showAlert('reset-error', 'Passwords do not match.');

  const store = readStore();
  const user = store.users[email];
  if (!user) return showAlert('reset-error', 'Account not found.');
  if (!user.resetOtp || Date.now() > (user.resetOtpExpiresAt || 0)) {
    return showAlert('reset-error', 'OTP expired. Please request a new one.');
  }
  if (otp !== user.resetOtp) return showAlert('reset-error', 'Invalid OTP code.');

  const { salt, hash } = await hashPassword(newPass);
  user.passwordSalt = salt;
  user.passwordHash = hash;
  delete user.resetOtp;
  delete user.resetOtpExpiresAt;
  user.lastLoginAt = new Date().toISOString();
  store.activeEmail = email;
  writeStore(store);

  showAlert('reset-error', '');
  enterWorkspace(user);
});

document.getElementById('skip-login').addEventListener('click', () => enterWorkspace(null));
document.getElementById('logout-btn').addEventListener('click', () => {
  const store = readStore();
  store.activeEmail = null;
  writeStore(store);
  workspaceView.classList.add('hidden');
  loginView.classList.remove('hidden');
  switchAuthPanel('login');
});

// ==========================================
// NAVIGATION
// ==========================================
const navBtns = [...document.querySelectorAll('.nav-btn')];
const sections = [...document.querySelectorAll('.section-view')];

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.section;
    navBtns.forEach(b => b.classList.toggle('active', b === btn));
    sections.forEach(s => s.classList.toggle('hidden', s.id !== target));
  });
});

// ==========================================
// WEBUSB ADB DEVICE & SCREEN
// ==========================================
const usbPill = document.getElementById('usb-status-pill');
const connectUsbBtn = document.getElementById('connect-usb-btn');
const disconnectUsbBtn = document.getElementById('disconnect-usb-btn');
const btnScreencap = document.getElementById('btn-screencap');
const btnAutoCap = document.getElementById('btn-auto-cap');
const shellRunBtn = document.getElementById('shell-run-btn');
const keyBtns = [...document.querySelectorAll('.key-btn')];
const previewBox = document.getElementById('screen-preview');

function setUsbConnectedUI(connected, label = 'No USB device') {
  usbPill.textContent = label;
  usbPill.classList.toggle('online', connected);
  connectUsbBtn.classList.toggle('hidden', connected);
  disconnectUsbBtn.classList.toggle('hidden', !connected);
  btnScreencap.disabled = !connected;
  btnAutoCap.disabled = !connected;
  shellRunBtn.disabled = !connected;
  keyBtns.forEach(b => { b.disabled = !connected; });
}

async function captureFrame() {
  if (!adb.connected) return;
  try {
    const blob = await adb.screencapPng();
    if (lastPreviewUrl) URL.revokeObjectURL(lastPreviewUrl);
    lastPreviewUrl = URL.createObjectURL(blob);
    previewBox.innerHTML = `<img id="android-screen-img" src="${lastPreviewUrl}" alt="Android screen" />`;
    const img = document.getElementById('android-screen-img');
    img.addEventListener('click', async event => {
      const rect = img.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width;
      const ny = (event.clientY - rect.top) / rect.height;
      const x = Math.round(nx * deviceResolution.width);
      const y = Math.round(ny * deviceResolution.height);
      await adb.shell(`input tap ${x} ${y}`).catch(() => {});
      setTimeout(captureFrame, 180);
    });
  } catch (err) {
    showAlert('usb-error', err?.message || 'Could not capture screen.');
  }
}

connectUsbBtn.addEventListener('click', async () => {
  showAlert('usb-error', '');
  connectUsbBtn.disabled = true;
  connectUsbBtn.textContent = 'Connecting…';
  try {
    const info = await adb.connect();
    setUsbConnectedUI(true, info.productName || 'Android connected');
    document.getElementById('dev-name').textContent = info.productName || 'Android Device';

    const [model, rel, wmSize, battery] = await Promise.all([
      adb.shell('getprop ro.product.model').catch(() => ''),
      adb.shell('getprop ro.build.version.release').catch(() => ''),
      adb.shell('wm size').catch(() => ''),
      adb.shell('dumpsys battery | grep level').catch(() => '')
    ]);

    document.getElementById('dev-model').textContent =
      `${model.trim() || 'Android'} (Android ${rel.trim() || '?'})`;
    const sizeMatch = wmSize.match(/(\d+)x(\d+)/);
    if (sizeMatch) {
      deviceResolution = { width: Number(sizeMatch[1]), height: Number(sizeMatch[2]) };
      document.getElementById('dev-res').textContent = `${deviceResolution.width} × ${deviceResolution.height}`;
    }
    const batMatch = battery.match(/level:\s*(\d+)/i);
    document.getElementById('dev-battery').textContent = batMatch ? `${batMatch[1]}%` : '—';
  } catch (err) {
    showAlert('usb-error', err?.message || 'USB connection failed.');
    setUsbConnectedUI(false);
  } finally {
    connectUsbBtn.disabled = false;
    connectUsbBtn.textContent = 'Connect Android (USB)';
  }
});

disconnectUsbBtn.addEventListener('click', async () => {
  if (autoCapTimer) {
    clearInterval(autoCapTimer);
    autoCapTimer = null;
    btnAutoCap.textContent = 'Auto Refresh: Off';
  }
  await adb.disconnect();
  setUsbConnectedUI(false);
  document.getElementById('dev-name').textContent = '—';
  document.getElementById('dev-model').textContent = '—';
  document.getElementById('dev-res').textContent = '—';
  document.getElementById('dev-battery').textContent = '—';
});

btnScreencap.addEventListener('click', captureFrame);
btnAutoCap.addEventListener('click', () => {
  if (autoCapTimer) {
    clearInterval(autoCapTimer);
    autoCapTimer = null;
    btnAutoCap.textContent = 'Auto Refresh: Off';
  } else {
    captureFrame();
    autoCapTimer = setInterval(captureFrame, 1200);
    btnAutoCap.textContent = 'Auto Refresh: On';
  }
});

keyBtns.forEach(btn => {
  btn.addEventListener('click', async () => {
    if (!adb.connected) return;
    await adb.shell(`input keyevent ${btn.dataset.key}`).catch(() => {});
    setTimeout(captureFrame, 200);
  });
});

document.getElementById('shell-form').addEventListener('submit', async e => {
  e.preventDefault();
  const cmd = document.getElementById('shell-input').value.trim();
  if (!cmd || !adb.connected) return;
  const out = document.getElementById('shell-output');
  out.textContent = `$ adb shell ${cmd}\nRunning...`;
  try {
    const res = await adb.shell(cmd);
    out.textContent = `$ adb shell ${cmd}\n${res || '(no output)'}`;
  } catch (err) {
    out.textContent = `Error: ${err?.message || 'Command failed.'}`;
  }
});

// ==========================================
// GAME CONTROLS & KEYMAP STUDIO
// ==========================================
const hudOpacityInput = document.getElementById('hud-opacity');
const hudScaleInput = document.getElementById('hud-scale');
const profileSelect = document.getElementById('profile-select');
const controlsList = document.getElementById('controls-list');

function getActiveProfile() {
  return userData.profiles.find(p => p.id === userData.activeProfileId) || userData.profiles[0];
}

function syncControlsUI() {
  hudOpacityInput.value = String(userData.hudOpacity);
  document.getElementById('hud-opacity-val').textContent = `${userData.hudOpacity}%`;
  hudScaleInput.value = String(userData.hudScale);
  document.getElementById('hud-scale-val').textContent = `${userData.hudScale}%`;

  audioBoostInput.value = String(userData.audioBoost);
  document.getElementById('audio-boost-val').textContent = `${userData.audioBoost}%`;
  updateAudioGain();

  profileSelect.innerHTML = userData.profiles
    .map(p => `<option value="${p.id}">${p.name}</option>`)
    .join('');
  const active = getActiveProfile();
  if (active) profileSelect.value = active.id;
  renderControlsList();
}

function renderControlsList() {
  const profile = getActiveProfile();
  if (!profile) {
    controlsList.innerHTML = '';
    return;
  }
  controlsList.innerHTML = profile.controls
    .map((ctrl, idx) => `
      <div class="control-row">
        <div>
          <strong>${ctrl.label || ctrl.type}</strong>
          <span class="badge" style="margin-left:6px;">${ctrl.key || ctrl.keys || ctrl.type}</span>
        </div>
        <button type="button" class="link-btn" data-remove-idx="${idx}" style="color:var(--bad);">Remove</button>
      </div>
    `)
    .join('');

  controlsList.querySelectorAll('[data-remove-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      profile.controls.splice(Number(btn.dataset.removeIdx), 1);
      persistUserData();
      renderControlsList();
    });
  });
}

hudOpacityInput.addEventListener('input', () => {
  userData.hudOpacity = Number(hudOpacityInput.value);
  document.getElementById('hud-opacity-val').textContent = `${userData.hudOpacity}%`;
  persistUserData();
});

hudScaleInput.addEventListener('input', () => {
  userData.hudScale = Number(hudScaleInput.value);
  document.getElementById('hud-scale-val').textContent = `${userData.hudScale}%`;
  persistUserData();
});

profileSelect.addEventListener('change', () => {
  userData.activeProfileId = profileSelect.value;
  persistUserData();
  renderControlsList();
});

document.getElementById('add-tap-btn').addEventListener('click', () => {
  const key = prompt('Enter keyboard key for new Tap control (e.g. E, F, Q):', 'F');
  if (!key) return;
  const profile = getActiveProfile();
  if (!profile) return;
  profile.controls.push({
    id: `tap-${Date.now()}`,
    type: 'tap',
    label: `Tap ${key.toUpperCase()}`,
    key: key.toUpperCase(),
    x: 0.5,
    y: 0.5
  });
  persistUserData();
  renderControlsList();
});

document.getElementById('export-profile-btn').addEventListener('click', () => {
  const profile = getActiveProfile();
  if (!profile) return;
  const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${profile.id || 'keymap-profile'}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('import-profile-input').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.controls)) return;
    const imported = {
      id: parsed.id || `imported-${Date.now()}`,
      name: parsed.name || file.name.replace(/\.json$/i, ''),
      packageName: parsed.packageName || '',
      controls: parsed.controls
    };
    userData.profiles.push(imported);
    userData.activeProfileId = imported.id;
    persistUserData();
    syncControlsUI();
  } catch { /* ignore invalid JSON */ }
});

// ==========================================
// SOUND BOOSTER (WEB AUDIO GAINNODE)
// ==========================================
const audioBoostInput = document.getElementById('audio-boost');
const audioMuteBtn = document.getElementById('audio-mute-btn');
const audioStatus = document.getElementById('audio-status');
let audioCtx = null;
let gainNode = null;
let activeStream = null;

function updateAudioGain() {
  const muted = Boolean(userData.audioMuted);
  audioMuteBtn.textContent = muted ? 'Mute: On' : 'Mute: Off';
  if (gainNode && audioCtx) {
    gainNode.gain.setTargetAtTime(muted ? 0 : userData.audioBoost / 100, audioCtx.currentTime, 0.02);
  }
}

audioBoostInput.addEventListener('input', () => {
  userData.audioBoost = Number(audioBoostInput.value);
  document.getElementById('audio-boost-val').textContent = `${userData.audioBoost}%`;
  updateAudioGain();
  persistUserData();
});

audioMuteBtn.addEventListener('click', () => {
  userData.audioMuted = !userData.audioMuted;
  updateAudioGain();
  persistUserData();
});

document.getElementById('audio-capture-btn').addEventListener('click', async () => {
  try {
    if (activeStream) {
      activeStream.getTracks().forEach(t => t.stop());
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    const audioTracks = stream.getAudioTracks();
    if (!audioTracks.length) {
      stream.getTracks().forEach(t => t.stop());
      audioStatus.innerHTML = '<span>Audio Engine</span><strong style="color:var(--bad);">No audio track shared</strong>';
      return;
    }
    stream.getVideoTracks().forEach(t => t.stop());
    activeStream = stream;

    audioCtx = audioCtx || new AudioContext();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    const src = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    gainNode = audioCtx.createGain();
    src.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    updateAudioGain();
    audioStatus.innerHTML = `<span>Audio Engine</span><strong style="color:#34d399;">Active (${userData.audioBoost}% boost)</strong>`;
  } catch (err) {
    audioStatus.innerHTML = `<span>Audio Engine</span><strong style="color:var(--bad);">${err?.message || 'Cancelled'}</strong>`;
  }
});

// Startup Mobile Connection Note (shown on every opening until user clicks OK)
const connectNoteModal = document.getElementById('connect-note-modal');
const connectNoteOk = document.getElementById('connect-note-ok');
if (connectNoteModal && connectNoteOk) {
  connectNoteOk.addEventListener('click', () => {
    connectNoteModal.classList.add('hidden');
  });
}

// Day / Night theme toggle (Day = White/Black/Yellow, Night = Dark/Purple/Yellow/White)
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const applyWebTheme = (mode) => {
  const m = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = m;
  if (themeToggleBtn) themeToggleBtn.textContent = m === 'dark' ? 'Night Mode' : 'Day Mode';
  try { localStorage.setItem('emudesk.web.themeMode', m); } catch {}
};
applyWebTheme(localStorage.getItem('emudesk.web.themeMode') || 'light');
if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyWebTheme(next);
  });
}

// Auto-restore active browser session on load
const initialStore = readStore();
if (initialStore.activeEmail && initialStore.users[initialStore.activeEmail]) {
  enterWorkspace(initialStore.users[initialStore.activeEmail]);
} else {
  switchAuthPanel('login');
}
