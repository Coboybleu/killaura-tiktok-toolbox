export class ScoreboardModule {
  constructor(eventBus, configService) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.reset(false);
    this._bind();
  }

  reset(emit = true) {
    this.coins = new Map();
    this.likes = new Map();
    this.activity = new Map(); // user -> { coins, likes, chats, shares, follows }
    this.leaders = { coins: null, likes: null, supporters: null };
    if (emit) this._emitUpdate();
  }

  _bind() {
    this.eventBus.on('tiktok:gift', (ev) => {
      if (ev.repeatEnd === false) return;
      const total = (Number(ev.coins) || 0) * (Number(ev.repeatCount) || 1);
      if (total <= 0) return;
      this.coins.set(ev.user, (this.coins.get(ev.user) || 0) + total);
      const a = this._getActivity(ev.user);
      a.coins += total;
      this._emitUpdate();
    }, 'ScoreboardModule');

    this.eventBus.on('tiktok:like', (ev) => {
      const count = Number(ev.likeCount) || 0;
      if (count <= 0) return;
      this.likes.set(ev.user, (this.likes.get(ev.user) || 0) + count);
      const a = this._getActivity(ev.user);
      a.likes += count;
      this._emitUpdate();
    }, 'ScoreboardModule');

    this.eventBus.on('tiktok:chat', (ev) => {
      const a = this._getActivity(ev.user);
      a.chats += 1;
      this._emitUpdate();
    }, 'ScoreboardModule');

    this.eventBus.on('tiktok:share', (ev) => {
      const a = this._getActivity(ev.user);
      a.shares += 1;
      this._emitUpdate();
    }, 'ScoreboardModule');

    this.eventBus.on('tiktok:follow', (ev) => {
      const a = this._getActivity(ev.user);
      a.follows += 1;
      this._emitUpdate();
    }, 'ScoreboardModule');
  }

  _getActivity(user) {
    let a = this.activity.get(user);
    if (!a) {
      a = { coins: 0, likes: 0, chats: 0, shares: 0, follows: 0 };
      this.activity.set(user, a);
    }
    return a;
  }

  getSnapshot() {
    const cfg = this.configService.get().scoreboard || {};
    const topCount = Math.max(3, Math.min(20, Number(cfg.topCount || 5)));
    const w = cfg.weights || { coin: 10, like: 0.1, chat: 1, share: 15, follow: 20 };

    const topCoins = Array.from(this.coins.entries())
      .map(([user, value]) => ({ user, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, topCount);

    const topLikes = Array.from(this.likes.entries())
      .map(([user, value]) => ({ user, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, topCount);

    const topSupporters = Array.from(this.activity.entries())
      .map(([user, a]) => ({
        user,
        value: Math.round(
          a.coins * (w.coin ?? 10) +
          a.likes * (w.like ?? 0.1) +
          a.chats * (w.chat ?? 1) +
          a.shares * (w.share ?? 15) +
          a.follows * (w.follow ?? 20)
        )
      }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, topCount);

    return {
      topCoins,
      topLikes,
      topSupporters,
      overtakeSound: cfg.overtakeSound || 'synth:overtake',
      updatedAt: Date.now()
    };
  }

  _emitUpdate() {
    const snap = this.getSnapshot();
    const overtakes = [];
    for (const [cat, list] of [['coins', snap.topCoins], ['likes', snap.topLikes], ['supporters', snap.topSupporters]]) {
      const newLeader = list[0]?.user || null;
      if (newLeader && this.leaders[cat] && this.leaders[cat] !== newLeader) {
        overtakes.push({ category: cat, previousLeader: this.leaders[cat], newLeader, value: list[0].value });
      }
      this.leaders[cat] = newLeader;
    }
    this.eventBus.emit('scoreboard:update', { ...snap, overtakes });
  }
}
