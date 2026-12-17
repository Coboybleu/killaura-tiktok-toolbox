import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from './configService.js';

function sanitizeProfileId(name) {
  const clean = String(name || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 48);
  if (!clean) throw new Error('Invalid profile name');
  return clean;
}

export class ProfileService {
  constructor(rootDir, configService, backupService) {
    this.profilesDir = path.join(rootDir, 'data', 'config', 'profiles');
    this.configService = configService;
    this.backupService = backupService;
    fs.mkdirSync(this.profilesDir, { recursive: true });
    this._ensureDefaultProfile();
  }

  _ensureDefaultProfile() {
    const defFile = path.join(this.profilesDir, 'default.json');
    if (!fs.existsSync(defFile)) {
      atomicWriteJson(defFile, this.configService.get());
    }
  }

  list() {
    fs.mkdirSync(this.profilesDir, { recursive: true });
    const active = this.configService.get().activeProfile || 'default';
    return fs.readdirSync(this.profilesDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const id = f.slice(0, -5);
        const stat = fs.statSync(path.join(this.profilesDir, f));
        return {
          id,
          active: id === active,
          updatedAt: stat.mtime.toISOString(),
          sizeBytes: stat.size
        };
      });
  }

  saveCurrentToProfile(id) {
    const safeId = sanitizeProfileId(id || this.configService.get().activeProfile);
    const data = { ...this.configService.get(), activeProfile: safeId };
    atomicWriteJson(path.join(this.profilesDir, `${safeId}.json`), data);
    return safeId;
  }

  create(name, duplicateFrom = null) {
    const id = sanitizeProfileId(name);
    const target = path.join(this.profilesDir, `${id}.json`);
    if (fs.existsSync(target)) throw new Error(`Profile "${id}" already exists`);

    let base = this.configService.getDefaults();
    if (duplicateFrom) {
      const src = path.join(this.profilesDir, `${sanitizeProfileId(duplicateFrom)}.json`);
      if (fs.existsSync(src)) {
        base = JSON.parse(fs.readFileSync(src, 'utf8'));
      }
    }
    base.activeProfile = id;
    atomicWriteJson(target, base);
    return { id };
  }

  rename(oldId, newName) {
    const fromId = sanitizeProfileId(oldId);
    const toId = sanitizeProfileId(newName);
    if (fromId === 'default') throw new Error('Cannot rename default profile');
    const src = path.join(this.profilesDir, `${fromId}.json`);
    const dst = path.join(this.profilesDir, `${toId}.json`);
    if (!fs.existsSync(src)) throw new Error(`Profile "${fromId}" not found`);
    if (fs.existsSync(dst)) throw new Error(`Profile "${toId}" already exists`);
    const data = JSON.parse(fs.readFileSync(src, 'utf8'));
    data.activeProfile = toId;
    atomicWriteJson(dst, data);
    fs.unlinkSync(src);
    if (this.configService.get().activeProfile === fromId) {
      this.configService.update({ activeProfile: toId });
    }
    return { oldId: fromId, newId: toId };
  }

  delete(id) {
    const safeId = sanitizeProfileId(id);
    if (safeId === 'default') throw new Error('Cannot delete default profile');
    const target = path.join(this.profilesDir, `${safeId}.json`);
    if (!fs.existsSync(target)) throw new Error(`Profile "${safeId}" not found`);
    fs.unlinkSync(target);
    if (this.configService.get().activeProfile === safeId) {
      this.switch('default');
    }
    return { deleted: safeId };
  }

  switch(id) {
    const safeId = sanitizeProfileId(id);
    const target = path.join(this.profilesDir, `${safeId}.json`);
    if (!fs.existsSync(target)) throw new Error(`Profile "${safeId}" not found`);
    this.saveCurrentToProfile(this.configService.get().activeProfile);
    this.backupService?.createBackup(`switch-to-${safeId}`);
    const data = JSON.parse(fs.readFileSync(target, 'utf8'));
    data.activeProfile = safeId;
    return this.configService.replace(data);
  }
}
