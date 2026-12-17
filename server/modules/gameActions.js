import path from 'node:path';
import { execFile } from 'node:child_process';
import { logger } from '../utils/logger.js';

export class GameActionsModule {
  constructor(rootDir, eventBus, configService, options = {}) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.bridgePath = path.join(rootDir, 'server', 'adapters', 'win32', 'inputBridge.ps1');
    this.bridgeRunner = options.bridgeRunner || ((args) => this._runPsBridge(args));
    this.killSwitchEngaged = false;
    this.activeChildren = new Set();
    this.activeTimers = new Set();
    this.lastGlobalAt = 0;
    this.lastActionAt = new Map();
    this.history = [];
  }

  getStatus() {
    const cfg = this.configService.get().gameChaos || {};
    return {
      enabled: Boolean(cfg.enabled) && !this.killSwitchEngaged,
      configEnabled: Boolean(cfg.enabled),
      simulationMode: cfg.simulationMode !== false,
      killSwitchEngaged: this.killSwitchEngaged,
      killSwitchShortcut: cfg.killSwitchShortcut || 'F12',
      allowedProcesses: cfg.allowedProcesses || [],
      allowedWindowTitles: cfg.allowedWindowTitles || [],
      activeActions: this.activeChildren.size + this.activeTimers.size,
      history: this.history.slice(0, 30)
    };
  }

  enable() {
    this.killSwitchEngaged = false;
    this.configService.update({ gameChaos: { enabled: true } });
    logger.warn('GameChaos', 'Game Chaos ARMED by streamer');
    this.eventBus.emit('game:status', this.getStatus());
    return this.getStatus();
  }

  disable() {
    this.configService.update({ gameChaos: { enabled: false } });
    this._abortActive();
    logger.info('GameChaos', 'Game Chaos disabled');
    this.eventBus.emit('game:status', this.getStatus());
    return this.getStatus();
  }

  async triggerKillSwitch(reason = 'manual') {
    this.killSwitchEngaged = true;
    this.configService.update({ gameChaos: { enabled: false } });
    this._abortActive();
    this.eventBus.emit('game:overlay_effect', { effect: 'clear', durationMs: 0 });
    try {
      await this.bridgeRunner(['-Mode', 'ReleaseAll']);
    } catch (err) {
      logger.error('GameChaos', 'Kill Switch ReleaseAll bridge error', { error: err?.message });
    }
    logger.warn('GameChaos', `KILL SWITCH ENGAGED (${reason})`);
    this._record('kill_switch', 'SYSTEM', true, reason);
    this.eventBus.emit('game:kill_switch', { reason, ts: Date.now() });
    this.eventBus.emit('game:status', this.getStatus());
    return this.getStatus();
  }

  async inspectForeground() {
    try {
      return await this.bridgeRunner(['-Mode', 'Inspect']);
    } catch (err) {
      return { error: err?.message || 'Inspect unavailable' };
    }
  }

  async trigger({ action, durationMs = 1500, triggeredBy = 'Viewer', forceSimulate = false }) {
    const cfg = this.configService.get().gameChaos || {};
    if (this.killSwitchEngaged || !cfg.enabled) {
      return { ok: false, error: 'Game Chaos is disabled or Kill Switch is engaged' };
    }

    const actionDef = (cfg.actions || []).find((a) => a.id === action);
    if (!actionDef || actionDef.enabled === false) {
      return { ok: false, error: `Action "${action}" is not allowed or disabled` };
    }

    const now = Date.now();
    const globalCd = Number(cfg.globalCooldownMs ?? 3000);
    if (now - this.lastGlobalAt < globalCd) {
      return { ok: false, error: 'Game Chaos global cooldown active' };
    }
    const actionCd = Number(actionDef.cooldownMs ?? 3000);
    if (now - (this.lastActionAt.get(action) || 0) < actionCd) {
      return { ok: false, error: `Action "${action}" cooldown active` };
    }

    const maxDur = Math.min(10000, Number(cfg.maxActionDurationMs ?? 5000));
    const clampedDuration = Math.max(100, Math.min(maxDur, Number(durationMs || actionDef.durationMs || 1000)));
    this.lastGlobalAt = now;
    this.lastActionAt.set(action, now);

    // Safe overlay-only effect (never obscures desktop or Kill Switch)
    if (actionDef.key === 'OVERLAY_ONLY' || action === 'blindness_overlay') {
      this.eventBus.emit('game:overlay_effect', {
        effect: 'blindness',
        durationMs: clampedDuration,
        triggeredBy
      });
      this.eventBus.emit('game:action', { action, durationMs: clampedDuration, triggeredBy, simulated: false });
      this._record(action, triggeredBy, true, 'Overlay-only effect');
      return { ok: true, mode: 'overlay', durationMs: clampedDuration };
    }

    // Simulation mode check
    if (cfg.simulationMode !== false || forceSimulate) {
      this.eventBus.emit('game:action', { action, durationMs: clampedDuration, triggeredBy, simulated: true });
      this._record(action, triggeredBy, true, `Simulated (${clampedDuration}ms)`);
      return { ok: true, mode: 'simulation', durationMs: clampedDuration };
    }

    // Real Win32 input requires non-empty process whitelist
    const allowedProcs = (cfg.allowedProcesses || []).filter(Boolean);
    if (allowedProcs.length === 0) {
      this._record(action, triggeredBy, false, 'Blocked: no allowed processes configured');
      return { ok: false, error: 'Blocked: configure allowedProcesses whitelist first' };
    }

    const allowedTitles = (cfg.allowedWindowTitles || []).filter(Boolean);
    try {
      const res = await this.bridgeRunner([
        '-Mode', 'PressKey',
        '-Key', String(actionDef.key),
        '-DurationMs', String(clampedDuration),
        '-AllowedProcesses', allowedProcs.join(','),
        '-AllowedTitles', allowedTitles.join(',')
      ]);
      if (!res?.ok) {
        this._record(action, triggeredBy, false, res?.error || 'Blocked by foreground check');
        return { ok: false, error: res?.error || 'Blocked by foreground window whitelist' };
      }
      this.eventBus.emit('game:action', { action, durationMs: clampedDuration, triggeredBy, simulated: false });
      this._record(action, triggeredBy, true, `Executed on ${res.process}`);
      return { ok: true, mode: 'live', ...res };
    } catch (err) {
      this._record(action, triggeredBy, false, err?.message || 'Bridge error');
      return { ok: false, error: err?.message || 'Win32 input bridge error' };
    }
  }

  _abortActive() {
    for (const child of this.activeChildren) {
      try { child.kill(); } catch {}
    }
    this.activeChildren.clear();
    for (const t of this.activeTimers) clearTimeout(t);
    this.activeTimers.clear();
  }

  _runPsBridge(extraArgs) {
    return new Promise((resolve, reject) => {
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.bridgePath, ...extraArgs];
      const child = execFile('powershell.exe', args, { timeout: 12000 }, (err, stdout, stderr) => {
        this.activeChildren.delete(child);
        if (err) return reject(new Error(stderr?.trim() || err.message));
        try {
          resolve(JSON.parse(stdout.trim() || '{}'));
        } catch {
          resolve({ ok: false, error: stdout.trim() || 'Invalid bridge response' });
        }
      });
      this.activeChildren.add(child);
    });
  }

  _record(action, triggeredBy, ok, detail) {
    this.history.unshift({ ts: Date.now(), action, triggeredBy, ok, detail });
    if (this.history.length > 50) this.history.pop();
  }
}
