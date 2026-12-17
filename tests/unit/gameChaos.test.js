import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventBus } from '../../server/eventBus.js';
import { ConfigService } from '../../server/services/configService.js';
import { GameActionsModule } from '../../server/modules/gameActions.js';

test('GameActionsModule is disabled by default, enforces whitelist, and Kill Switch releases keys', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-gc-'));
  const bus = new EventBus();
  const cfg = new ConfigService(root);
  cfg.update({
    gameChaos: {
      actions: [
        { id: 'jump', name: 'Jump', key: 'SPACE', durationMs: 200, cooldownMs: 0, enabled: true },
        { id: 'crouch', name: 'Crouch', key: 'LCONTROL', durationMs: 500, cooldownMs: 0, enabled: true }
      ]
    }
  });
  const calls = [];
  const gc = new GameActionsModule(root, bus, cfg, {
    bridgeRunner: async (args) => {
      calls.push(args);
      return { ok: true };
    }
  });

  // Disabled by default
  const blocked = await gc.trigger({ action: 'jump', triggeredBy: 'Viewer' });
  assert.equal(blocked.ok, false);

  // Enable in simulation mode -> succeeds without calling Win32 bridge
  gc.enable();
  const sim = await gc.trigger({ action: 'jump', triggeredBy: 'Viewer' });
  assert.equal(sim.ok, true);
  assert.equal(sim.mode, 'simulation');
  assert.equal(calls.length, 0);

  // Live mode without whitelist must block
  cfg.update({ gameChaos: { simulationMode: false, allowedProcesses: [] } });
  gc.lastGlobalAt = 0;
  const noWl = await gc.trigger({ action: 'crouch', triggeredBy: 'Viewer' });
  assert.equal(noWl.ok, false);

  // Kill Switch engages, disables Game Chaos, and calls ReleaseAll
  await gc.triggerKillSwitch('unit-test');
  assert.equal(gc.getStatus().enabled, false);
  assert.equal(gc.getStatus().killSwitchEngaged, true);
  assert.ok(calls.some((c) => c.includes('ReleaseAll')));

  fs.rmSync(root, { recursive: true, force: true });
});
