import crypto from 'node:crypto';
import { PriorityQueue, PRIORITIES } from '../queue/priorityQueue.js';
import { logger } from '../utils/logger.js';

const URL_RE = /(https?:\/\/|www\.|\.[a-z]{2,4}\/)/i;
const REPEAT_CHAR_RE = /(.)\1{7,}/i;

export class TtsModule {
  constructor(eventBus, configService, watchdog, options = {}) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.synthesizer = options.synthesizer || null; // Injectable for tests
    this.lastGlobalAt = 0;
    this.lastUserAt = new Map();
    this.queue = new PriorityQueue('tts', {
      maxSize: 50,
      onProcess: (item, done) => this._processItem(item, done),
      onStateChange: (state) => this.eventBus.emit('queue:state', state)
    });
    watchdog?.watch(this.queue, 30000);
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:chat', (ev) => {
      const cfg = this.configService.get().tts;
      if (!cfg?.enabled || !cfg.readAllChat) return;
      this.speak({ user: ev.user, text: `${ev.user} says ${ev.message}`, priority: PRIORITIES.NORMAL });
    }, 'TtsModule');

    this.eventBus.on('tiktok:gift', (ev) => {
      const cfg = this.configService.get().tts;
      if (!cfg?.enabled || !cfg.readGifts || ev.repeatEnd === false) return;
      const totalCoins = (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1);
      if (totalCoins < (cfg.minGiftCoins ?? 5)) return;
      this.speak({
        user: ev.user,
        text: `${ev.user} sent ${ev.repeatCount} ${ev.giftName}`,
        priority: totalCoins >= 1000 ? PRIORITIES.HIGH : PRIORITIES.NORMAL,
        giftName: ev.giftName
      });
    }, 'TtsModule');

    this.eventBus.on('tts:request', (req) => {
      this.speak(req);
    }, 'TtsModule');
  }

  filterAndPrepareText(rawText) {
    const cfg = this.configService.get().tts || {};
    let text = String(rawText || '').trim();
    if (!text) return { ok: false, reason: 'Empty text' };

    if (cfg.blockUrls !== false && URL_RE.test(text)) {
      return { ok: false, reason: 'Blocked URL' };
    }
    if (cfg.blockRepetition !== false && REPEAT_CHAR_RE.test(text)) {
      return { ok: false, reason: 'Blocked spam repetition' };
    }
    const lower = text.toLowerCase();
    for (const word of cfg.blockedWords || []) {
      const w = String(word).trim().toLowerCase();
      if (w && lower.includes(w)) {
        return { ok: false, reason: 'Blocked word' };
      }
    }

    // Apply custom pronunciation dictionary
    const dict = cfg.pronunciationMap || {};
    for (const [term, replacement] of Object.entries(dict)) {
      if (!term) continue;
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), String(replacement));
    }

    const maxLen = Math.max(20, Number(cfg.maxLength || 220));
    if (text.length > maxLen) text = text.slice(0, maxLen).trim();

    return { ok: true, text };
  }

  speak(req) {
    const cfg = this.configService.get().tts;
    if (!cfg?.enabled) return { ok: false, reason: 'TTS disabled' };

    const now = Date.now();
    const userKey = String(req.user || 'anonymous').toLowerCase();
    const bypass = Boolean(req.bypassCooldown);

    if (!bypass) {
      const globalCd = Number(cfg.globalCooldownMs ?? 1500);
      if (now - this.lastGlobalAt < globalCd) {
        return { ok: false, reason: 'Global cooldown active' };
      }
      const userCd = Number(cfg.userCooldownMs ?? 8000);
      const lastUser = this.lastUserAt.get(userKey) || 0;
      if (now - lastUser < userCd) {
        return { ok: false, reason: 'User cooldown active' };
      }
    }

    const prepared = this.filterAndPrepareText(req.text);
    if (!prepared.ok) {
      logger.debug('TtsModule', `Filtered TTS from ${req.user}: ${prepared.reason}`);
      return prepared;
    }

    this.lastGlobalAt = now;
    this.lastUserAt.set(userKey, now);

    const voice = this._resolveVoice(req, cfg);
    const item = this.queue.enqueue({
      id: req.id || crypto.randomUUID(),
      user: req.user || 'System',
      text: prepared.text,
      voice,
      rate: cfg.rate || '+0%',
      pitch: cfg.pitch || '+0Hz',
      isVip: Boolean(req.isVip)
    }, req.priority ?? PRIORITIES.NORMAL);

    return { ok: Boolean(item), id: item?.id };
  }

  _resolveVoice(req, cfg) {
    if (req.voice) return req.voice;
    const rules = Array.isArray(cfg.voiceRules) ? cfg.voiceRules : [];
    for (const r of rules) {
      if (r.user && String(r.user).toLowerCase() === String(req.user || '').toLowerCase()) return r.voice;
      if (r.giftName && String(r.giftName).toLowerCase() === String(req.giftName || '').toLowerCase()) return r.voice;
    }
    return cfg.voice || 'en-US-GuyNeural';
  }

  async _synthesizeEdge(text, voice, rate, pitch) {
    if (this.synthesizer) {
      return this.synthesizer({ text, voice, rate, pitch });
    }
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate, pitch });
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async _processItem(item, done) {
    const cfg = this.configService.get();
    const ttsCfg = cfg.tts || {};
    const muteAll = Boolean(cfg.general?.muteAll);
    const volume = muteAll ? 0 : (ttsCfg.volume ?? 0.9);

    let engineUsed = ttsCfg.engine || 'edge';
    let audioBase64 = null;

    if (engineUsed === 'edge') {
      try {
        const buf = await Promise.race([
          this._synthesizeEdge(item.data.text, item.data.voice, item.data.rate, item.data.pitch),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Edge TTS timeout')), 8000))
        ]);
        if (buf && buf.length > 0) {
          audioBase64 = buf.toString('base64');
        }
      } catch (err) {
        logger.warn('TtsModule', `Edge TTS failed, falling back to Web Speech API`, { error: err?.message });
        engineUsed = ttsCfg.fallbackToWebSpeech !== false ? 'webspeech' : 'none';
      }
    }

    const estimatedDurationMs = Math.max(2000, Math.min(18000, item.data.text.length * 75 + 1200));

    this.eventBus.emit('tts:speak', {
      id: item.id,
      user: item.data.user,
      text: item.data.text,
      voice: item.data.voice,
      isVip: item.data.isVip,
      volume,
      engine: engineUsed,
      audioBase64,
      subtitlesEnabled: ttsCfg.subtitlesEnabled !== false,
      estimatedDurationMs
    });

    await new Promise((resolve) => {
      const t = setTimeout(() => {
        resolve();
        done();
      }, estimatedDurationMs);
      t.unref?.();
    });
  }

  pause() { this.queue.pause(); }
  resume() { this.queue.resume(); }
  skip() {
    this.eventBus.emit('tts:stop', { reason: 'skip' });
    return this.queue.skipCurrent('manual');
  }
  purge() {
    this.eventBus.emit('tts:stop', { reason: 'purge' });
    return this.queue.purge();
  }
  getState() { return this.queue.getState(); }
}
