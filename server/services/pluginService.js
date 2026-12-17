import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { logger } from '../utils/logger.js';

const manifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{2,48}$/),
  name: z.string().min(1).max(80),
  version: z.string().min(1).max(24),
  appVersion: z.string().default('>=1.0.0'),
  entry: z.string().default('index.js'),
  listens: z.array(z.string()).default([]),
  actions: z.array(z.string()).default([]),
  permissions: z.array(z.enum(['emit_overlay_event', 'queue_tts', 'play_sound', 'read_stats'])).default([])
});

export class PluginService {
  constructor(rootDir, eventBus, configService) {
    this.pluginsDir = path.join(rootDir, 'plugins');
    this.eventBus = eventBus;
    this.configService = configService;
    this.plugins = new Map();
    fs.mkdirSync(this.pluginsDir, { recursive: true });
  }

  async discover() {
    this.plugins.clear();
    const enabledIds = new Set(this.configService.get().plugins?.enabled || []);
    const entries = fs.readdirSync(this.pluginsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(this.pluginsDir, entry.name);
      const manifestPath = path.join(dir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;

      try {
        const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const parsed = manifestSchema.safeParse(raw);
        if (!parsed.success) {
          logger.warn('PluginService', `Invalid manifest in ${entry.name}`, {
            issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
          });
          continue;
        }
        const manifest = parsed.data;
        const record = {
          manifest,
          dir,
          enabled: false,
          status: 'disabled',
          error: null,
          unsubscribers: [],
          instance: null
        };
        this.plugins.set(manifest.id, record);
        if (enabledIds.has(manifest.id)) {
          await this.enable(manifest.id);
        }
      } catch (err) {
        logger.error('PluginService', `Failed to load manifest in ${entry.name}`, { error: err?.message });
      }
    }
    return this.list();
  }

  async enable(id) {
    const rec = this.plugins.get(id);
    if (!rec) throw new Error(`Plugin "${id}" not found`);
    if (rec.enabled) return this._serialize(rec);

    const entryPath = path.resolve(rec.dir, rec.manifest.entry);
    if (!entryPath.startsWith(rec.dir) || !fs.existsSync(entryPath)) {
      rec.status = 'error';
      rec.error = 'Plugin entry file missing or outside plugin directory';
      throw new Error(rec.error);
    }

    try {
      const mod = await import(`${pathToFileURL(entryPath).href}?t=${Date.now()}`);
      const api = this._createSandboxedApi(rec.manifest);
      const instance = typeof mod.default === 'function' ? await mod.default(api) : mod;

      for (const evName of rec.manifest.listens) {
        const unsub = this.eventBus.on(evName, (payload) => {
          if (!rec.enabled) return;
          try {
            instance?.onEvent?.(evName, payload);
          } catch (err) {
            rec.error = err?.message || String(err);
            logger.error('PluginService', `Plugin "${id}" error on ${evName}`, { error: rec.error });
          }
        }, `plugin:${id}`);
        rec.unsubscribers.push(unsub);
      }

      rec.instance = instance;
      rec.enabled = true;
      rec.status = 'active';
      rec.error = null;
      this._persistEnabled();
      return this._serialize(rec);
    } catch (err) {
      rec.status = 'error';
      rec.error = err?.message || String(err);
      logger.error('PluginService', `Failed to enable plugin "${id}"`, { error: rec.error });
      throw err;
    }
  }

  async disable(id) {
    const rec = this.plugins.get(id);
    if (!rec) throw new Error(`Plugin "${id}" not found`);
    for (const unsub of rec.unsubscribers) unsub();
    rec.unsubscribers = [];
    try {
      await rec.instance?.dispose?.();
    } catch {
      // Isolate dispose error
    }
    rec.instance = null;
    rec.enabled = false;
    rec.status = 'disabled';
    this._persistEnabled();
    return this._serialize(rec);
  }

  _createSandboxedApi(manifest) {
    const perms = new Set(manifest.permissions);
    return Object.freeze({
      id: manifest.id,
      log: (msg) => logger.info(`Plugin:${manifest.id}`, String(msg)),
      emitOverlayEvent: (text) => {
        if (!perms.has('emit_overlay_event')) throw new Error('Permission denied: emit_overlay_event');
        this.eventBus.emit('overlay:event', { text: String(text).slice(0, 200), source: `plugin:${manifest.id}` });
      },
      queueTts: (text) => {
        if (!perms.has('queue_tts')) throw new Error('Permission denied: queue_tts');
        this.eventBus.emit('tts:request', { user: manifest.name, text: String(text).slice(0, 200), source: `plugin:${manifest.id}` });
      },
      playSound: (soundId) => {
        if (!perms.has('play_sound')) throw new Error('Permission denied: play_sound');
        this.eventBus.emit('soundboard:play', { soundId: String(soundId) });
      }
    });
  }

  _persistEnabled() {
    const enabled = Array.from(this.plugins.values()).filter((p) => p.enabled).map((p) => p.manifest.id);
    this.configService.update({ plugins: { enabled } });
  }

  _serialize(rec) {
    return {
      ...rec.manifest,
      enabled: rec.enabled,
      status: rec.status,
      error: rec.error
    };
  }

  list() {
    return Array.from(this.plugins.values()).map((r) => this._serialize(r));
  }
}
