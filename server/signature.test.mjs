import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './store.mjs';
import { importReceiverSignature } from './index.mjs';

describe('receiver signature import', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it('puts data/receiver-sign.png into Settings once, keeping the company details', () => {
    dir = mkdtempSync(join(tmpdir(), 'nila-sign-'));
    const store = openStore(':memory:');
    store.runOps([{ op: 'put', table: 'settings', row: { key: 'company', name: 'Nila Chits', address: 'Madurai', phone: '1' } }]);
    writeFileSync(join(dir, 'receiver-sign.png'), Buffer.from([137, 80, 78, 71]));
    expect(importReceiverSignature(store, dir)).toBe(true);
    const company = store.snapshot().tables.settings.find((s) => s.key === 'company');
    expect(company).toMatchObject({ name: 'Nila Chits', address: 'Madurai', receiverSignature: 'data:image/png;base64,iVBORw==' });
    expect(existsSync(join(dir, 'receiver-sign.png'))).toBe(false);
    expect(readdirSync(dir).some((f) => f.startsWith('receiver-sign.imported-'))).toBe(true);
    expect(importReceiverSignature(store, dir)).toBe(false);
    store.close();
  });
});
