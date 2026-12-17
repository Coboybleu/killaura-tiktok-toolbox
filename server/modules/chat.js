export class ChatModule {
  constructor(eventBus, configService) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.recent = [];
    this.windowStart = Date.now();
    this.windowCount = 0;
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:chat', (ev) => {
      const cfg = this.configService.get().chat || {};
      const now = Date.now();
      if (now - this.windowStart >= 1000) {
        this.windowStart = now;
        this.windowCount = 0;
      }
      this.windowCount += 1;
      const limit = Math.max(1, Number(cfg.burstLimitPerSec ?? 10));
      if (this.windowCount > limit && !ev.isMod && !ev.isVip) {
        return; // Burst protection drops excess normal messages
      }

      const keywords = (cfg.highlightKeywords || []).map((k) => String(k).toLowerCase()).filter(Boolean);
      const msgLower = String(ev.message || '').toLowerCase();
      const highlighted = keywords.some((k) => msgLower.includes(k));

      const item = {
        ...ev,
        highlighted,
        receivedAt: now
      };
      this.recent.push(item);
      const max = Math.max(5, Number(cfg.maxMessages ?? 12));
      if (this.recent.length > max * 2) {
        this.recent.splice(0, this.recent.length - max * 2);
      }
      this.eventBus.emit('chat:display', item);
    }, 'ChatModule');
  }

  getRecent() {
    return this.recent;
  }
}
