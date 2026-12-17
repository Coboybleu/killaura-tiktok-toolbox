export class ReconnectController {
  constructor(options = {}) {
    this.baseDelayMs = options.baseDelayMs ?? 2000;
    this.maxDelayMs = options.maxDelayMs ?? 60000;
    this.maxAttempts = options.maxAttempts ?? 10;
    this.attempt = 0;
    this.timer = null;
    this.stopped = false;
  }

  reset() {
    this.attempt = 0;
    this.stopped = false;
    this.cancel();
  }

  cancel() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  stop() {
    this.stopped = true;
    this.cancel();
  }

  schedule(fn) {
    if (this.stopped) return null;
    if (this.attempt >= this.maxAttempts) return null;
    this.attempt += 1;
    const exp = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, this.attempt - 1));
    const jitter = Math.floor(Math.random() * Math.min(1500, exp * 0.25));
    const delayMs = exp + jitter;
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.stopped) fn(this.attempt);
    }, delayMs);
    this.timer.unref?.();
    return { attempt: this.attempt, delayMs };
  }
}
