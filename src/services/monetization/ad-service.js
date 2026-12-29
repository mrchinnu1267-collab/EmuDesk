import { AD_CONFIG } from './ad-config.js';
import { createAdProvider } from './ad-provider.js';
import { isDevelopmentMode } from './feature-flags.js';
import { trackMonetizationEvent } from './monetization-analytics.js';

export async function loadAdForPlacement({
  placementId,
  adsEnabled = false,
  analyticsEnabled = true,
  isMirroring = false,
  isGameplay = false,
  isOnline = true,
  isDev = isDevelopmentMode(),
  provider = null,
} = {}) {
  const placement = AD_CONFIG.placements[placementId];
  if (!placement) {
    return { status: 'unavailable', reason: 'Unknown placement.' };
  }

  // Never interrupt screen mirroring or active gameplay
  if ((isMirroring && !placement.allowDuringMirroring) || (isGameplay && !placement.allowDuringGameplay)) {
    return { status: 'suppressed', reason: 'Suppressed during active mirroring or gameplay.' };
  }

  // Production ads stay disabled unless explicitly enabled AND a verified provider is ready
  if (!isDev && (!adsEnabled || !AD_CONFIG.productionProviderReady)) {
    return { status: 'disabled', reason: 'Advertising is disabled.' };
  }

  // In dev mode, respect user opt-out toggle when explicitly disabled
  if (isDev && !adsEnabled && !AD_CONFIG.productionProviderReady) {
    return { status: 'disabled', reason: 'Advertising disabled in Monetization Settings.' };
  }

  // Offline fail-safe: core EmuDesk features continue normally without network
  if (!isOnline && !isDev) {
    trackMonetizationEvent('ad_unavailable', { placement: placementId, isDev, enabled: analyticsEnabled });
    return { status: 'unavailable', reason: 'Offline — advertising skipped.' };
  }

  trackMonetizationEvent('ad_requested', { placement: placementId, isDev, enabled: analyticsEnabled });

  try {
    const activeProvider = createAdProvider({ isDev, providerOverride: provider });
    const result = await activeProvider.requestAd(placementId);
    if (result?.status === 'rendered') {
      trackMonetizationEvent('ad_rendered', { placement: placementId, isDev, enabled: analyticsEnabled });
      return result;
    }
    if (result?.status === 'placeholder') {
      // Development placeholder is not counted as a production impression
      return result;
    }
    trackMonetizationEvent('ad_unavailable', { placement: placementId, isDev, enabled: analyticsEnabled });
    return { status: 'unavailable', reason: result?.reason || 'Ad unavailable.' };
  } catch (err) {
    trackMonetizationEvent('ad_unavailable', { placement: placementId, isDev, enabled: analyticsEnabled });
    return { status: 'unavailable', reason: err?.message || 'Ad provider error.' };
  }
}
