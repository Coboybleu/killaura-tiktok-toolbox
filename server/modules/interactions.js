import { PRIORITIES } from '../queue/priorityQueue.js';

export class InteractionsModule {
  constructor(eventBus, configService, deps = {}) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.deps = deps; // { alertsModule, ttsModule, soundboardModule, goalsModule, gameActionsModule }
    this.lastTriggeredAt = new Map();
    this.repeatCounts = new Map();
    this.history = [];
    this._bind();
  }

  _bind() {
    this.eventBus.on('tiktok:gift', (ev) => {
      if (ev.repeatEnd === false) return;
      this.evaluate('gift', ev);
    }, 'InteractionsModule');
    this.eventBus.on('tiktok:chat', (ev) => this.evaluate('chat', ev), 'InteractionsModule');
    this.eventBus.on('tiktok:follow', (ev) => this.evaluate('follow', ev), 'InteractionsModule');
    this.eventBus.on('tiktok:share', (ev) => this.evaluate('share', ev), 'InteractionsModule');
    this.eventBus.on('tiktok:like', (ev) => this.evaluate('like', ev), 'InteractionsModule');
    this.eventBus.on('vip:message', (ev) => this.evaluate('vip', ev), 'InteractionsModule');
  }

  evaluate(sourceType, ev) {
    const rules = (this.configService.get().interactions || [])
      .filter((r) => r && r.enabled !== false)
      .sort((a, b) => (Number(b.priority) || 40) - (Number(a.priority) || 40));

    const triggered = [];
    for (const rule of rules) {
      if (!this._matches(rule.trigger, sourceType, ev)) continue;
      const res = this.executeRule(rule, ev, false);
      if (res.ok) triggered.push(rule.id);
    }
    return triggered;
  }

  _matches(trigger, sourceType, ev) {
    if (!trigger || !trigger.type) return false;
    switch (trigger.type) {
      case 'gift':
        return sourceType === 'gift' &&
          String(ev.giftName || '').toLowerCase() === String(trigger.giftName || '').toLowerCase();
      case 'coin_threshold': {
        if (sourceType !== 'gift') return false;
        const total = (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1);
        return total >= Number(trigger.minCoins || 1);
      }
      case 'follow':
        return sourceType === 'follow';
      case 'share':
        return sourceType === 'share';
      case 'likes':
        return sourceType === 'like' && Number(ev.likeCount || 0) >= Number(trigger.minLikes || 1);
      case 'chat_command': {
        if (sourceType !== 'chat') return false;
        const cmd = String(trigger.command || '').trim().toLowerCase();
        if (!cmd) return false;
        const msg = String(ev.message || '').trim().toLowerCase();
        return msg === cmd || msg.startsWith(`${cmd} `);
      }
      case 'vip':
        return sourceType === 'vip';
      case 'manual':
        return sourceType === 'manual';
      default:
        return false;
    }
  }

  executeRule(rule, ev = {}, ignoreLimits = false) {
    const now = Date.now();
    if (!ignoreLimits) {
      const cd = Number(rule.cooldownMs || 0);
      const last = this.lastTriggeredAt.get(rule.id) || 0;
      if (cd > 0 && now - last < cd) {
        return { ok: false, reason: 'cooldown' };
      }
      const maxRepeats = Number(rule.maxRepeats || 0);
      const count = this.repeatCounts.get(rule.id) || 0;
      if (maxRepeats > 0 && count >= maxRepeats) {
        return { ok: false, reason: 'max_repeats' };
      }
    }

    this.lastTriggeredAt.set(rule.id, now);
    this.repeatCounts.set(rule.id, (this.repeatCounts.get(rule.id) || 0) + 1);

    const vars = {
      user: ev.user || 'Viewer',
      giftName: ev.giftName || '',
      coins: (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1),
      message: ev.message || '',
      likeCount: ev.likeCount || 0
    };

    const actions = Array.isArray(rule.actions) ? rule.actions : [];
    for (const action of actions) {
      this._runAction(action, vars, rule);
    }

    const record = { ts: now, ruleId: rule.id, ruleName: rule.name, user: vars.user, actionsCount: actions.length };
    this.history.unshift(record);
    if (this.history.length > 100) this.history.pop();

    this.eventBus.emit('interaction:trigger', {
      ruleId: rule.id,
      sourceEvent: ev,
      actions
    });

    return { ok: true, record };
  }

  testRule(ruleId) {
    const rule = (this.configService.get().interactions || []).find((r) => r.id === ruleId);
    if (!rule) return { ok: false, error: 'Rule not found' };
    return this.executeRule(rule, { user: 'KillauraTest', giftName: 'Galaxy', coins: 1000, repeatCount: 1, message: '!hype' }, true);
  }

  _runAction(action, vars, rule) {
    const render = (tpl) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));

    switch (action.type) {
      case 'sound':
        this.deps.soundboardModule?.play(action.soundId);
        break;
      case 'tts':
        this.deps.ttsModule?.speak({
          user: vars.user,
          text: render(action.template || '{user} triggered an interaction'),
          priority: Number(rule.priority) || PRIORITIES.NORMAL
        });
        break;
      case 'alert':
        this.deps.alertsModule?.enqueue({
          presetId: `rule-${rule.id}`,
          user: vars.user,
          title: render(action.title || rule.name),
          subtitle: render(action.subtitle || ''),
          tier: action.tier || 'uncommon',
          color: action.color || '#3a86ff',
          accent: action.accent || '#bde0fe',
          animation: action.animation || 'pop-burst',
          sound: action.sound || 'synth:coin',
          durationMs: Number(action.durationMs) || 3500
        }, Number(rule.priority) || PRIORITIES.NORMAL);
        break;
      case 'goal_delta':
        this.deps.goalsModule?.addProgress(action.goalType || 'likes', Number(action.amount) || 1);
        break;
      case 'overlay_event':
        this.eventBus.emit('overlay:event', {
          text: render(action.text || rule.name),
          user: vars.user,
          color: action.color || '#00f5d4'
        });
        break;
      case 'game_action':
        this.deps.gameActionsModule?.trigger({
          action: action.gameAction,
          durationMs: Number(action.durationMs) || 1500,
          triggeredBy: vars.user
        });
        break;
      default:
        break;
    }
  }

  getHistory() {
    return this.history;
  }
}
