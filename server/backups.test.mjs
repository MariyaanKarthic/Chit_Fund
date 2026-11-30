import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './store.mjs';
import { startAutoBackups } from './backups.mjs';

describe('automatic backups', () => {
  let dir, store, backups;
  afterEach(() => {
    backups?.stop();
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('copies the whole database once a day, keeps the last 7, and copies before a restore', () => {
    dir = mkdtempSync(join(tmpdir(), 'nila-bk-'));
    store = openStore(join(dir, 'nila-chit.db'));
    store.runOps([{ op: 'put', table: 'contacts', row: { name: 'Ramana', phone: '1' } }]);
    let now = new Date(2026, 10, 1, 9, 0, 0);
    backups = startAutoBackups(store, join(dir, 'backups'), { clock: () => now, checkEveryMs: 1e9 });
    const bdir = join(dir, 'backups');
    expect(readdirSync(bdir)).toEqual(['nila-chit-2026-11-01.db']); // made at start
    expect(backups.now('daily')).toBeNull(); // only one a day

    // the copy is a working database with the data in it
    const copy = openStore(join(bdir, 'nila-chit-2026-11-01.db'));
    expect(copy.snapshot().tables.contacts.map((c) => c.name)).toEqual(['Ramana']);
    copy.close();

    for (let d = 2; d <= 10; d++) {
      now = new Date(2026, 10, d, 9, 0, 0);
      backups.now('daily');
    }
    const daily = readdirSync(bdir).filter((f) => /^nila-chit-\d/.test(f));
    expect(daily).toHaveLength(7);
    expect(daily[0]).toBe('nila-chit-2026-11-04.db');

    const name = backups.now('before-restore');
    expect(name).toMatch(/^nila-chit-before-restore-2026-11-10-090000\.db$/);
    expect(existsSync(join(bdir, name))).toBe(true);
    expect(backups.list()[0]).toMatchObject({ name });
  });
});
