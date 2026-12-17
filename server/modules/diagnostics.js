import os from 'node:os';
import { logger } from '../utils/logger.js';

export class DiagnosticsModule {
  constructor(eventBus, deps = {}) {
    this.eventBus = eventBus;
    this.deps = deps;
    this.startedAt = Date.now();
    this.timer = null;
  }

  getHealth() {
    const mem = process.memoryUsage();
    return {
      status: 'ok',
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      nodeVersion: process.version,
      platform: `${os.platform()} ${os.release()}`,
      memory: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024)
      },
      eventBus: this.eventBus.getStats(),
      queue: {
        alerts: this.deps.alertsModule?.getState() || null,
        tts: this.deps.ttsModule?.getState() || null
      },
      watchdog: this.deps.watchdog?.getStats() || null,
      tiktok: this.deps.tiktokAdapter?.getStatus() || null,
      gameChaos: this.deps.gameActionsModule?.getStatus() || null,
      modules: {
        alerts: 'active',
        tts: 'active',
        vip: 'active',
        scoreboard: 'active',
        goals: 'active',
        interactions: 'active',
        soundboard: 'active',
        gameChaos: this.deps.gameActionsModule?.getStatus().enabled ? 'armed' : 'disabled'
      }
    };
  }

  startHeartbeat(intervalMs = 5000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.eventBus.emit('system:health', this.getHealth());
    }, intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  exportReport() {
    return {
      generatedAt: new Date().toISOString(),
      health: this.getHealth(),
      recentLogs: logger.getRecent(150)
    };
  }
}
