import { PRIORITIES } from '../queue/priorityQueue.js';

export class GiftsModule {
  constructor(eventBus, configService, alertsModule, vipModule) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.alertsModule = alertsModule;
    this.vipModule = vipModule;
    this.recentGifts = [];
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:gift', (ev) => this.handleGift(ev), 'GiftsModule');
  }

  matchPreset(gift) {
    const presets = this.configService.get().alerts?.presets || [];
    const nameLower = String(gift.giftName || '').toLowerCase();
    const totalCoins = (Number(gift.coins) || 0) * (Number(gift.repeatCount) || 1);

    // 1. Exact name or alias match
    for (const p of presets) {
      if (p.enabled === false) continue;
      if (p.giftName && p.giftName.toLowerCase() === nameLower) return p;
      if (Array.isArray(p.aliases) && p.aliases.some((a) => String(a).toLowerCase() === nameLower)) {
        return p;
      }
    }
    // 2. Coin range match
    for (const p of presets) {
      if (p.enabled === false || p.eventType) continue;
      const min = Number(p.minCoins ?? 0);
      const max = Number(p.maxCoins ?? Infinity);
      if (totalCoins >= min && totalCoins <= max) return p;
    }
    // 3. Fallback generic preset
    return {
      id: 'generic-gift',
      name: gift.giftName,
      tier: totalCoins >= 1000 ? 'epic' : 'common',
      color: '#ff3b6b',
      accent: '#ffd166',
      animation: 'pop-burst',
      sound: 'synth:rose',
      durationMs: this.configService.get().alerts?.defaultDurationMs || 4500,
      titleTemplate: '{user} sent {count}x {giftName}!',
      subtitleTemplate: '{coins} coins'
    };
  }

  handleGift(ev) {
    // Only trigger full alert/VIP on repeatEnd !== false (avoids flooding during active combos)
    if (ev.repeatEnd === false) {
      this.eventBus.emit('gift:combo_progress', ev);
      return;
    }

    const totalCoins = (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1);
    const preset = this.matchPreset(ev);

    const record = {
      id: ev.id,
      ts: Date.now(),
      user: ev.user,
      giftId: ev.giftId,
      giftName: ev.giftName,
      repeatCount: ev.repeatCount,
      coins: totalCoins,
      presetId: preset.id
    };
    this.recentGifts.unshift(record);
    if (this.recentGifts.length > 100) this.recentGifts.pop();

    // Check Donut VIP trigger
    this.vipModule?.maybeArmFromGift(ev, totalCoins);

    // Determine alert priority by coin value
    let priority = PRIORITIES.NORMAL;
    if (totalCoins >= 10000) priority = PRIORITIES.CRITICAL;
    else if (totalCoins >= 1000 || preset.tier === 'vip') priority = PRIORITIES.VIP;
    else if (totalCoins >= 30) priority = PRIORITIES.HIGH;

    const title = this._renderTemplate(preset.titleTemplate || '{user} sent {count}x {giftName}!', {
      user: ev.user,
      count: ev.repeatCount,
      giftName: ev.giftName,
      coins: totalCoins
    });
    const subtitle = this._renderTemplate(preset.subtitleTemplate || '{coins} coins', {
      user: ev.user,
      count: ev.repeatCount,
      giftName: ev.giftName,
      coins: totalCoins
    });

    this.alertsModule.enqueue({
      id: ev.id,
      presetId: preset.id,
      user: ev.user,
      title,
      subtitle,
      tier: preset.tier || 'common',
      color: preset.color || '#ff3b6b',
      accent: preset.accent || '#ffd166',
      animation: preset.animation || 'pop-burst',
      sound: preset.sound || '',
      mediaUrl: preset.mediaUrl || ev.giftPictureUrl || '',
      durationMs: preset.durationMs || 4500,
      position: preset.position || { x: 50, y: 20 },
      scale: preset.scale || 1,
      fontFamily: preset.fontFamily || 'Inter, system-ui, sans-serif',
      coins: totalCoins,
      repeatCount: ev.repeatCount,
      giftName: ev.giftName
    }, priority);
  }

  _renderTemplate(tpl, vars) {
    return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
  }

  getRecent() {
    return this.recentGifts;
  }
}
