import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventBus } from '../../server/eventBus.js';
import { ConfigService } from '../../server/services/configService.js';
import { AlertsModule } from '../../server/modules/alerts.js';
import { TtsModule } from '../../server/modules/tts.js';
import { VipModule } from '../../server/modules/vip.js';

function makeTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-vip-'));
}

test('Donut VIP arms viewer, consumes once, and still blocks URLs', () => {
  const root = makeTempRoot();
  const bus = new EventBus();
  const cfg = new ConfigService(root);
  cfg.update({ tts: { globalCooldownMs: 0, userCooldownMs: 0, engine: 'webspeech' } });
  const alerts = new AlertsModule(bus, cfg);
  const tts = new TtsModule(bus, cfg, null, { synthesizer: async () => Buffer.from('mp3') });
  const vip = new VipModule(bus, cfg, alerts, tts);

  const vipMessages = [];
  const filtered = [];
  bus.on('vip:message', (e) => vipMessages.push(e));
  bus.on('vip:filtered', (e) => filtered.push(e));

  // Arm viewer with Donut
  assert.equal(vip.maybeArmFromGift({ user: 'Alice', giftName: 'Donut', coins: 30, repeatCount: 1 }, 30), true);
  // First chat consumes VIP
  bus.emit('tiktok:chat', { user: 'Alice', message: 'Hello VIP world!' });
  assert.equal(vipMessages.length, 1);
  // Second chat should NOT trigger VIP again
  bus.emit('tiktok:chat', { user: 'Alice', message: 'Second message' });
  assert.equal(vipMessages.length, 1);

  // URL in VIP message must be blocked
  vip.armUser('Bob');
  bus.emit('tiktok:chat', { user: 'Bob', message: 'Visit https://spam.example.com now' });
  assert.equal(filtered.length, 1);
  assert.equal(vipMessages.length, 1);

  alerts.purge();
  tts.purge();
  fs.rmSync(root, { recursive: true, force: true });
});

test('TTS pronunciation dictionary and spam filter work properly', () => {
  const root = makeTempRoot();
  const bus = new EventBus();
  const cfg = new ConfigService(root);
  cfg.update({ tts: { pronunciationMap: { gg: 'good game' }, blockedWords: ['badword'] } });
  const tts = new TtsModule(bus, cfg);

  const ok = tts.filterAndPrepareText('gg everyone');
  assert.equal(ok.ok, true);
  assert.equal(ok.text, 'good game everyone');

  assert.equal(tts.filterAndPrepareText('aaaaaaaaaaaaaaa').ok, false);
  assert.equal(tts.filterAndPrepareText('contains badword here').ok, false);

  fs.rmSync(root, { recursive: true, force: true });
});
