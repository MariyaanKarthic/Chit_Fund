import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './store.mjs';
import { createAppServer } from './http.mjs';
import { deviceName, diff } from './audit.mjs';

const nila = { type: 'bid', members: 3, months: 3, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 };

describe('history log', () => {
  let store;
  beforeEach(() => (store = openStore(':memory:')));
  afterEach(() => store.close());

  it('writes a plain-English entry for every change, newest first, with who did it', () => {
    const [group, contact] = store.runOps([
      { op: 'put', table: 'groups', row: { name: 'Nila 2L-3', chitValue: 30000, startDate: '2026-09-01', settings: nila } },
      { op: 'put', table: 'contacts', row: { name: 'Ramana', phone: '9876543210' } },
    ], 'admin · Desktop app (this PC)').result;
    const member = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: contact.id, name: 'Ramana-1', wonMonth: null } }]).result[0];
    const p = store.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: member.id, month: 3, amount: 6400, lateFee: 0, paidOn: '2026-11-05', mode: 'cash' } }]).result[0];
    store.runOps([{ op: 'updatePayment', id: p.id, changes: { amount: 6000 } }]);
    store.runOps([{ op: 'deletePayment', id: p.id }]);
    store.runOps([{ op: 'updateContact', id: contact.id, changes: { phone: '9876500000' } }]);
    store.runOps([{ op: 'saveRowOrder', table: 'contacts', ids: [contact.id] }]); // housekeeping: not logged

    const all = store.auditList();
    expect(all.map((e) => e.description)).toEqual([
      'Contact Ramana edited: phone 9876543210 → 9876500000',
      'Receipt R-000001 cancelled for Ramana-1 in Nila 2L-3 (month 3, ₹6,000)',
      'Receipt R-000001 edited for Ramana-1: amount ₹6,400 → ₹6,000',
      'Receipt R-000001 recorded for Ramana-1 in Nila 2L-3 (month 3, ₹6,400)',
      'Ramana-1 added to Nila 2L-3 (ticket 1)',
      'Contact Ramana added (9876543210)',
      'Group Nila 2L-3 created (₹30,000, 3 members, 3 months)',
    ]);
    expect(all.at(-1)).toMatchObject({ module: 'groups', action: 'group.created', performedBy: 'admin · Desktop app (this PC)' });
    expect(all[2].detail.changes).toEqual([{ field: 'amount', label: 'amount', from: 6400, to: 6000 }]);
    expect(store.auditList({ module: 'collections' })).toHaveLength(3);
    expect(store.auditList({ module: 'contacts,groups' })).toHaveLength(3);
    expect(store.auditList({ q: 'cancelled' })).toHaveLength(1);
    expect(store.auditList({ from: '2000-01-01', to: '2000-01-02' })).toHaveLength(0);
  });

  it('logs nothing for a failed batch, and keeps history through a backup restore', () => {
    store.runOps([{ op: 'put', table: 'contacts', row: { name: 'A' } }]);
    expect(() => store.runOps([{ op: 'put', table: 'contacts', row: { name: 'B' } }, { op: 'addPayment', payment: { memberId: 99 } }])).toThrow();
    expect(store.auditList()).toHaveLength(1);
    store.runOps([{ op: 'restore', tables: { contacts: [{ id: 5, name: 'C' }] } }]);
    expect(store.auditList().map((e) => e.action)).toEqual(['backup.restored', 'contact.added']);
  });

  it('hides photos and signatures in the change details', () => {
    expect(diff({ photo: 'data:a', name: 'X' }, { photo: 'data:b', name: 'Y' })).toEqual([
      { field: 'photo', label: 'photo', from: 'set', to: 'set' },
      { field: 'name', label: 'name', from: 'X', to: 'Y' },
    ]);
    expect(deviceName('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(deviceName('desktop app')).toBe('Desktop app');
  });
});

describe('history over http', () => {
  let store, app, base, dir;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nila-audit-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    store = openStore(':memory:');
    app = createAppServer({ store, distDir: dir, port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(await app.listen()).port}`;
  });
  afterEach(async () => {
    await app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const post = (path, body, cookie) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nila-Chit': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });

  it('logs logins (never the password) and serves the log to logged-in screens only', async () => {
    store.setupAdmin('nila-chit-2026');
    expect((await fetch(base + '/api/audit')).status).toBe(401);
    for (let i = 0; i < 5; i++) await post('/api/login', { password: 'wrong-guess' });
    const ok = await post('/api/login', { password: 'nila-chit-2026' }); // locked out for a minute
    expect(ok.status).toBe(429);
    const s = store.createSession(store.adminUser().id, 'desktop app');
    const cookie = `nc_session=${s.token}`;
    await post('/api/ops', { ops: [{ op: 'put', table: 'contacts', row: { name: 'Lakshmi', phone: '2' } }] }, cookie);
    const { entries } = await (await fetch(base + '/api/audit?module=login,contacts', { headers: { Cookie: cookie } })).json();
    expect(entries[0]).toMatchObject({ module: 'contacts', description: 'Contact Lakshmi added (2)', performedBy: 'admin · Desktop app (this PC)' });
    expect(entries[1]).toMatchObject({ action: 'login.locked' });
    expect(entries.filter((e) => e.action === 'login.failed')).toHaveLength(4);
    expect(JSON.stringify(entries)).not.toContain('wrong-guess');
  });
});
