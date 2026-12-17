import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '../../server/services/configService.js';
import { BackupService } from '../../server/services/backupService.js';
import { ProfileService } from '../../server/services/profileService.js';

test('ConfigService recovers from corrupted JSON using last-known-good', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-cfg-'));
  const cfg = new ConfigService(root);
  cfg.update({ general: { performanceMode: true } });

  // Corrupt active config.json
  fs.writeFileSync(path.join(root, 'data', 'config', 'config.json'), '{CORRUPTED_JSON', 'utf8');

  const cfgReloaded = new ConfigService(root);
  assert.equal(cfgReloaded.get().general.performanceMode, true);

  fs.rmSync(root, { recursive: true, force: true });
});

test('BackupService & ProfileService create, switch, and restore cleanly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'killaura-prof-'));
  const cfg = new ConfigService(root);
  const backups = new BackupService(root, cfg);
  const profiles = new ProfileService(root, cfg, backups);

  const b = backups.createBackup('test');
  assert.ok(b.filename.endsWith('.json'));

  profiles.create('minecraft');
  profiles.switch('minecraft');
  assert.equal(cfg.get().activeProfile, 'minecraft');

  cfg.update({ general: { compactMode: true } });
  backups.restoreBackup(b.filename);
  assert.equal(cfg.get().general.compactMode, false);

  fs.rmSync(root, { recursive: true, force: true });
});
