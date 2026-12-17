export class StatsService {
  constructor(eventBus, historyService) {
    this.eventBus = eventBus;
    this.historyService = historyService;
    this.reset();
    this._bindEvents();
  }

  reset() {
    this.startedAt = Date.now();
    this.tiktokMetrics = {
      currentViewers: null, // null = unavailable until TikTok sends viewer update
      peakViewers: 0,
      reportedTotalLikes: null
    };
    this.computedMetrics = {
      totalLikesReceived: 0,
      totalCoinsReceived: 0,
      totalGiftsCount: 0,
      totalChats: 0,
      totalFollows: 0,
      totalShares: 0,
      uniqueChatters: new Set(),
      highlights: []
    };
    this.viewerCurve = [];
    this.activityBuckets = new Map();
  }

  _bindEvents() {
    this.eventBus.on('tiktok:chat', (ev) => {
      this.computedMetrics.totalChats += 1;
      if (ev.user) this.computedMetrics.uniqueChatters.add(ev.user);
      this._bumpActivity();
      this.historyService?.recordEvent('chat', ev, ev.simulated ? 'simulated' : 'live');
      this._syncSession();
    }, 'StatsService');

    this.eventBus.on('tiktok:gift', (ev) => {
      if (ev.repeatEnd === false) return;
      const count = Number(ev.repeatCount) || 1;
      const coins = (Number(ev.coins) || 0) * count;
      this.computedMetrics.totalGiftsCount += count;
      this.computedMetrics.totalCoinsReceived += coins;
      this._bumpActivity();
      if (coins >= 30) {
        this._addHighlight(`${ev.user} sent ${count}x ${ev.giftName} (${coins} coins)`);
      }
      this.historyService?.recordEvent('gift', ev, ev.simulated ? 'simulated' : 'live');
      this._syncSession();
    }, 'StatsService');

    this.eventBus.on('tiktok:like', (ev) => {
      const likes = Number(ev.likeCount) || 0;
      this.computedMetrics.totalLikesReceived += likes;
      if (typeof ev.totalLikes === 'number' && ev.totalLikes >= 0) {
        this.tiktokMetrics.reportedTotalLikes = ev.totalLikes;
      }
      this._bumpActivity();
      this._syncSession();
    }, 'StatsService');

    this.eventBus.on('tiktok:follow', (ev) => {
      this.computedMetrics.totalFollows += 1;
      this._bumpActivity();
      this.historyService?.recordEvent('follow', ev, ev.simulated ? 'simulated' : 'live');
      this._syncSession();
    }, 'StatsService');

    this.eventBus.on('tiktok:share', (ev) => {
      this.computedMetrics.totalShares += 1;
      this._bumpActivity();
      this.historyService?.recordEvent('share', ev, ev.simulated ? 'simulated' : 'live');
      this._syncSession();
    }, 'StatsService');

    this.eventBus.on('tiktok:viewers', (ev) => {
      if (typeof ev.viewerCount !== 'number') return;
      this.tiktokMetrics.currentViewers = ev.viewerCount;
      if (ev.viewerCount > this.tiktokMetrics.peakViewers) {
        this.tiktokMetrics.peakViewers = ev.viewerCount;
      }
      const point = { viewerCount: ev.viewerCount, sampledAt: Date.now() };
      this.viewerCurve.push(point);
      if (this.viewerCurve.length > 300) this.viewerCurve.shift();
      this.historyService?.recordViewerSample(ev.viewerCount);
      this._syncSession();
    }, 'StatsService');
  }

  _bumpActivity() {
    const minuteKey = Math.floor(Date.now() / 60000) * 60000;
    this.activityBuckets.set(minuteKey, (this.activityBuckets.get(minuteKey) || 0) + 1);
    if (this.activityBuckets.size > 120) {
      const oldest = this.activityBuckets.keys().next().value;
      this.activityBuckets.delete(oldest);
    }
  }

  _addHighlight(text) {
    this.computedMetrics.highlights.unshift({ ts: Date.now(), text });
    if (this.computedMetrics.highlights.length > 50) {
      this.computedMetrics.highlights.pop();
    }
  }

  _syncSession() {
    this.historyService?.updateSessionTotals({
      peakViewers: this.tiktokMetrics.peakViewers,
      totalLikes: this.computedMetrics.totalLikesReceived,
      totalCoins: this.computedMetrics.totalCoinsReceived,
      totalGifts: this.computedMetrics.totalGiftsCount,
      totalChats: this.computedMetrics.totalChats,
      totalFollows: this.computedMetrics.totalFollows,
      totalShares: this.computedMetrics.totalShares
    });
  }

  getSummary() {
    return {
      startedAt: this.startedAt,
      durationMs: Date.now() - this.startedAt,
      sourceDistinction: {
        tiktokProvided: {
          currentViewers: this.tiktokMetrics.currentViewers ?? 'unavailable',
          peakViewers: this.tiktokMetrics.currentViewers === null && this.tiktokMetrics.peakViewers === 0
            ? 'unavailable'
            : this.tiktokMetrics.peakViewers,
          reportedTotalLikes: this.tiktokMetrics.reportedTotalLikes ?? 'unavailable'
        },
        locallyComputed: {
          totalLikesReceived: this.computedMetrics.totalLikesReceived,
          totalCoinsReceived: this.computedMetrics.totalCoinsReceived,
          totalGiftsCount: this.computedMetrics.totalGiftsCount,
          totalChats: this.computedMetrics.totalChats,
          totalFollows: this.computedMetrics.totalFollows,
          totalShares: this.computedMetrics.totalShares,
          uniqueChatters: this.computedMetrics.uniqueChatters.size
        }
      },
      viewerCurve: this.viewerCurve,
      activityPerMinute: Array.from(this.activityBuckets.entries()).map(([ts, count]) => ({ ts, count })),
      highlights: this.computedMetrics.highlights
    };
  }

  exportMarkdown() {
    const s = this.getSummary();
    const tt = s.sourceDistinction.tiktokProvided;
    const lc = s.sourceDistinction.locallyComputed;
    return [
      `# Killaura Live Session Summary`,
      `- Started: ${new Date(s.startedAt).toISOString()}`,
      `- Duration: ${Math.round(s.durationMs / 1000)}s`,
      ``,
      `## TikTok-Provided Metrics`,
      `- Current Viewers: ${tt.currentViewers}`,
      `- Peak Viewers: ${tt.peakViewers}`,
      `- Reported Total Likes: ${tt.reportedTotalLikes}`,
      ``,
      `## Locally Computed Metrics`,
      `- Coins Received: ${lc.totalCoinsReceived}`,
      `- Gifts Count: ${lc.totalGiftsCount}`,
      `- Likes Received: ${lc.totalLikesReceived}`,
      `- Chat Messages: ${lc.totalChats} (${lc.uniqueChatters} unique chatters)`,
      `- Follows: ${lc.totalFollows}`,
      `- Shares: ${lc.totalShares}`,
      ``,
      `## Highlights`,
      ...(s.highlights.length
        ? s.highlights.map((h) => `- [${new Date(h.ts).toLocaleTimeString()}] ${h.text}`)
        : ['- None recorded'])
    ].join('\n');
  }
}
