import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { logger } from '../utils/logger.js';

export class HistoryService {
  constructor(rootDir, dbFilename = 'toolbox.db') {
    this.dbDir = path.join(rootDir, 'data', 'database');
    fs.mkdirSync(this.dbDir, { recursive: true });
    this.dbPath = dbFilename === ':memory:' ? ':memory:' : path.join(this.dbDir, dbFilename);
    this.db = new DatabaseSync(this.dbPath);
    this.currentSessionId = null;
    this._initSchema();
    this.startSession('offline');
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        peak_viewers INTEGER DEFAULT 0,
        total_likes INTEGER DEFAULT 0,
        total_coins INTEGER DEFAULT 0,
        total_gifts INTEGER DEFAULT 0,
        total_chats INTEGER DEFAULT 0,
        total_follows INTEGER DEFAULT 0,
        total_shares INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        type TEXT NOT NULL,
        user TEXT,
        payload_json TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'live',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_session_time ON events (session_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS viewer_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        viewer_count INTEGER NOT NULL,
        sampled_at INTEGER NOT NULL
      );
    `);
  }

  startSession(username = 'offline') {
    if (this.currentSessionId) {
      this.endSession();
    }
    const id = crypto.randomUUID();
    const now = Date.now();
    const stmt = this.db.prepare(
      'INSERT INTO sessions (id, username, started_at) VALUES (?, ?, ?)'
    );
    stmt.run(id, String(username || 'offline'), now);
    this.currentSessionId = id;
    return id;
  }

  endSession() {
    if (!this.currentSessionId) return;
    const stmt = this.db.prepare('UPDATE sessions SET ended_at = ? WHERE id = ?');
    stmt.run(Date.now(), this.currentSessionId);
  }

  recordEvent(type, payload = {}, source = 'live') {
    if (!this.currentSessionId) this.startSession('offline');
    try {
      const id = payload?.id || crypto.randomUUID();
      const user = payload?.user || null;
      const now = Date.now();
      const stmt = this.db.prepare(
        'INSERT OR IGNORE INTO events (id, session_id, type, user, payload_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      stmt.run(id, this.currentSessionId, String(type), user, JSON.stringify(payload), source, now);
    } catch (err) {
      logger.error('HistoryService', 'Failed to record event', { error: err?.message });
    }
  }

  recordViewerSample(viewerCount) {
    if (!this.currentSessionId) return;
    try {
      const count = Math.max(0, Number(viewerCount) || 0);
      this.db.prepare(
        'INSERT INTO viewer_samples (session_id, viewer_count, sampled_at) VALUES (?, ?, ?)'
      ).run(this.currentSessionId, count, Date.now());
      this.db.prepare(
        'UPDATE sessions SET peak_viewers = MAX(peak_viewers, ?) WHERE id = ?'
      ).run(count, this.currentSessionId);
    } catch (err) {
      logger.error('HistoryService', 'Failed to record viewer sample', { error: err?.message });
    }
  }

  updateSessionTotals(totals) {
    if (!this.currentSessionId) return;
    try {
      this.db.prepare(`
        UPDATE sessions
        SET peak_viewers = MAX(peak_viewers, ?),
            total_likes = ?,
            total_coins = ?,
            total_gifts = ?,
            total_chats = ?,
            total_follows = ?,
            total_shares = ?
        WHERE id = ?
      `).run(
        totals.peakViewers || 0,
        totals.totalLikes || 0,
        totals.totalCoins || 0,
        totals.totalGifts || 0,
        totals.totalChats || 0,
        totals.totalFollows || 0,
        totals.totalShares || 0,
        this.currentSessionId
      );
    } catch (err) {
      logger.error('HistoryService', 'Failed to update session totals', { error: err?.message });
    }
  }

  getRecentEvents(limit = 100, sessionId = null) {
    const sid = sessionId || this.currentSessionId;
    const rows = this.db.prepare(
      'SELECT id, type, user, payload_json, source, created_at FROM events WHERE session_id = ? ORDER BY created_at DESC LIMIT ?'
    ).all(sid, Math.max(1, Math.min(limit, 500)));
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      user: r.user,
      source: r.source,
      createdAt: r.created_at,
      payload: JSON.parse(r.payload_json)
    }));
  }

  getViewerCurve(sessionId = null, limit = 200) {
    const sid = sessionId || this.currentSessionId;
    return this.db.prepare(
      'SELECT viewer_count AS viewerCount, sampled_at AS sampledAt FROM viewer_samples WHERE session_id = ? ORDER BY sampled_at ASC LIMIT ?'
    ).all(sid, limit);
  }

  listSessions(limit = 30) {
    return this.db.prepare(
      'SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?'
    ).all(limit);
  }

  close() {
    try {
      this.endSession();
      this.db.close();
    } catch {
      // Ignore close errors
    }
  }
}
