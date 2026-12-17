import { PriorityQueue, PRIORITIES } from '../queue/priorityQueue.js';

export class AlertsModule {
  constructor(eventBus, configService, watchdog) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.queue = new PriorityQueue('alerts', {
      maxSize: 60,
      onProcess: (item, done) => this._play(item, done),
      onStateChange: (state) => this.eventBus.emit('queue:state', state)
    });
    watchdog?.watch(this.queue, 25000);
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:follow', (ev) => this._handleSocial('follow', ev), 'AlertsModule');
    this.eventBus.on('tiktok:share', (ev) => this._handleSocial('share', ev), 'AlertsModule');
  }

  _handleSocial(eventType, ev) {
    const presets = this.configService.get().alerts?.presets || [];
    const preset = presets.find((p) => p.eventType === eventType && p.enabled !== false);
    if (!preset) return;
    const title = String(preset.titleTemplate || '{user}').replace(/\{user\}/g, ev.user);
    const subtitle = String(preset.subtitleTemplate || '').replace(/\{user\}/g, ev.user);
    this.enqueue({
      id: ev.id,
      presetId: preset.id,
      user: ev.user,
      title,
      subtitle,
      tier: preset.tier || 'social',
      color: preset.color || '#2ec4b6',
      accent: preset.accent || '#cbf3f0',
      animation: preset.animation || 'slide-glow',
      sound: preset.sound || '',
      mediaUrl: preset.mediaUrl || '',
      durationMs: preset.durationMs || 3200,
      position: preset.position || { x: 50, y: 24 },
      scale: preset.scale || 1,
      fontFamily: preset.fontFamily || 'Inter, system-ui, sans-serif'
    }, PRIORITIES.LOW);
  }

  enqueue(alertPayload, priority = PRIORITIES.NORMAL) {
    return this.queue.enqueue(alertPayload, priority);
  }

  async _play(item, done) {
    const cfg = this.configService.get();
    const general = cfg.general || {};
    const alertsCfg = cfg.alerts || {};
    const durationMs = Math.max(800, Math.min(20000, Number(item.data.durationMs) || 4000));

    const payload = {
      ...item.data,
      durationMs,
      volume: (general.muteAll || alertsCfg.silentMode) ? 0 : (alertsCfg.volume ?? 0.85),
      performanceMode: Boolean(general.performanceMode),
      maxParticles: Number(general.maxParticles ?? 80)
    };

    this.eventBus.emit('alert:play', payload);

    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve();
        done();
      }, durationMs + 250);
      timer.unref?.();
    });
  }

  pause() { this.queue.pause(); }
  resume() { this.queue.resume(); }
  skip() { return this.queue.skipCurrent('manual'); }
  purge() { return this.queue.purge(); }
  getState() { return this.queue.getState(); }
}
