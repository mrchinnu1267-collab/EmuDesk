export const FREE_SESSION_LIMIT_SECONDS = 2 * 60 * 60; // 7200s (2 hours)
export const PREMIUM_SESSION_LIMIT_SECONDS = 6 * 60 * 60; // 21600s (6 hours)
export const PREMIUM_PRICE_INR = 20;

const SUPER_FAST_STORAGE_KEY = 'emudesk.premium.superFast';

export function loadSuperFastPref() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(SUPER_FAST_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveSuperFastPref(enabled) {
  const normalized = Boolean(enabled);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SUPER_FAST_STORAGE_KEY, normalized ? 'true' : 'false');
    }
  } catch {
    // ignore storage failures
  }
  return normalized;
}

/**
 * Resolves the active Premium feature set from the verified server-side entitlement.
 * Never grants Premium features unless entitlement.effective_plan === 'pro'.
 */
export function resolvePremiumFeatures(entitlement, superFastEnabled = true) {
  const isPremium = entitlement?.effective_plan === 'pro';
  const superFastActive = isPremium && Boolean(superFastEnabled);

  const sessionLimitSeconds = isPremium
    ? Math.max(PREMIUM_SESSION_LIMIT_SECONDS, Number(entitlement?.daily_limit_seconds) || PREMIUM_SESSION_LIMIT_SECONDS)
    : FREE_SESSION_LIMIT_SECONDS;

  return {
    isPremium,
    priceInr: PREMIUM_PRICE_INR,
    adsless: isPremium,
    sessionLimitSeconds,
    superFastActive,
    streamProfile: superFastActive
      ? {
          minFps: 164,
          virtualFrameFps: 60,
          emulatorProfile: 'performance',
          bitRates: {
            960: 12_000_000,
            1280: 16_000_000,
            default: 24_000_000,
          },
        }
      : {
          minFps: 0,
          virtualFrameFps: 30,
          emulatorProfile: null,
          bitRates: {
            960: 6_000_000,
            1280: 8_000_000,
            default: 12_000_000,
          },
        },
  };
}

export function getStreamBitRateForResolution(resolution, premiumFeatures) {
  const rates = premiumFeatures?.streamProfile?.bitRates || {
    960: 6_000_000,
    1280: 8_000_000,
    default: 12_000_000,
  };
  if (resolution === 960) return rates[960];
  if (resolution === 1280) return rates[1280];
  return rates.default;
}
