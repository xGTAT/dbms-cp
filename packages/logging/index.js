import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Small structured logger. The console shows only the level you ask for
 * (default: warn). Every line at or above LOG_FILE_LEVEL (default: debug)
 * also goes to LOG_DIR/<service>.log as JSON, one event per line.
 */
export function createLogger(service, env = process.env) {
  const consoleMin = LEVELS[env.LOG_LEVEL] || LEVELS.warn;
  const fileMin = LEVELS[env.LOG_FILE_LEVEL] || LEVELS.debug;
  const dir = env.LOG_DIR;
  let fileOk = false;
  if (dir) { try { mkdirSync(dir, { recursive: true }); fileOk = true; } catch { fileOk = false; } }
  const file = fileOk ? join(dir, `${service}.log`) : null;

  function write(level, event, data = {}) {
    const n = LEVELS[level];
    const entry = { t: new Date().toISOString(), service, level, event, ...data };
    if (entry.err instanceof Error) entry.err = { message: entry.err.message, code: entry.err.code, stack: entry.err.stack };
    if (file && n >= fileMin) { try { appendFileSync(file, JSON.stringify(entry) + '\n'); } catch { /* logging must never break a request */ } }
    if (n >= consoleMin) {
      const { t, service: s, level: l, event: ev, ...rest } = entry;
      const extra = Object.keys(rest).length ? ' ' + JSON.stringify(rest.err ? { ...rest, err: rest.err.message } : rest) : '';
      console.log(`${t.slice(11, 19)} ${s} ${l.toUpperCase()} ${ev}${extra}`);
    }
  }
  return {
    debug: (e, d) => write('debug', e, d),
    info: (e, d) => write('info', e, d),
    warn: (e, d) => write('warn', e, d),
    error: (e, d) => write('error', e, d),
  };
}
