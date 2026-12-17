import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { logger } from '../utils/logger.js';

export const configSchema = z.object({
  schemaVersion: z.number().int().min(1).default(1),
  activeProfile: z.string().min(1).max(64).default('default'),
  general: z.object({
    performanceMode: z.boolean().default(false),
    compactMode: z.boolean().default(false),
    muteAll: z.boolean().default(false),
    maxParticles: z.number().int().min(0).max(500).default(80),
    defaultUsername: z.string().max(64).default(''),
    dashboardLayout: z.record(z.unknown()).default({})
  }).default({}),
  alerts: z.object({
    volume: z.number().min(0).max(1).default(0.85),
    silentMode: z.boolean().default(false),
    defaultDurationMs: z.number().int().min(500).max(30000).default(4500),
    presets: z.array(z.record(z.unknown())).default([])
  }).default({}),
  vip: z.object({
    enabled: z.boolean().default(true),
    triggerGifts: z.array(z.string()).default(['Donut', 'Doughnut']),
    minCoins: z.number().int().min(1).default(30),
    ttlSeconds: z.number().int().min(10).max(3600).default(300),
    stackPolicy: z.enum(['refresh', 'ignore', 'extend']).default('refresh'),
    maxMessageLength: z.number().int().min(20).max(500).default(220),
    allowBypassCooldown: z.boolean().default(false),
    vipVoice: z.string().default('en-US-AriaNeural')
  }).default({}),
  tts: z.object({
    enabled: z.boolean().default(true),
    engine: z.enum(['edge', 'webspeech']).default('edge'),
    fallbackToWebSpeech: z.boolean().default(true),
    voice: z.string().default('en-US-GuyNeural'),
    rate: z.string().default('+0%'),
    pitch: z.string().default('+0Hz'),
    volume: z.number().min(0).max(1).default(0.9),
    readAllChat: z.boolean().default(false),
    readGifts: z.boolean().default(true),
    minGiftCoins: z.number().int().min(0).default(5),
    maxLength: z.number().int().min(20).max(500).default(220),
    globalCooldownMs: z.number().int().min(0).max(60000).default(1500),
    userCooldownMs: z.number().int().min(0).max(300000).default(8000),
    blockUrls: z.boolean().default(true),
    blockRepetition: z.boolean().default(true),
    blockedWords: z.array(z.string()).default([]),
    subtitlesEnabled: z.boolean().default(true),
    pronunciationMap: z.record(z.string()).default({}),
    voiceRules: z.array(z.record(z.unknown())).default([])
  }).default({}),
  scoreboard: z.object({
    topCount: z.number().int().min(3).max(20).default(5),
    showCoins: z.boolean().default(true),
    showLikes: z.boolean().default(true),
    showSupporters: z.boolean().default(true),
    weights: z.object({
      coin: z.number().min(0).default(10),
      like: z.number().min(0).default(0.1),
      chat: z.number().min(0).default(1),
      share: z.number().min(0).default(15),
      follow: z.number().min(0).default(20)
    }).default({}),
    overtakeSound: z.string().default('synth:overtake')
  }).default({}),
  goals: z.array(z.object({
    id: z.string(),
    title: z.string(),
    type: z.enum(['likes', 'coins', 'follows', 'shares']),
    current: z.number().min(0).default(0),
    target: z.number().min(1).default(1000),
    color: z.string().default('#ff3b6b'),
    enabled: z.boolean().default(true),
    resetPerSession: z.boolean().default(true)
  })).default([]),
  chat: z.object({
    maxMessages: z.number().int().min(3).max(50).default(12),
    messageLifetimeMs: z.number().int().min(3000).max(300000).default(30000),
    compact: z.boolean().default(false),
    largeText: z.boolean().default(false),
    highlightKeywords: z.array(z.string()).default([]),
    burstLimitPerSec: z.number().int().min(1).max(100).default(10)
  }).default({}),
  soundboard: z.object({
    volume: z.number().min(0).max(1).default(0.85),
    maxConcurrent: z.number().int().min(1).max(10).default(3),
    sounds: z.array(z.record(z.unknown())).default([])
  }).default({}),
  interactions: z.array(z.record(z.unknown())).default([]),
  overlays: z.object({
    defaultMode: z.enum(['vertical', 'horizontal']).default('vertical'),
    scenes: z.array(z.record(z.unknown())).default([]),
    layout: z.record(z.record(z.unknown())).default({})
  }).default({}),
  plugins: z.object({
    enabled: z.array(z.string()).default([])
  }).default({}),
  gameChaos: z.object({
    enabled: z.boolean().default(false),
    simulationMode: z.boolean().default(true),
    killSwitchShortcut: z.string().default('F12'),
    allowedProcesses: z.array(z.string()).default([]),
    allowedWindowTitles: z.array(z.string()).default([]),
    maxActionDurationMs: z.number().int().min(100).max(10000).default(5000),
    globalCooldownMs: z.number().int().min(500).max(60000).default(3000),
    actions: z.array(z.record(z.unknown())).default([])
  }).default({})
});

export function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export class ConfigService {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.configDir = path.join(rootDir, 'data', 'config');
    this.defaultPath = path.join(this.configDir, 'default.json');
    this.activePath = path.join(this.configDir, 'config.json');
    this.lkgPath = path.join(this.configDir, 'config.last-known-good.json');
    this.config = null;
    this.listeners = new Set();
    this.load();
  }

  load() {
    fs.mkdirSync(this.configDir, { recursive: true });
    const defaultData = this._readJsonSafe(this.defaultPath) || {};

    if (!fs.existsSync(this.activePath)) {
      const parsed = configSchema.parse(defaultData);
      this.config = parsed;
      atomicWriteJson(this.activePath, parsed);
      atomicWriteJson(this.lkgPath, parsed);
      return this.config;
    }

    const raw = this._readJsonSafe(this.activePath);
    if (raw) {
      const result = configSchema.safeParse(raw);
      if (result.success) {
        this.config = result.data;
        atomicWriteJson(this.lkgPath, this.config);
        return this.config;
      }
      logger.error('ConfigService', 'Active config validation failed, falling back to last-known-good', {
        issues: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
      });
    } else {
      logger.error('ConfigService', 'Active config JSON corrupted, falling back to last-known-good');
    }

    const lkg = this._readJsonSafe(this.lkgPath);
    const fallback = configSchema.safeParse(lkg || defaultData);
    this.config = fallback.success ? fallback.data : configSchema.parse({});
    atomicWriteJson(this.activePath, this.config);
    return this.config;
  }

  get() {
    return this.config;
  }

  getDefaults() {
    const raw = this._readJsonSafe(this.defaultPath) || {};
    return configSchema.parse(raw);
  }

  update(patch) {
    const merged = this._deepMerge(structuredClone(this.config), patch);
    const result = configSchema.safeParse(merged);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`);
      const err = new Error(`Invalid configuration: ${details.join('; ')}`);
      err.validationErrors = details;
      throw err;
    }
    this.config = result.data;
    atomicWriteJson(this.activePath, this.config);
    atomicWriteJson(this.lkgPath, this.config);
    this._notify();
    return this.config;
  }

  replace(fullConfig) {
    const result = configSchema.safeParse(fullConfig);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`);
      const err = new Error(`Invalid configuration: ${details.join('; ')}`);
      err.validationErrors = details;
      throw err;
    }
    this.config = result.data;
    atomicWriteJson(this.activePath, this.config);
    atomicWriteJson(this.lkgPath, this.config);
    this._notify();
    return this.config;
  }

  resetToDefaults() {
    const defaults = this.getDefaults();
    return this.replace(defaults);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    for (const fn of this.listeners) {
      try {
        fn(this.config);
      } catch (err) {
        logger.error('ConfigService', 'Change listener failed', { error: err?.message });
      }
    }
  }

  _readJsonSafe(filePath) {
    try {
      if (!fs.existsSync(filePath)) return null;
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return null;
    }
  }

  _deepMerge(target, source) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return source;
    for (const [key, val] of Object.entries(source)) {
      if (val && typeof val === 'object' && !Array.isArray(val) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
        target[key] = this._deepMerge(target[key], val);
      } else {
        target[key] = val;
      }
    }
    return target;
  }
}
