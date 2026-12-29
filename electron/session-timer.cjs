const DEFAULT_APP_SESSION_LIMIT_SECONDS = 2 * 60 * 60; // 7200 seconds (2 hours)
const EXTENDED_APP_SESSION_LIMIT_SECONDS = 6 * 60 * 60; // 21600 seconds (6 hours)

class AppSessionTimer {
  constructor({
    limitSeconds = DEFAULT_APP_SESSION_LIMIT_SECONDS,
    nowFn = () => Date.now(),
    onTick = () => {},
    onExpire = () => {},
    tickIntervalMs = 1000,
  } = {}) {
    this.limitSeconds = Math.max(1, Math.floor(Number(limitSeconds) || DEFAULT_APP_SESSION_LIMIT_SECONDS));
    this.nowFn = nowFn;
    this.onTick = onTick;
    this.onExpire = onExpire;
    this.tickIntervalMs = tickIntervalMs;
    this.startedAtMs = null;
    this.expired = false;
    this._interval = null;
  }

  start() {
    if (this.startedAtMs !== null) return this.getState();
    this.startedAtMs = this.nowFn();
    this.expired = false;
    this._interval = setInterval(() => this.evaluate(), this.tickIntervalMs);
    if (typeof this._interval.unref === 'function') this._interval.unref();
    return this.getState();
  }

  evaluate() {
    const state = this.getState();
    this.onTick(state);
    if (state.expired && !this._expireFired) {
      this._expireFired = true;
      this.stop();
      this.onExpire(state);
    }
    return state;
  }

  getState() {
    if (this.startedAtMs === null) {
      return {
        limitSeconds: this.limitSeconds,
        elapsedSeconds: 0,
        remainingSeconds: this.limitSeconds,
        expired: false,
      };
    }
    const elapsedSeconds = Math.max(0, Math.floor((this.nowFn() - this.startedAtMs) / 1000));
    const remainingSeconds = Math.max(0, this.limitSeconds - elapsedSeconds);
    const expired = remainingSeconds <= 0;
    if (expired) this.expired = true;
    return {
      limitSeconds: this.limitSeconds,
      elapsedSeconds,
      remainingSeconds,
      expired,
    };
  }

  setLimitSeconds(nextLimitSeconds) {
    const normalized = Math.max(1, Math.floor(Number(nextLimitSeconds) || DEFAULT_APP_SESSION_LIMIT_SECONDS));
    this.limitSeconds = normalized;
    const state = this.getState();
    if (!state.expired) {
      this.expired = false;
      this._expireFired = false;
    }
    this.onTick(state);
    if (state.expired && !this._expireFired) {
      this._expireFired = true;
      this.stop();
      this.onExpire(state);
    }
    return state;
  }

  stop() {
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
  }
}

module.exports = {
  DEFAULT_APP_SESSION_LIMIT_SECONDS,
  EXTENDED_APP_SESSION_LIMIT_SECONDS,
  AppSessionTimer,
};
