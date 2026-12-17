import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventBus } from '../../server/eventBus.js';
import { ConfigService } from '../../server/services/configService.js';
import { InteractionsModule } from '../../server/modules/interactions.js';

test('InteractionsModule matches triggers and enforces cooldown & maxRepeats', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-int-'));
  const bus = new EventBus();
  const cfg = new ConfigService(root);
  cfg.update({
    interactions: [
      {
        id: 'r1',
        name: 'Command Test',
        enabled: true,
        trigger: { type: 'chat_command', command: '!boom' },
        cooldownMs: 5000,
        maxRepeats: 1,
        priority: 50,
        actions: [{ type: 'overlay_event', text: 'BOOM by {user}' }]
      }
    ]
  });

  const events = [];
  bus.on('overlay:event', (e) => events.push(e));

  const mod = new InteractionsModule(bus, cfg, {});
  bus.emit('tiktok:chat', { user: 'Killaura', message: '!boom' });
  bus.emit('tiktok:chat', { user: 'Killaura', message: '!boom' }); // blocked by cooldown/maxRepeats

  assert.equal(events.length, 1);
  assert.equal(events[0].text, 'BOOM by Killaura');
  assert.equal(mod.getHistory().length, 1);

  fs.rmSync(root, { recursive: true, force: true });
});
