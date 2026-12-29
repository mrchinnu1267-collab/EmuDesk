import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_APP_SESSION_LIMIT_SECONDS,
  EXTENDED_APP_SESSION_LIMIT_SECONDS,
  AppSessionTimer,
} = require('../electron/session-timer.cjs');

test('DEFAULT_APP_SESSION_LIMIT_SECONDS is 2 hours (7200 seconds) and EXTENDED is 6 hours (21600 seconds)', () => {
  assert.equal(DEFAULT_APP_SESSION_LIMIT_SECONDS, 7200);
  assert.equal(EXTENDED_APP_SESSION_LIMIT_SECONDS, 21600);
});

test('AppSessionTimer tracks elapsed and remaining seconds accurately', () => {
  let now = 1_000_000;
  const ticks = [];
  const timer = new AppSessionTimer({
    nowFn: () => now,
    onTick: (state) => ticks.push(state),
    tickIntervalMs: 60_000,
  });

  const initial = timer.start();
  assert.deepEqual(initial, {
    limitSeconds: 7200,
    elapsedSeconds: 0,
    remainingSeconds: 7200,
    expired: false,
  });

  now += 1500 * 1000; // 25 minutes elapsed
  const mid = timer.evaluate();
  assert.deepEqual(mid, {
    limitSeconds: 7200,
    elapsedSeconds: 1500,
    remainingSeconds: 5700,
    expired: false,
  });
  assert.equal(ticks.length, 1);

  timer.stop();
});

test('AppSessionTimer fires onExpire exactly once upon reaching 7200 seconds', () => {
  let now = 5_000_000;
  let expireCount = 0;
  let expiredState = null;

  const timer = new AppSessionTimer({
    nowFn: () => now,
    onExpire: (state) => {
      expireCount += 1;
      expiredState = state;
    },
    tickIntervalMs: 60_000,
  });

  timer.start();

  now += 7199 * 1000;
  assert.equal(timer.evaluate().expired, false);
  assert.equal(expireCount, 0);

  now += 1000; // 7200s reached
  const endState = timer.evaluate();
  assert.deepEqual(endState, {
    limitSeconds: 7200,
    elapsedSeconds: 7200,
    remainingSeconds: 0,
    expired: true,
  });
  assert.equal(expireCount, 1);
  assert.deepEqual(expiredState, endState);

  // Subsequent evaluate calls must not re-fire onExpire
  now += 60 * 1000;
  timer.evaluate();
  assert.equal(expireCount, 1);

  timer.stop();
});

test('AppSessionTimer.stop clears interval and stops ticks', () => {
  let now = 10_000;
  let tickCount = 0;
  const timer = new AppSessionTimer({
    limitSeconds: 7200,
    nowFn: () => now,
    onTick: () => {
      tickCount += 1;
    },
    tickIntervalMs: 60_000,
  });

  timer.start();
  assert.notEqual(timer._interval, null);
  timer.stop();
  assert.equal(timer._interval, null);
  assert.equal(tickCount, 0);
});

test('AppSessionTimer.setLimitSeconds dynamically extends 2h limit to 6h for Premium', () => {
  let now = 20_000;
  const ticks = [];
  const timer = new AppSessionTimer({
    nowFn: () => now,
    onTick: (state) => ticks.push(state),
    tickIntervalMs: 60_000,
  });

  timer.start();
  now += 3600 * 1000; // 1 hour elapsed

  const extended = timer.setLimitSeconds(EXTENDED_APP_SESSION_LIMIT_SECONDS);
  assert.deepEqual(extended, {
    limitSeconds: 21600,
    elapsedSeconds: 3600,
    remainingSeconds: 18000,
    expired: false,
  });
  assert.equal(ticks.length, 1);

  timer.stop();
});
