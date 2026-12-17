import crypto from 'node:crypto';
import { PRIORITIES } from '../queue/priorityQueue.js';

const URL_RE = /(https?:\/\/|www\.|\.[a-z]{2,4}\/)/i;
const REPEAT_CHAR_RE = /(.)\1{7,}/i;

export class VipModule {
  constructor(eventBus, configService, alertsModule, ttsModule) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.alertsModule = alertsModule;
    this.ttsModule = ttsModule;
    this.armed = new Map(); // userLower -> { user, armedAt, expiresAt, timer, giftName, coins }
    this.history = [];
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:chat', (ev) => this.handleChat(ev), 'VipModule');
  }

  maybeArmFromGift(giftEv, totalCoins) {
    const cfg = this.configService.get().vip;
    if (!cfg?.enabled) return false;
    const triggers = (cfg.triggerGifts || ['Donut', 'Doughnut']).map((g) => g.toLowerCase());
    const nameMatch = triggers.includes(String(giftEv.giftName || '').toLowerCase());
    if (!nameMatch) return false;

    return this.armUser(giftEv.user, { giftName: giftEv.giftName, coins: totalCoins });
  }

  armUser(user, meta = {}) {
    const cfg = this.configService.get().vip;
    const key = String(user || '').toLowerCase();
    if (!key) return false;

    const ttlMs = Math.max(10, Number(cfg?.ttlSeconds ?? 300)) * 1000;
    const now = Date.now();
    const existing = this.armed.get(key);

    if (existing) {
      const policy = cfg?.stackPolicy || 'refresh';
      if (policy === 'ignore') {
        this._pushHistory('duplicate_ignored', user, 'Already armed');
        return false;
      }
      clearTimeout(existing.timer);
      const newExpiresAt = policy === 'extend'
        ? Math.min(now + 3600000, existing.expiresAt + ttlMs)
        : now + ttlMs;
      existing.expiresAt = newExpiresAt;
      existing.timer = this._scheduleExpire(key, newExpiresAt - now);
      this._pushHistory('rearmed', user, `Policy=${policy}`);
      this.eventBus.emit('vip:armed', { user, expiresAt: newExpiresAt, rearmed: true });
      return true;
    }

    const expiresAt = now + ttlMs;
    const entry = {
      user,
      armedAt: now,
      expiresAt,
      giftName: meta.giftName || 'Donut',
      coins: meta.coins || 30,
      timer: this._scheduleExpire(key, ttlMs)
    };
    this.armed.set(key, entry);
    this._pushHistory('armed', user, `Armed via ${entry.giftName}`);
    this.eventBus.emit('vip:armed', { user, expiresAt });
    return true;
  }

  _scheduleExpire(key, delayMs) {
    const t = setTimeout(() => {
      const entry = this.armed.get(key);
      if (!entry) return;
      this.armed.delete(key);
      this._pushHistory('expired', entry.user, 'No message sent before expiration');
      this.eventBus.emit('vip:expired', { user: entry.user });
    }, Math.max(50, delayMs));
    t.unref?.();
    return t;
  }

  filterMessage(rawMessage) {
    const vipCfg = this.configService.get().vip || {};
    const ttsCfg = this.configService.get().tts || {};
    let msg = String(rawMessage || '').trim();
    if (!msg) return { ok: false, reason: 'Empty message' };

    const maxLen = Number(vipCfg.maxMessageLength || ttsCfg.maxLength || 220);
    if (msg.length > maxLen) {
      msg = msg.slice(0, maxLen).trim();
    }
    if (ttsCfg.blockUrls !== false && URL_RE.test(msg)) {
      return { ok: false, reason: 'Blocked URL in VIP message' };
    }
    if (ttsCfg.blockRepetition !== false && REPEAT_CHAR_RE.test(msg)) {
      return { ok: false, reason: 'Blocked spam repetition in VIP message' };
    }
    const blocked = (ttsCfg.blockedWords || []).map((w) => String(w).toLowerCase()).filter(Boolean);
    const lower = msg.toLowerCase();
    for (const w of blocked) {
      if (lower.includes(w)) return { ok: false, reason: 'Blocked content filter' };
    }
    return { ok: true, message: msg };
  }

  handleChat(ev) {
    const key = String(ev.user || '').toLowerCase();
    const entry = this.armed.get(key);
    if (!entry) return false;

    // Consume single-use activation immediately
    clearTimeout(entry.timer);
    this.armed.delete(key);

    const check = this.filterMessage(ev.message);
    if (!check.ok) {
      this._pushHistory('filtered', ev.user, check.reason);
      this.eventBus.emit('vip:filtered', { user: ev.user, reason: check.reason });
      return false;
    }

    const vipPayload = {
      id: ev.id || crypto.randomUUID(),
      user: ev.user,
      message: check.message,
      priority: PRIORITIES.VIP,
      expiresAt: entry.expiresAt
    };

    this._pushHistory('consumed', ev.user, check.message);
    this.eventBus.emit('vip:message', vipPayload);

    // Trigger VIP Spotlight Alert
    this.alertsModule?.enqueue({
      id: `vip-alert-${vipPayload.id}`,
      presetId: 'donut-vip-message',
      user: ev.user,
      title: `VIP MESSAGE — ${ev.user}`,
      subtitle: check.message,
      tier: 'vip',
      color: '#ffb703',
      accent: '#fff3b0',
      animation: 'golden-vip',
      sound: 'synth:donut',
      durationMs: 6000,
      position: { x: 50, y: 20 },
      scale: 1.15
    }, PRIORITIES.VIP);

    // Trigger Priority TTS (respecting allowBypassCooldown setting)
    const vipCfg = this.configService.get().vip || {};
    this.ttsModule?.speak({
      id: `vip-tts-${vipPayload.id}`,
      user: ev.user,
      text: `${ev.user} says: ${check.message}`,
      voice: vipCfg.vipVoice,
      priority: PRIORITIES.VIP,
      isVip: true,
      bypassCooldown: Boolean(vipCfg.allowBypassCooldown)
    });

    return true;
  }

  clearAll() {
    for (const entry of this.armed.values()) clearTimeout(entry.timer);
    const count = this.armed.size;
    this.armed.clear();
    this._pushHistory('cleared', 'Killaura', `Cleared ${count} armed VIPs`);
    this.eventBus.emit('vip:cleared', { count });
    return count;
  }

  getState() {
    return {
      armed: Array.from(this.armed.values()).map(({ user, armedAt, expiresAt, giftName, coins }) => ({
        user,
        armedAt,
        expiresAt,
        giftName,
        coins
      })),
      history: this.history.slice(0, 50)
    };
  }

  _pushHistory(action, user, detail) {
    this.history.unshift({ ts: Date.now(), action, user, detail });
    if (this.history.length > 100) this.history.pop();
  }
}
