import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_SESSION_LIMIT_SECONDS,
  PREMIUM_PRICE_INR,
  PREMIUM_SESSION_LIMIT_SECONDS,
  getStreamBitRateForResolution,
  resolvePremiumFeatures,
} from '../src/services/premium/premium-config.js';

test('Free entitlement keeps ads enabled, 2-hour limit, and normal speed', () => {
  const free = resolvePremiumFeatures({ effective_plan: 'free', ads_enabled: true }, true);
  assert.equal(free.isPremium, false);
  assert.equal(free.priceInr, 20);
  assert.equal(PREMIUM_PRICE_INR, 20);
  assert.equal(free.adsless, false);
  assert.equal(free.sessionLimitSeconds, FREE_SESSION_LIMIT_SECONDS);
  assert.equal(free.sessionLimitSeconds, 7200);
  assert.equal(free.superFastActive, false);
  assert.equal(free.streamProfile.virtualFrameFps, 30);
  assert.equal(free.streamProfile.emulatorProfile, null);
  assert.equal(getStreamBitRateForResolution(1280, free), 8_000_000);
  assert.equal(getStreamBitRateForResolution(1920, free), 12_000_000);
});

test('Pro entitlement activates adsless, 6-hour limit, and Super Fast mode automatically', () => {
  const pro = resolvePremiumFeatures({
    effective_plan: 'pro',
    ads_enabled: false,
    daily_limit_seconds: 21600,
  });

  assert.equal(pro.isPremium, true);
  assert.equal(pro.adsless, true);
  assert.equal(pro.sessionLimitSeconds, PREMIUM_SESSION_LIMIT_SECONDS);
  assert.equal(pro.sessionLimitSeconds, 21600);
  assert.equal(pro.superFastActive, true);
  assert.equal(pro.streamProfile.minFps, 164);
  assert.equal(pro.streamProfile.virtualFrameFps, 60);
  assert.equal(pro.streamProfile.emulatorProfile, 'performance');
  assert.equal(getStreamBitRateForResolution(960, pro), 12_000_000);
  assert.equal(getStreamBitRateForResolution(1280, pro), 16_000_000);
  assert.equal(getStreamBitRateForResolution(1920, pro), 24_000_000);
});

test('Pro entitlement allows toggling Super Fast off while keeping adsless and 6-hour limit', () => {
  const proNormalSpeed = resolvePremiumFeatures({ effective_plan: 'pro' }, false);
  assert.equal(proNormalSpeed.isPremium, true);
  assert.equal(proNormalSpeed.adsless, true);
  assert.equal(proNormalSpeed.sessionLimitSeconds, 21600);
  assert.equal(proNormalSpeed.superFastActive, false);
  assert.equal(getStreamBitRateForResolution(1280, proNormalSpeed), 8_000_000);
});
