import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from './configService.js';

const SECRET_KEYS = /(token|secret|password|apikey|sessionid|cookie)/i;

function stripSecrets(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripSecrets);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEYS.test(k)) continue;
    out[k] = stripSecrets(v);
  }
  return out;
}

export class BackupService {
  constructor(rootDir, configService) {
    this.backupDir = path.join(rootDir, 'data', 'backups');
    this.configService = configService;
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  createBackup(label = 'manual') {
    const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'manual';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `backup-${stamp}-${safeLabel}.json`;
    const filePath = path.join(this.backupDir, filename);
    const payload = {
      createdAt: new Date().toISOString(),
      label: safeLabel,
      config: stripSecrets(this.configService.get())
    };
    atomicWriteJson(filePath, payload);
    const stat = fs.statSync(filePath);
    return { filename, createdAt: payload.createdAt, label: safeLabel, sizeBytes: stat.size };
  }

  listBackups() {
    fs.mkdirSync(this.backupDir, { recursive: true });
    return fs.readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.json'))
      .map((filename) => {
        const full = path.join(this.backupDir, filename);
        const stat = fs.statSync(full);
        return {
          filename,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString()
        };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  restoreBackup(filename) {
    const safeName = path.basename(filename);
    const filePath = path.join(this.backupDir, safeName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Backup not found: ${safeName}`);
    }
    this.createBackup('pre-restore');
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const cfg = raw.config || raw;
    return this.configService.replace(cfg);
  }

  exportSanitized() {
    return {
      exportedAt: new Date().toISOString(),
      app: 'killaura-tiktok-toolbox',
      config: stripSecrets(this.configService.get())
    };
  }
}
