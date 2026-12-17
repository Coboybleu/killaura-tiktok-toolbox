import crypto from 'node:crypto';
import { logger } from '../utils/logger.js';

export const PRIORITIES = {
  CRITICAL: 100,
  VIP: 80,
  HIGH: 60,
  NORMAL: 40,
  LOW: 20
};

export class PriorityQueue {
  constructor(name, options = {}) {
    this.name = name;
    this.maxSize = options.maxSize ?? 100;
    this.onProcess = options.onProcess || (async () => {});
    this.onStateChange = options.onStateChange || (() => {});
    this.items = [];
    this.paused = false;
    this.current = null;
    this.currentStartedAt = null;
    this.processing = false;
    this.seq = 0;
    this.dropped = 0;
    this.processed = 0;
    this._skipResolver = null;
  }

  enqueue(data, priority = PRIORITIES.NORMAL) {
    const item = {
      id: data?.id || crypto.randomUUID(),
      priority: Number(priority) || PRIORITIES.NORMAL,
      seq: ++this.seq,
      enqueuedAt: Date.now(),
      data
    };

    if (this.items.length >= this.maxSize) {
      // Drop lowest-priority oldest item if incoming has higher priority, else drop incoming
      let lowestIdx = -1;
      for (let i = 0; i < this.items.length; i++) {
        if (lowestIdx === -1 || this.items[i].priority < this.items[lowestIdx].priority) {
          lowestIdx = i;
        }
      }
      if (lowestIdx !== -1 && item.priority > this.items[lowestIdx].priority) {
        this.items.splice(lowestIdx, 1);
        this.dropped += 1;
      } else {
        this.dropped += 1;
        logger.warn(`Queue:${this.name}`, 'Queue full, dropping item', { maxSize: this.maxSize });
        this._notify();
        return null;
      }
    }

    this.items.push(item);
    this.items.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
    this._notify();
    this._pump();
    return item;
  }

  pause() {
    this.paused = true;
    this._notify();
  }

  resume() {
    this.paused = false;
    this._notify();
    this._pump();
  }

  skipCurrent(reason = 'manual') {
    if (!this.current) return false;
    logger.info(`Queue:${this.name}`, `Skipping current item (${reason})`, { id: this.current.id });
    if (this._skipResolver) {
      const resolve = this._skipResolver;
      this._skipResolver = null;
      resolve({ skipped: true, reason });
    }
    return true;
  }

  purge() {
    const count = this.items.length;
    this.items = [];
    this.skipCurrent('purge');
    this._notify();
    return count;
  }

  async _pump() {
    if (this.processing || this.paused) return;
    if (this.items.length === 0) return;

    this.processing = true;
    while (!this.paused && this.items.length > 0) {
      const item = this.items.shift();
      this.current = item;
      this.currentStartedAt = Date.now();
      this._notify();

      try {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            this._skipResolver = null;
            resolve();
          };
          this._skipResolver = finish;

          Promise.resolve(this.onProcess(item, finish))
            .then(() => finish())
            .catch((err) => {
              logger.error(`Queue:${this.name}`, 'Item processing error', {
                id: item.id,
                error: err?.message || String(err)
              });
              finish();
            });
        });
        this.processed += 1;
      } finally {
        this.current = null;
        this.currentStartedAt = null;
        this._skipResolver = null;
        this._notify();
      }
    }
    this.processing = false;
  }

  getState() {
    return {
      name: this.name,
      paused: this.paused,
      size: this.items.length,
      maxSize: this.maxSize,
      current: this.current ? { id: this.current.id, priority: this.current.priority, startedAt: this.currentStartedAt } : null,
      processed: this.processed,
      dropped: this.dropped
    };
  }

  _notify() {
    try {
      this.onStateChange(this.getState());
    } catch {
      // Ignore state listener errors
    }
  }
}
