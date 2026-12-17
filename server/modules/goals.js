export class GoalsModule {
  constructor(eventBus, configService) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.goals = structuredClone(this.configService.get().goals || []);
    this.completedIds = new Set();
    this.configService.onChange((cfg) => {
      this._syncFromConfig(cfg.goals || []);
    });
    this._bind();
  }

  _syncFromConfig(cfgGoals) {
    const prevById = new Map(this.goals.map((g) => [g.id, g]));
    this.goals = cfgGoals.map((g) => {
      const prev = prevById.get(g.id);
      return { ...g, current: prev ? prev.current : (g.current || 0) };
    });
    this._emit();
  }

  _bind() {
    this.eventBus.on('tiktok:like', (ev) => this.addProgress('likes', ev.likeCount || 0), 'GoalsModule');
    this.eventBus.on('tiktok:gift', (ev) => {
      if (ev.repeatEnd === false) return;
      const total = (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1);
      this.addProgress('coins', total);
    }, 'GoalsModule');
    this.eventBus.on('tiktok:follow', () => this.addProgress('follows', 1), 'GoalsModule');
    this.eventBus.on('tiktok:share', () => this.addProgress('shares', 1), 'GoalsModule');
  }

  addProgress(type, delta) {
    const amount = Number(delta) || 0;
    if (amount <= 0) return;
    let changed = false;
    for (const g of this.goals) {
      if (!g.enabled || g.type !== type) continue;
      g.current = (Number(g.current) || 0) + amount;
      changed = true;
      if (g.current >= g.target && !this.completedIds.has(g.id)) {
        this.completedIds.add(g.id);
        this.eventBus.emit('goal:completed', { goal: { ...g } });
      }
    }
    if (changed) this._emit();
  }

  reset() {
    for (const g of this.goals) {
      if (g.resetPerSession !== false) {
        g.current = 0;
        this.completedIds.delete(g.id);
      }
    }
    this._emit();
  }

  getGoals() {
    return this.goals.map((g) => ({
      ...g,
      percent: Math.min(100, Math.round(((g.current || 0) / Math.max(1, g.target || 1)) * 100))
    }));
  }

  _emit() {
    this.eventBus.emit('goals:update', { goals: this.getGoals() });
  }
}
