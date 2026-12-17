import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';

import { logger } from './utils/logger.js';
import { EventBus } from './eventBus.js';
import { QueueWatchdog } from './queue/watchdog.js';
import { ConfigService } from './services/configService.js';
import { BackupService } from './services/backupService.js';
import { ProfileService } from './services/profileService.js';
import { HistoryService } from './services/historyService.js';
import { StatsService } from './services/statsService.js';
import { MediaService } from './services/mediaService.js';
import { PluginService } from './services/pluginService.js';
import { TikTokAdapter } from './adapters/tiktok/index.js';
import { AlertsModule } from './modules/alerts.js';
import { TtsModule } from './modules/tts.js';
import { VipModule } from './modules/vip.js';
import { GiftsModule } from './modules/gifts.js';
import { ScoreboardModule } from './modules/scoreboard.js';
import { GoalsModule } from './modules/goals.js';
import { ChatModule } from './modules/chat.js';
import { SoundboardModule } from './modules/soundboard.js';
import { InteractionsModule } from './modules/interactions.js';
import { GameActionsModule } from './modules/gameActions.js';
import { SimulatorModule } from './modules/simulator.js';
import { DiagnosticsModule } from './modules/diagnostics.js';
import { registerSocketHandlers } from './socket/registerHandlers.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

export async function createToolboxServer(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const host = options.host || (process.env.ALLOW_LAN === 'true' ? '0.0.0.0' : (process.env.HOST || '127.0.0.1'));
  const port = options.port !== undefined ? options.port : Number(process.env.PORT || 3000);
  const lanToken = process.env.ALLOW_LAN === 'true' ? (process.env.LAN_ACCESS_TOKEN || '') : '';

  const eventBus = new EventBus();
  const watchdog = new QueueWatchdog(2000);
  const configService = new ConfigService(rootDir);
  const backupService = new BackupService(rootDir, configService);
  const profileService = new ProfileService(rootDir, configService, backupService);
  const historyService = new HistoryService(rootDir, options.dbFilename || 'toolbox.db');
  const statsService = new StatsService(eventBus, historyService);
  const mediaService = new MediaService(rootDir);
  const pluginService = new PluginService(rootDir, eventBus, configService);

  const tiktokAdapter = new TikTokAdapter(eventBus);
  const alertsModule = new AlertsModule(eventBus, configService, watchdog);
  const ttsModule = new TtsModule(eventBus, configService, watchdog, options.ttsOptions);
  const vipModule = new VipModule(eventBus, configService, alertsModule, ttsModule);
  const giftsModule = new GiftsModule(eventBus, configService, alertsModule, vipModule);
  const scoreboardModule = new ScoreboardModule(eventBus, configService);
  const goalsModule = new GoalsModule(eventBus, configService);
  const chatModule = new ChatModule(eventBus, configService);
  const soundboardModule = new SoundboardModule(eventBus, configService);
  const gameActionsModule = new GameActionsModule(rootDir, eventBus, configService, options.gameOptions);
  const interactionsModule = new InteractionsModule(eventBus, configService, {
    alertsModule,
    ttsModule,
    soundboardModule,
    goalsModule,
    gameActionsModule
  });
  const simulator = new SimulatorModule(eventBus);
  const diagnosticsModule = new DiagnosticsModule(eventBus, {
    alertsModule,
    ttsModule,
    watchdog,
    tiktokAdapter,
    gameActionsModule
  });

  await pluginService.discover();
  watchdog.start();
  diagnosticsModule.startHeartbeat(5000);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Optional LAN token middleware when ALLOW_LAN=true
  if (lanToken) {
    app.use('/api', (req, res, next) => {
      const provided = req.headers['x-toolbox-token'] || req.query.token;
      if (provided !== lanToken) return res.status(401).json({ error: 'Unauthorized' });
      next();
    });
  }

  // Static files
  const publicDir = path.join(rootDir, 'public');
  app.use('/assets', express.static(path.join(publicDir, 'assets')));
  app.use('/dashboard', express.static(path.join(publicDir, 'dashboard')));
  app.use('/editor', express.static(path.join(publicDir, 'editor')));
  app.use('/overlays', express.static(path.join(publicDir, 'overlays')));

  app.get('/', (_req, res) => res.redirect('/dashboard'));

  // Clean overlay routes
  const overlayNames = ['alerts', 'tts', 'scoreboard', 'chat', 'goals', 'events'];
  for (const name of overlayNames) {
    app.get(`/overlay/${name}`, (_req, res) => {
      res.sendFile(path.join(publicDir, 'overlays', `${name}.html`));
    });
  }

  // Health & diagnostics
  app.get('/health', (_req, res) => res.json(diagnosticsModule.getHealth()));
  app.get('/api/diagnostics', (_req, res) => res.json(diagnosticsModule.exportReport()));

  // Config API
  app.get('/api/config', (_req, res) => res.json(configService.get()));
  app.patch('/api/config', (req, res) => {
    try {
      const updated = configService.update(req.body || {});
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message, validationErrors: err.validationErrors });
    }
  });
  app.post('/api/config/reset', (_req, res) => {
    backupService.createBackup('pre-reset');
    const cfg = configService.resetToDefaults();
    res.json({ ok: true, config: cfg });
  });

  // Profiles API
  app.get('/api/profiles', (_req, res) => res.json({ profiles: profileService.list() }));
  app.post('/api/profiles', (req, res) => {
    try {
      const created = profileService.create(req.body?.name, req.body?.duplicateFrom);
      res.json({ ok: true, ...created, profiles: profileService.list() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.post('/api/profiles/:id/switch', (req, res) => {
    try {
      const cfg = profileService.switch(req.params.id);
      res.json({ ok: true, config: cfg, profiles: profileService.list() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.post('/api/profiles/:id/rename', (req, res) => {
    try {
      const out = profileService.rename(req.params.id, req.body?.newName);
      res.json({ ok: true, ...out, profiles: profileService.list() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.delete('/api/profiles/:id', (req, res) => {
    try {
      const out = profileService.delete(req.params.id);
      res.json({ ok: true, ...out, profiles: profileService.list() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Backups API
  app.get('/api/backups', (_req, res) => res.json({ backups: backupService.listBackups() }));
  app.post('/api/backups', (req, res) => {
    const info = backupService.createBackup(req.body?.label || 'manual');
    res.json({ ok: true, backup: info, backups: backupService.listBackups() });
  });
  app.post('/api/backups/restore', (req, res) => {
    try {
      const cfg = backupService.restoreBackup(req.body?.filename);
      res.json({ ok: true, config: cfg });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.get('/api/export/config', (_req, res) => res.json(backupService.exportSanitized()));

  // Stats & History API
  app.get('/api/stats', (_req, res) => res.json(statsService.getSummary()));
  app.get('/api/stats/export.md', (_req, res) => {
    res.type('text/markdown').send(statsService.exportMarkdown());
  });
  app.get('/api/history/events', (req, res) => {
    const limit = Number(req.query.limit || 100);
    res.json({ events: historyService.getRecentEvents(limit) });
  });
  app.get('/api/history/sessions', (_req, res) => {
    res.json({ sessions: historyService.listSessions(30) });
  });

  // Media Upload API
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 26 * 1024 * 1024 } });
  app.get('/api/media', (_req, res) => res.json(mediaService.listMedia()));
  app.post('/api/media/:category', upload.single('file'), (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded' });
      const saved = mediaService.saveBuffer(req.params.category, req.file.originalname, req.file.buffer);
      res.json({ ok: true, file: saved });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.delete('/api/media/:category/:filename', (req, res) => {
    try {
      const out = mediaService.deleteMedia(req.params.category, req.params.filename);
      res.json({ ok: true, ...out });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Plugins API
  app.get('/api/plugins', (_req, res) => res.json({ plugins: pluginService.list() }));
  app.post('/api/plugins/:id/enable', async (req, res) => {
    try {
      const p = await pluginService.enable(req.params.id);
      res.json({ ok: true, plugin: p });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });
  app.post('/api/plugins/:id/disable', async (req, res) => {
    try {
      const p = await pluginService.disable(req.params.id);
      res.json({ ok: true, plugin: p });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Game Chaos foreground inspector & emergency stop HTTP endpoints
  app.get('/api/game/foreground', async (_req, res) => {
    res.json(await gameActionsModule.inspectForeground());
  });
  app.post('/api/game/kill-switch', async (_req, res) => {
    const status = await gameActionsModule.triggerKillSwitch('http-api');
    res.json({ ok: true, status });
  });

  // Gifts catalog endpoint
  app.get('/api/tiktok/gifts', (_req, res) => {
    res.json({ gifts: tiktokAdapter.getAvailableGifts(), recent: giftsModule.getRecent() });
  });

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return cb(null, true);
        if (process.env.ALLOW_LAN === 'true') return cb(null, true);
        cb(new Error('Origin not allowed'));
      }
    }
  });

  const ctx = {
    eventBus,
    watchdog,
    configService,
    backupService,
    profileService,
    historyService,
    statsService,
    mediaService,
    pluginService,
    tiktokAdapter,
    alertsModule,
    ttsModule,
    vipModule,
    giftsModule,
    scoreboardModule,
    goalsModule,
    chatModule,
    soundboardModule,
    interactionsModule,
    gameActionsModule,
    simulator,
    diagnosticsModule
  };

  registerSocketHandlers(io, ctx);

  async function start() {
    return new Promise((resolve) => {
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        logger.info('Server', `Killaura's TikTok Studio Toolbox listening on http://${host}:${actualPort}`);
        resolve({ host, port: actualPort });
      });
    });
  }

  async function stop() {
    diagnosticsModule.stop();
    watchdog.stop();
    alertsModule.purge();
    ttsModule.purge();
    await tiktokAdapter.disconnect(false);
    await gameActionsModule.triggerKillSwitch('shutdown');
    historyService.close();
    io.close();
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => httpServer.close(resolve));
  }

  return { app, httpServer, io, ctx, start, stop };
}

// Direct CLI execution
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const srv = await createToolboxServer();
  await srv.start();
  const shutdown = async () => {
    logger.info('Server', 'Shutting down gracefully...');
    await srv.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
