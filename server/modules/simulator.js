import {
  normalizeChat,
  normalizeGift,
  normalizeLike,
  normalizeFollow,
  normalizeShare,
  normalizeViewers
} from '../adapters/tiktok/normalizer.js';

const PRESET_GIFTS = {
  Rose: { giftId: 5655, coins: 1 },
  'Finger Heart': { giftId: 5487, coins: 5 },
  Donut: { giftId: 5879, coins: 30 },
  Galaxy: { giftId: 5827, coins: 1000 },
  Lion: { giftId: 6369, coins: 29999 },
  'TikTok Universe': { giftId: 6781, coins: 44999 }
};

export class SimulatorModule {
  constructor(eventBus) {
    this.eventBus = eventBus;
  }

  simulate(type, data = {}) {
    const user = data.user || `Viewer_${Math.floor(100 + Math.random() * 900)}`;

    switch (type) {
      case 'chat': {
        const payload = normalizeChat({
          uniqueId: user,
          comment: data.message || 'Hello Killaura! GG!',
          isMod: Boolean(data.isMod),
          isSub: Boolean(data.isSub),
          isVip: Boolean(data.isVip),
          simulated: true
        });
        return this.eventBus.emit('tiktok:chat', payload);
      }
      case 'gift': {
        const giftName = data.giftName || 'Rose';
        const ref = PRESET_GIFTS[giftName] || { giftId: 9000, coins: 1 };
        const payload = normalizeGift({
          uniqueId: user,
          giftId: data.giftId ?? ref.giftId,
          giftName,
          coins: data.coins ?? ref.coins,
          repeatCount: data.repeatCount ?? 1,
          repeatEnd: data.repeatEnd !== undefined ? data.repeatEnd : true,
          simulated: true
        });
        return this.eventBus.emit('tiktok:gift', payload);
      }
      case 'like': {
        const payload = normalizeLike({
          uniqueId: user,
          likeCount: data.likeCount ?? 25,
          simulated: true
        });
        return this.eventBus.emit('tiktok:like', payload);
      }
      case 'follow': {
        const payload = normalizeFollow({ uniqueId: user, simulated: true });
        return this.eventBus.emit('tiktok:follow', payload);
      }
      case 'share': {
        const payload = normalizeShare({ uniqueId: user, simulated: true });
        return this.eventBus.emit('tiktok:share', payload);
      }
      case 'viewers': {
        const payload = normalizeViewers({
          viewerCount: data.viewerCount ?? Math.floor(20 + Math.random() * 200),
          simulated: true
        });
        return this.eventBus.emit('tiktok:viewers', payload);
      }
      case 'vip_message': {
        // Convenience simulation: arm with Donut then send chat message
        this.simulate('gift', { user, giftName: 'Donut', coins: 30, repeatCount: 1, repeatEnd: true });
        return this.simulate('chat', {
          user,
          message: data.message || 'VIP Donut message coming through!',
          isVip: true
        });
      }
      default:
        throw new Error(`Unsupported simulation type: ${type}`);
    }
  }
}
