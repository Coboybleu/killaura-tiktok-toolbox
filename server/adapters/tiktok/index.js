import { logger } from '../../utils/logger.js';
import {
  Deduplicator,
  normalizeChat,
  normalizeGift,
  normalizeLike,
  normalizeFollow,
  normalizeShare,
  normalizeViewers
} from './normalizer.js';
import { ReconnectController } from './reconnect.js';

export class TikTokAdapter {
  constructor(eventBus, options = {}) {
    this.eventBus = eventBus;
    this.dedup = new Deduplicator(15000, 3000);
    this.reconnect = new ReconnectController(options.reconnect);
    this.connection = null;
    this.availableGifts = [];
    this.likeBuffer = new Map();
    this.likeFlushTimer = null;
    this.state = {
      connected: false,
      connecting: false,
      username: '',
      roomId: null,
      viewerCount: null,
      lastError: null
    };
  }

  getStatus() {
    return { ...this.state, catalogSize: this.availableGifts.length };
  }

  getAvailableGifts() {
    return this.availableGifts;
  }

  async connect(rawUsername) {
    const username = String(rawUsername || '').trim().replace(/^@/, '');
    if (!username) throw new Error('TikTok username is required');

    await this.disconnect(false);
    this.reconnect.reset();
    this.state.username = username;
    this.state.connecting = true;
    this.state.lastError = null;
    this._emitStatus();

    await this._openConnection(username);
    return this.getStatus();
  }

  async _openConnection(username) {
    let WebcastPushConnection;
    try {
      const mod = await import('tiktok-live-connector');
      WebcastPushConnection = mod.WebcastPushConnection || mod.TikTokLiveConnection;
    } catch (err) {
      this.state.connecting = false;
      this.state.lastError = `tiktok-live-connector unavailable: ${err?.message}`;
      this._emitStatus();
      throw new Error(this.state.lastError);
    }

    const conn = new WebcastPushConnection(username, {
      processInitialData: false,
      enableExtendedGiftInfo: true,
      requestPollingIntervalMs: 2000
    });
    this.connection = conn;

    conn.on('chat', (data) => {
      const norm = normalizeChat(data);
      if (this.dedup.isDuplicate(`chat:${norm.id}`)) return;
      this.eventBus.emit('tiktok:chat', norm);
    });

    conn.on('gift', (data) => {
      const norm = normalizeGift(data);
      const dedupKey = `gift:${norm.id}:${norm.repeatCount}:${norm.repeatEnd}`;
      if (this.dedup.isDuplicate(dedupKey)) return;
      this.eventBus.emit('tiktok:gift', norm);
    });

    conn.on('like', (data) => {
      const norm = normalizeLike(data);
      this._bufferLike(norm);
    });

    conn.on('follow', (data) => {
      const norm = normalizeFollow(data);
      if (this.dedup.isDuplicate(`follow:${norm.user}`)) return;
      this.eventBus.emit('tiktok:follow', norm);
    });

    conn.on('share', (data) => {
      const norm = normalizeShare(data);
      if (this.dedup.isDuplicate(`share:${norm.id}`)) return;
      this.eventBus.emit('tiktok:share', norm);
    });

    conn.on('roomUser', (data) => {
      const norm = normalizeViewers(data);
      this.state.viewerCount = norm.viewerCount;
      this.eventBus.emit('tiktok:viewers', norm);
      this._emitStatus();
    });

    conn.on('streamEnd', () => {
      logger.warn('TikTokAdapter', `Stream ended for @${username}`);
      this.state.connected = false;
      this.state.connecting = false;
      this._emitStatus();
    });

    conn.on('disconnected', () => {
      if (!this.state.connected) return;
      logger.warn('TikTokAdapter', `Disconnected from @${username}`);
      this.state.connected = false;
      this._emitStatus();
      this._scheduleReconnect(username);
    });

    conn.on('error', (err) => {
      logger.error('TikTokAdapter', 'Connection error', { error: err?.message || String(err) });
      this.state.lastError = err?.message || 'TikTok connection error';
      this._emitStatus();
    });

    try {
      const roomState = await conn.connect();
      this.state.connected = true;
      this.state.connecting = false;
      this.state.roomId = roomState?.roomId || null;
      this.state.lastError = null;
      this.reconnect.reset();
      logger.info('TikTokAdapter', `Connected to @${username}`, { roomId: this.state.roomId });
      this._emitStatus();

      try {
        if (typeof conn.getAvailableGifts === 'function') {
          const gifts = await conn.getAvailableGifts();
          if (Array.isArray(gifts)) {
            this.availableGifts = gifts.map((g) => ({
              id: g.id,
              name: g.name,
              coins: g.diamond_count ?? g.diamondCount ?? 0,
              icon: g.image?.url_list?.[0] || ''
            }));
          }
        }
      } catch (giftErr) {
        logger.debug('TikTokAdapter', 'Could not fetch dynamic gift catalog', { error: giftErr?.message });
      }
    } catch (err) {
      this.state.connected = false;
      this.state.connecting = false;
      this.state.lastError = err?.message || 'Failed to connect to TikTok Live';
      this._emitStatus();
      this._scheduleReconnect(username);
      throw err;
    }
  }

  _scheduleReconnect(username) {
    const info = this.reconnect.schedule(async (attempt) => {
      logger.info('TikTokAdapter', `Reconnect attempt #${attempt} for @${username}`);
      this.state.connecting = true;
      this._emitStatus();
      try {
        await this._openConnection(username);
      } catch {
        // ReconnectController will schedule next retry
      }
    });
    if (info) {
      logger.info('TikTokAdapter', `Scheduled reconnect #${info.attempt} in ${info.delayMs}ms`);
    }
  }

  _bufferLike(norm) {
    const prev = this.likeBuffer.get(norm.user);
    if (prev) {
      prev.likeCount += norm.likeCount;
      if (norm.totalLikes !== null) prev.totalLikes = norm.totalLikes;
    } else {
      this.likeBuffer.set(norm.user, { ...norm });
    }
    if (!this.likeFlushTimer) {
      this.likeFlushTimer = setTimeout(() => {
        this.likeFlushTimer = null;
        for (const item of this.likeBuffer.values()) {
          this.eventBus.emit('tiktok:like', item);
        }
        this.likeBuffer.clear();
      }, 600);
      this.likeFlushTimer.unref?.();
    }
  }

  async disconnect(emit = true) {
    this.reconnect.stop();
    if (this.likeFlushTimer) {
      clearTimeout(this.likeFlushTimer);
      this.likeFlushTimer = null;
      this.likeBuffer.clear();
    }
    if (this.connection) {
      try {
        this.connection.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.connection = null;
    }
    this.state.connected = false;
    this.state.connecting = false;
    this.state.roomId = null;
    if (emit) this._emitStatus();
  }

  _emitStatus() {
    this.eventBus.emit('tiktok:status', this.getStatus());
  }
}
