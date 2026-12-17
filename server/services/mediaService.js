import fs from 'node:fs';
import path from 'node:path';

export const ALLOWED_MEDIA = {
  sounds: { exts: ['.mp3', '.wav', '.ogg', '.webm'], maxBytes: 10 * 1024 * 1024 },
  images: { exts: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'], maxBytes: 10 * 1024 * 1024 },
  videos: { exts: ['.webm', '.mp4'], maxBytes: 25 * 1024 * 1024 }
};

export class MediaService {
  constructor(rootDir) {
    this.assetsRoot = path.join(rootDir, 'public', 'assets');
    for (const folder of ['sounds', 'images', 'videos', 'fonts', 'uploads']) {
      fs.mkdirSync(path.join(this.assetsRoot, folder), { recursive: true });
    }
  }

  validateUpload(category, originalName, sizeBytes) {
    const rule = ALLOWED_MEDIA[category];
    if (!rule) return { ok: false, error: `Unsupported media category: ${category}` };
    const ext = path.extname(String(originalName || '')).toLowerCase();
    if (!rule.exts.includes(ext)) {
      return { ok: false, error: `Disallowed extension "${ext}". Allowed: ${rule.exts.join(', ')}` };
    }
    if (sizeBytes > rule.maxBytes) {
      return { ok: false, error: `File too large (${sizeBytes} bytes > ${rule.maxBytes} bytes)` };
    }
    return { ok: true, ext };
  }

  saveBuffer(category, originalName, buffer) {
    const check = this.validateUpload(category, originalName, buffer.length);
    if (!check.ok) throw new Error(check.error);
    const base = path.basename(originalName, check.ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'media';
    const filename = `${Date.now()}-${base}${check.ext}`;
    const destDir = path.join(this.assetsRoot, category);
    const destPath = path.join(destDir, filename);
    if (!destPath.startsWith(destDir)) {
      throw new Error('Invalid destination path');
    }
    fs.writeFileSync(destPath, buffer);
    return {
      category,
      filename,
      url: `/assets/${category}/${filename}`,
      sizeBytes: buffer.length
    };
  }

  listMedia() {
    const result = {};
    for (const category of Object.keys(ALLOWED_MEDIA)) {
      const dir = path.join(this.assetsRoot, category);
      fs.mkdirSync(dir, { recursive: true });
      result[category] = fs.readdirSync(dir)
        .filter((f) => !f.startsWith('.'))
        .map((filename) => {
          const stat = fs.statSync(path.join(dir, filename));
          return {
            filename,
            url: `/assets/${category}/${filename}`,
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString()
          };
        });
    }
    return result;
  }

  deleteMedia(category, filename) {
    if (!ALLOWED_MEDIA[category]) throw new Error('Invalid category');
    const safeName = path.basename(filename);
    const target = path.join(this.assetsRoot, category, safeName);
    if (!fs.existsSync(target)) throw new Error('File not found');
    fs.unlinkSync(target);
    return { deleted: safeName };
  }
}
