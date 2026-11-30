// Automatic copies of the database on the office PC: one a day (the last 7 are kept) and one just before
// every restore (the last 5 are kept). Each copy is a complete SQLite file, attached files included,
// written with VACUUM INTO, so it is consistent even while the app is in use.

import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const DAILY = /^nila-chit-(\d{4}-\d{2}-\d{2})\.db$/;
const BEFORE_RESTORE = /^nila-chit-before-restore-.+\.db$/;
const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d) => `${day(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/**
 * store: an open store (needs copyTo(file)). dir: where copies go.
 * Returns { now(kind), list(), dir, stop() }. Call stop() when the server closes.
 */
export function startAutoBackups(store, dir, { keepDaily = 7, keepBeforeRestore = 5, checkEveryMs = 60 * 60 * 1000, clock = () => new Date() } = {}) {
  mkdirSync(dir, { recursive: true });

  const files = (re) => readdirSync(dir).filter((f) => re.test(f)).sort();
  const prune = (re, keep) => {
    const all = files(re);
    for (const f of all.slice(0, Math.max(0, all.length - keep))) {
      try {
        unlinkSync(join(dir, f));
      } catch {
        /* in use or already gone: try again next time */
      }
    }
  };

  /** Makes a copy now. kind: 'daily' (at most one per day) or 'before-restore'. Returns the file name, or null. */
  function now(kind = 'daily') {
    const d = clock();
    if (kind === 'daily') {
      const name = `nila-chit-${day(d)}.db`;
      if (files(DAILY).includes(name)) return null;
      store.copyTo(join(dir, name));
      prune(DAILY, keepDaily);
      return name;
    }
    const name = `nila-chit-before-restore-${stamp(d)}.db`;
    store.copyTo(join(dir, name));
    prune(BEFORE_RESTORE, keepBeforeRestore);
    return name;
  }

  const safeDaily = () => {
    try {
      now('daily');
    } catch (e) {
      console.error('Automatic backup failed:', e);
    }
  };
  safeDaily();
  const timer = setInterval(safeDaily, checkEveryMs);
  timer.unref?.();

  return {
    now,
    /** Copies kept, newest first: [{ name, size, at }]. */
    list: () =>
      readdirSync(dir)
        .filter((f) => DAILY.test(f) || BEFORE_RESTORE.test(f))
        .map((f) => {
          const s = statSync(join(dir, f));
          return { name: f, size: s.size, at: s.mtimeMs };
        })
        .sort((a, b) => b.at - a.at),
    dir,
    stop: () => clearInterval(timer),
  };
}
