export class SoundboardModule {
  constructor(eventBus, configService) {
    this.eventBus = eventBus;
    this.configService = configService;
    this.activeCount = 0;
    this._bind();
  }

  _bind() {
    this.eventBus.on('soundboard:play', ({ soundId }) => this.play(soundId), 'SoundboardModule');
  }

  play(soundId) {
    const cfg = this.configService.get();
    const sb = cfg.soundboard || {};
    const sound = (sb.sounds || []).find((s) => s.id === soundId);
    if (!sound) return { ok: false, error: `Sound "${soundId}" not found` };

    const maxConcurrent = Math.max(1, Number(sb.maxConcurrent ?? 3));
    if (this.activeCount >= maxConcurrent) {
      return { ok: false, error: 'Max concurrent sounds reached' };
    }

    const volume = cfg.general?.muteAll ? 0 : (sb.volume ?? 0.85);
    this.activeCount += 1;
    const t = setTimeout(() => {
      this.activeCount = Math.max(0, this.activeCount - 1);
    }, 3500);
    t.unref?.();

    this.eventBus.emit('soundboard:trigger', {
      soundId: sound.id,
      name: sound.name,
      src: sound.src,
      volume
    });
    return { ok: true, sound };
  }

  stopAll() {
    this.activeCount = 0;
    this.eventBus.emit('soundboard:stop', { ts: Date.now() });
    return { ok: true };
  }

  list() {
    return this.configService.get().soundboard?.sounds || [];
  }
}
