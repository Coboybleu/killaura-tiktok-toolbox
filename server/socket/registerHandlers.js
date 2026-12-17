import { logger } from '../utils/logger.js';
import {
  controlActionSchema,
  simulateSchema,
  connectTikTokSchema,
  soundboardPlaySchema,
  ttsSpeakSchema,
  gameActionTestSchema,
  validatePayload
} from './validation.js';
import { SocketRateLimiter } from './rateLimiter.js';

export function registerSocketHandlers(io, ctx) {
  const rateLimiter = new SocketRateLimiter({ windowMs: 1000, maxEvents: 30 });
  const {
    eventBus,
    configService,
    tiktokAdapter,
    simulator,
    alertsModule,
    ttsModule,
    vipModule,
    scoreboardModule,
    goalsModule,
    chatModule,
    soundboardModule,
    interactionsModule,
    gameActionsModule,
    statsService,
    diagnosticsModule
  } = ctx;

  // Broadcast internal EventBus events to connected clients
  const broadcastEvents = [
    'tiktok:status',
    'tiktok:chat',
    'tiktok:gift',
    'tiktok:like',
    'tiktok:follow',
    'tiktok:share',
    'tiktok:viewers',
    'alert:play',
    'tts:speak',
    'tts:stop',
    'vip:armed',
    'vip:expired',
    'vip:message',
    'vip:filtered',
    'vip:cleared',
    'scoreboard:update',
    'goals:update',
    'goal:completed',
    'chat:display',
    'soundboard:trigger',
    'soundboard:stop',
    'interaction:trigger',
    'overlay:event',
    'game:action',
    'game:status',
    'game:kill_switch',
    'game:overlay_effect',
    'queue:state',
    'system:health'
  ];

  for (const evName of broadcastEvents) {
    eventBus.on(evName, (payload) => {
      io.emit(evName, payload);
    }, 'SocketBridge');
  }

  configService.onChange((cfg) => {
    io.emit('config:updated', cfg);
  });

  logger.onLog((entry) => {
    io.emit('system:log', entry);
  });

  io.on('connection', (socket) => {
    logger.debug('SocketIO', `Client connected: ${socket.id}`);

    // Push initial state snapshot
    socket.emit('init:state', {
      config: configService.get(),
      tiktok: tiktokAdapter.getStatus(),
      scoreboard: scoreboardModule.getSnapshot(),
      goals: goalsModule.getGoals(),
      vip: vipModule.getState(),
      chat: chatModule.getRecent().slice(-15),
      stats: statsService.getSummary(),
      health: diagnosticsModule.getHealth(),
      gameChaos: gameActionsModule.getStatus(),
      logs: logger.getRecent(50)
    });

    const guard = (ack) => {
      if (!rateLimiter.allow(socket.id)) {
        const msg = 'Rate limit exceeded';
        logger.warn('SocketIO', msg, { socketId: socket.id });
        ack?.({ ok: false, error: msg });
        return false;
      }
      return true;
    };

    socket.on('control:action', async (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(controlActionSchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });

      const { action } = check.data;
      try {
        switch (action) {
          case 'tts:pause': ttsModule.pause(); break;
          case 'tts:resume': ttsModule.resume(); break;
          case 'tts:skip': ttsModule.skip(); break;
          case 'tts:purge': ttsModule.purge(); break;
          case 'alerts:pause': alertsModule.pause(); break;
          case 'alerts:resume': alertsModule.resume(); break;
          case 'alerts:skip': alertsModule.skip(); break;
          case 'alerts:purge': alertsModule.purge(); break;
          case 'audio:mute_all': configService.update({ general: { muteAll: true } }); break;
          case 'audio:unmute_all': configService.update({ general: { muteAll: false } }); break;
          case 'soundboard:stop_all': soundboardModule.stopAll(); break;
          case 'scoreboard:reset': scoreboardModule.reset(); break;
          case 'goals:reset': goalsModule.reset(); break;
          case 'vip:clear': vipModule.clearAll(); break;
          case 'game:kill_switch': await gameActionsModule.triggerKillSwitch('dashboard'); break;
          case 'game:enable': gameActionsModule.enable(); break;
          case 'game:disable': gameActionsModule.disable(); break;
          case 'tiktok:disconnect': await tiktokAdapter.disconnect(); break;
        }
        ack?.({ ok: true, action });
      } catch (err) {
        ack?.({ ok: false, error: err?.message || String(err) });
      }
    });

    socket.on('toolbox:simulate', (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(simulateSchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });
      try {
        const res = simulator.simulate(check.data.type, check.data.data);
        ack?.({ ok: true, event: res });
      } catch (err) {
        ack?.({ ok: false, error: err?.message });
      }
    });

    socket.on('tiktok:connect', async (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(connectTikTokSchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });
      try {
        const status = await tiktokAdapter.connect(check.data.username);
        ack?.({ ok: true, status });
      } catch (err) {
        ack?.({ ok: false, error: err?.message || 'Connection failed' });
      }
    });

    socket.on('soundboard:play', (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(soundboardPlaySchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });
      ack?.(soundboardModule.play(check.data.soundId));
    });

    socket.on('tts:manual', (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(ttsSpeakSchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });
      ack?.(ttsModule.speak({ ...check.data, bypassCooldown: true }));
    });

    socket.on('game:test', async (raw, ack) => {
      if (!guard(ack)) return;
      const check = validatePayload(gameActionTestSchema, raw);
      if (!check.ok) return ack?.({ ok: false, error: check.error });
      const res = await gameActionsModule.trigger({
        action: check.data.action,
        durationMs: check.data.durationMs,
        triggeredBy: 'Killaura',
        forceSimulate: check.data.simulate
      });
      ack?.(res);
    });

    socket.on('interaction:test', (raw, ack) => {
      if (!guard(ack)) return;
      const ruleId = String(raw?.ruleId || '');
      ack?.(interactionsModule.testRule(ruleId));
    });

    socket.on('disconnect', () => {
      rateLimiter.cleanup(socket.id);
    });
  });
}
