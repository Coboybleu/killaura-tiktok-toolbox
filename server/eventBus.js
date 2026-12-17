import crypto from 'node:crypto';
import { logger } from './utils/logger.js';

export const SCHEMA_VERSION = 1;

export class EventBus {
  constructor() {
    this.handlers = new Map();
    this.wildcardHandlers = new Set();
    this.stats = {
      emitted: 0,
      errors: 0,
      perEvent: new Map(),
      lastEmittedAt: null
    };
  }

  on(eventName, handler, owner = 'unknown') {
    if (typeof handler !== 'function') {
      throw new TypeError(`EventBus handler for "${eventName}" must be a function`);
    }
    if (eventName === '*') {
      const entry = { handler, owner };
      this.wildcardHandlers.add(entry);
      return () => this.wildcardHandlers.delete(entry);
    }
    if (!this.handlers.has(eventName)) {
      this.handlers.set(eventName, new Set());
    }
    const entry = { handler, owner };
    this.handlers.get(eventName).add(entry);
    return () => {
      const set = this.handlers.get(eventName);
      if (set) set.delete(entry);
    };
  }

  emit(eventName, payload = {}) {
    const envelope = {
      id: payload?.id || crypto.randomUUID(),
      v: SCHEMA_VERSION,
      ts: Date.now(),
      ...payload
    };

    this.stats.emitted += 1;
    this.stats.lastEmittedAt = envelope.ts;
    this.stats.perEvent.set(eventName, (this.stats.perEvent.get(eventName) || 0) + 1);

    const targets = this.handlers.get(eventName);
    if (targets) {
      for (const { handler, owner } of targets) {
        this._invokeSafe(eventName, owner, handler, envelope);
      }
    }

    for (const { handler, owner } of this.wildcardHandlers) {
      this._invokeSafe('*', owner, handler, { eventName, payload: envelope });
    }

    return envelope;
  }

  _invokeSafe(eventName, owner, handler, data) {
    try {
      const res = handler(data);
      if (res && typeof res.then === 'function') {
        res.catch((err) => {
          this.stats.errors += 1;
          logger.error('EventBus', `Async handler error in ${owner} for ${eventName}`, {
            error: err?.message || String(err)
          });
        });
      }
    } catch (err) {
      this.stats.errors += 1;
      logger.error('EventBus', `Sync handler error in ${owner} for ${eventName}`, {
        error: err?.message || String(err)
      });
    }
  }

  getStats() {
    return {
      emitted: this.stats.emitted,
      errors: this.stats.errors,
      lastEmittedAt: this.stats.lastEmittedAt,
      perEvent: Object.fromEntries(this.stats.perEvent.entries())
    };
  }
}
