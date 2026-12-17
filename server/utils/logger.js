const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY_RE = /(token|secret|password|apikey|api_key|sessionid|cookie|authorization)/i;

function redact(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.length > 500) return `${value.slice(0, 500)}...[truncated]`;
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

export class Logger {
  constructor(level = process.env.LOG_LEVEL || 'info', maxEntries = 500) {
    this.levelName = LEVELS[level] ? level : 'info';
    this.maxEntries = maxEntries;
    this.entries = [];
    this.listeners = new Set();
  }

  setLevel(level) {
    if (LEVELS[level]) this.levelName = level;
  }

  onLog(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  log(level, scope, message, meta = undefined) {
    if ((LEVELS[level] || 20) < LEVELS[this.levelName]) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      scope,
      message: String(message),
      meta: meta !== undefined ? redact(meta) : undefined
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    const line = `[${entry.ts}] [${level.toUpperCase()}] [${scope}] ${entry.message}${
      entry.meta ? ` ${JSON.stringify(entry.meta)}` : ''
    }`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);

    for (const fn of this.listeners) {
      try {
        fn(entry);
      } catch {
        // Isolate log listener errors
      }
    }
  }

  debug(scope, msg, meta) { this.log('debug', scope, msg, meta); }
  info(scope, msg, meta) { this.log('info', scope, msg, meta); }
  warn(scope, msg, meta) { this.log('warn', scope, msg, meta); }
  error(scope, msg, meta) { this.log('error', scope, msg, meta); }

  getRecent(limit = 100) {
    return this.entries.slice(-Math.max(1, Math.min(limit, this.maxEntries)));
  }
}

export const logger = new Logger();
