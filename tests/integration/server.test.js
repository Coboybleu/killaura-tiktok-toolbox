import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createToolboxServer, ROOT_DIR } from '../../server/index.js';

test('Server boots, serves dashboard & overlays, and processes simulated Donut VIP flow', async () => {
  const tmpDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-int-srv-'));
  // Symlink/copy public & default.json so server runs in isolated temp dir
  fs.cpSync(path.join(ROOT_DIR, 'public'), path.join(tmpDataRoot, 'public'), { recursive: true });
  fs.cpSync(path.join(ROOT_DIR, 'data', 'config', 'default.json'), path.join(tmpDataRoot, 'data', 'config', 'default.json'));

  const srv = await createToolboxServer({
    rootDir: tmpDataRoot,
    host: '127.0.0.1',
    port: 0,
    dbFilename: ':memory:',
    ttsOptions: { synthesizer: async () => Buffer.from('fake-mp3') },
    gameOptions: { bridgeRunner: async () => ({ ok: true }) }
  });

  try {
    const { port } = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    // Verify health endpoint
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    // Verify all 6 overlays and dashboard return 200
    for (const p of ['/dashboard/', '/overlay/alerts', '/overlay/tts', '/overlay/scoreboard', '/overlay/chat', '/overlay/goals', '/overlay/events', '/editor/alerts.html']) {
      const r = await fetch(`${base}${p}`);
      assert.equal(r.status, 200, `Expected 200 for ${p}`);
    }

    // Trigger simulated Donut VIP flow via simulator
    const vipEvents = [];
    const alerts = [];
    srv.ctx.eventBus.on('vip:message', (e) => vipEvents.push(e));
    srv.ctx.eventBus.on('alert:play', (e) => alerts.push(e));

    srv.ctx.simulator.simulate('vip_message', { user: 'SuperFan', message: 'Hello Killaura!' });
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(vipEvents.length, 1);
    assert.equal(vipEvents[0].user, 'SuperFan');
    assert.ok(alerts.length >= 1);

    // Check scoreboard recorded 30 coins
    const sb = srv.ctx.scoreboardModule.getSnapshot();
    assert.equal(sb.topCoins[0].user, 'SuperFan');
    assert.equal(sb.topCoins[0].value, 30);

    // Check stats API distinguishes TikTok vs computed
    const statsRes = await fetch(`${base}/api/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.sourceDistinction.tiktokProvided.currentViewers, 'unavailable');
    assert.equal(stats.sourceDistinction.locallyComputed.totalCoinsReceived, 30);
  } finally {
    await srv.stop();
    fs.rmSync(tmpDataRoot, { recursive: true, force: true });
  }
});
