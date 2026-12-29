export const DEFAULT_MONETIZATION_FLAGS = Object.freeze({
  ADS_ENABLED: false,
  SPONSORSHIPS_ENABLED: false,
  MONETIZATION_ANALYTICS_ENABLED: true,
});

const STORAGE_KEY = 'desk.monetizationPrefs';

export function isDevelopmentMode() {
  try {
    return Boolean(import.meta?.env?.DEV);
  } catch {
    return false;
  }
}

export function loadMonetizationPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        adsEnabled: DEFAULT_MONETIZATION_FLAGS.ADS_ENABLED,
        sponsorshipsEnabled: DEFAULT_MONETIZATION_FLAGS.SPONSORSHIPS_ENABLED,
        analyticsEnabled: DEFAULT_MONETIZATION_FLAGS.MONETIZATION_ANALYTICS_ENABLED,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      adsEnabled: typeof parsed.adsEnabled === 'boolean' ? parsed.adsEnabled : DEFAULT_MONETIZATION_FLAGS.ADS_ENABLED,
      sponsorshipsEnabled:
        typeof parsed.sponsorshipsEnabled === 'boolean'
          ? parsed.sponsorshipsEnabled
          : DEFAULT_MONETIZATION_FLAGS.SPONSORSHIPS_ENABLED,
      analyticsEnabled:
        typeof parsed.analyticsEnabled === 'boolean'
          ? parsed.analyticsEnabled
          : DEFAULT_MONETIZATION_FLAGS.MONETIZATION_ANALYTICS_ENABLED,
    };
  } catch {
    return {
      adsEnabled: DEFAULT_MONETIZATION_FLAGS.ADS_ENABLED,
      sponsorshipsEnabled: DEFAULT_MONETIZATION_FLAGS.SPONSORSHIPS_ENABLED,
      analyticsEnabled: DEFAULT_MONETIZATION_FLAGS.MONETIZATION_ANALYTICS_ENABLED,
    };
  }
}

export function saveMonetizationPrefs(prefs) {
  const next = {
    adsEnabled: Boolean(prefs?.adsEnabled),
    sponsorshipsEnabled: Boolean(prefs?.sponsorshipsEnabled),
    analyticsEnabled: prefs?.analyticsEnabled !== false,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
