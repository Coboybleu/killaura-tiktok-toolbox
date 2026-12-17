import { logger } from '../utils/logger.js';

export class QueueWatchdog {
  constructor(checkIntervalMs = 2000) {
    this.checkIntervalMs = checkIntervalMs;
    this.targets = new Map();
    this.timer = null;
    this.recoveries = 0;
  }

  watch(queue, maxItemDurationMs = 30000) {
    this.targets.set(queue.name, { queue, maxItemDurationMs });
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), this.checkIntervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  check() {
    const now = Date.now();
    for (const [name, { queue, maxItemDurationMs }] of this.targets.entries()) {
      if (queue.current && queue.currentStartedAt) {
        const elapsed = now - queue.currentStartedAt;
        if (elapsed > maxItemDurationMs) {
          this.recoveries += 1;
          logger.warn('Watchdog', `Queue "${name}" item stuck for ${elapsed}ms (> ${maxItemDurationMs}ms). Force skipping.`, {
            itemId: queue.current.id
          });
          queue.skipCurrent('watchdog-timeout');
        }
      }
    }
  }

  getStats() {
    return {
      running: Boolean(this.timer),
      watchedQueues: Array.from(this.targets.keys()),
      recoveries: this.recoveries
    };
  }
}
