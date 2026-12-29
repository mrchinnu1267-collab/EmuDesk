import { isDevelopmentMode } from './feature-flags.js';

/**
 * Provider-independent advertising interface.
 * Real browser ad networks (e.g. AdSense) do not support Electron/local desktop shells,
 * so production remains disabled until a verified, Store-compliant provider is integrated.
 */
export class DisabledProductionAdProvider {
  constructor() {
    this.id = 'disabled-production';
  }

  async requestAd() {
    return {
      status: 'unavailable',
      isPlaceholder: false,
      reason: 'No verified Microsoft Store-compliant desktop ad provider is configured yet.',
    };
  }
}

export class DevelopmentPlaceholderAdProvider {
  constructor() {
    this.id = 'dev-placeholder';
  }

  async requestAd(placementId) {
    return {
      status: 'placeholder',
      isPlaceholder: true,
      placementId,
      title: 'Development Ad Placeholder',
      body: 'Reserved non-intrusive ad slot. Real ads remain disabled in production until a verified provider is configured.',
      disclosure: 'Advertisement · Dev Preview Only',
    };
  }
}

export function createAdProvider({ isDev = isDevelopmentMode(), providerOverride = null } = {}) {
  if (providerOverride) return providerOverride;
  if (isDev) return new DevelopmentPlaceholderAdProvider();
  return new DisabledProductionAdProvider();
}
