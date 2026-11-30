import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from './store.mjs';
import { clientAddress, createAppServer, isPrivateAddress } from './http.mjs';

const nila = { type: 'bid', members: 3, months: 3, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 };

function seed(store) {
  const { result } = store.runOps([
    { op: 'put', table: 'groups', row: { name: 'Nila 2L-3', chitValue: 30000, startDate: '2026-09-01', settings: nila, createdAt: 1 } },
    { op: 'put', table: 'contacts', row: { name: 'முருகன்', phone: '9876543210', email: '', address: 'Madurai', createdAt: 1 } },
    { op: 'put', table: 'contacts', row: { name: 'Lakshmi', phone: '9876543211', email: '', address: 'Chennai', createdAt: 2 } },
  ]);
  return { group: result[0], c1: result[1], c2: result[2] };
}

describe('store', () => {
  let store;
  beforeEach(() => (store = openStore(':memory:')));
  afterEach(() => store.close());

  it('gives rows ids and keeps Tamil text', () => {
    const { group, c1 } = seed(store);
    expect(group.id).toBe(1);
    expect(c1.id).toBe(1);
    expect(store.snapshot().tables.contacts.map((c) => c.name)).toEqual(['முருகன்', 'Lakshmi']);
  });

  it('adds members with the next free ticket, and refuses a full group or the same contact twice', () => {
    const { group, c1, c2 } = seed(store);
    const add = (contactId) => store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId, name: 'x', phone: '', address: '', wonMonth: null } }]).result[0];
    expect(add(c1.id).ticketNo).toBe(1);
    expect(add(c2.id).ticketNo).toBe(2);
    expect(add(c1.id).ticketNo).toBe(3); // the same person can take a second chit (ticket) in the group
    expect(() => add(undefined)).toThrow(/full/);
  });

  it('numbers receipts in order across separate saves and never reuses a number', () => {
    const { group, c1 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'முருகன்', wonMonth: null } }]).result[0];
    const pay = (amount) => ({ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount, lateFee: 0, paidOn: '2026-09-05', mode: 'cash', reference: '', note: '' } });
    const nos = store.runOps([pay(1000), pay(2000), pay(3400)]).result.map((p) => p.receiptNo);
    expect(nos).toEqual(['R-000001', 'R-000002', 'R-000003']);
    store.runOps([{ op: 'deletePayment', id: 3 }]);
    expect(store.runOps([pay(100)]).result[0].receiptNo).toBe('R-000004');
  });

  it('rolls back the whole batch when one operation fails (no number is used up)', () => {
    const { group, c1 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'a', wonMonth: null } }]).result[0];
    const good = { op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount: 1, lateFee: 0, paidOn: '2026-09-05', mode: 'cash' } };
    expect(() => store.runOps([good, { op: 'addPayment', payment: { groupId: group.id, memberId: 999, month: 1, amount: 1 } }])).toThrow(/Member not found/);
    expect(store.snapshot().tables.payments).toHaveLength(0);
    expect(store.runOps([good]).result[0].receiptNo).toBe('R-000001');
  });

  it('edits a payment keeping its receipt number, and cancels it with its files', () => {
    const { group, c1 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'முருகன்', wonMonth: null } }]).result[0];
    const p = store.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount: 1000, lateFee: 0, paidOn: '2026-09-05', mode: 'cash', reference: '', note: '' } }]).result[0];
    const edited = store.runOps([{ op: 'updatePayment', id: p.id, changes: { amount: 1500, lateFee: 50, paidOn: '2026-09-07', mode: 'upi', reference: 'UTR1', note: 'fixed', receiptNo: 'R-999999', memberId: 99, month: 3 } }]).result[0];
    expect(edited).toMatchObject({ receiptNo: 'R-000001', memberId: m.id, month: 1, amount: 1500, lateFee: 50, paidOn: '2026-09-07', mode: 'upi', reference: 'UTR1', note: 'fixed' });
    expect(() => store.runOps([{ op: 'updatePayment', id: p.id, changes: { amount: 0 } }])).toThrow(/more than zero/);
    expect(() => store.runOps([{ op: 'updatePayment', id: p.id, changes: { lateFee: -1 } }])).toThrow(/negative/);

    const file = store.addAttachment({ paymentId: p.id, name: 'proof.png', type: 'image/png' }, Buffer.from([1, 2, 3])).result;
    expect(store.runOps([{ op: 'deletePayment', id: p.id }]).result[0]).toEqual({ id: p.id, receiptNo: 'R-000001' });
    const t = store.snapshot().tables;
    expect(t.payments).toHaveLength(0);
    expect(t.attachments).toHaveLength(0);
    expect(store.getBlob(file.id)).toBeUndefined();
    expect(() => store.runOps([{ op: 'deletePayment', id: p.id }])).toThrow(/not found/);
    expect(store.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount: 1, lateFee: 0, paidOn: '2026-09-05', mode: 'cash' } }]).result[0].receiptNo).toBe('R-000002');
  });

  it('records a payout with a voucher and turns the deduction into settling receipts', () => {
    const { group, c1 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'a', wonMonth: 3 } }]).result[0];
    const { result } = store.runOps([{ op: 'addPayout', payout: { groupId: group.id, memberId: m.id, month: 3, gross: 19800, deductions: 16600, netPaid: 3200, paidOn: '2026-11-15', mode: 'bank', reference: '', promissoryNoteSigned: true, guarantor: '', note: '' }, deductions: [{ month: 2, amount: 10000 }, { month: 3, amount: 6600 }] }]);
    expect(result[0].payout.voucherNo).toBe('P-000001');
    expect(result[0].receipts.map((r) => [r.receiptNo, r.month, r.amount, r.mode, r.payoutId])).toEqual([
      ['R-000001', 2, 10000, 'adjustment', result[0].payout.id],
      ['R-000002', 3, 6600, 'adjustment', result[0].payout.id],
    ]);
    expect(() => store.runOps([{ op: 'addPayout', payout: { groupId: group.id, memberId: m.id, month: 3, paidOn: 'x' } }])).toThrow(/already recorded/);
  });

  it('copies contact edits onto their members, and guards removals', () => {
    const { group, c1, c2 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'முருகன்', phone: '9876543210', wonMonth: null } }]).result[0];
    store.runOps([{ op: 'updateContact', id: c1.id, changes: { name: 'முருகன் K', phone: '9000000001', email: 'm@x.in' } }]);
    expect(store.snapshot().tables.members[0]).toMatchObject({ id: m.id, name: 'முருகன் K', phone: '9000000001', email: 'm@x.in' });
    expect(() => store.runOps([{ op: 'deleteContacts', ids: [c1.id] }])).toThrow(/cannot be removed/);
    store.runOps([{ op: 'deleteContacts', ids: [c2.id] }]);
    store.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount: 1, paidOn: '2026-09-05', mode: 'cash' } }]);
    expect(() => store.runOps([{ op: 'deleteMembers', ids: [m.id] }])).toThrow(/cannot be removed/);
  });

  it('tells listeners what changed, and can replay changes after a sequence number', () => {
    seed(store);
    const events = [];
    store.subscribe((e) => events.push(e));
    const before = store.snapshot().seq;
    store.runOps([{ op: 'update', table: 'contacts', id: 2, changes: { address: 'Salem', nominee: null } }]);
    expect(events).toHaveLength(1);
    expect(events[0].changes[0]).toMatchObject({ table: 'contacts', op: 'put', row: { id: 2, address: 'Salem', nominee: null } });
    expect(store.changesSince(before).changes.map((c) => c.key)).toEqual(['2']);
  });

  it('stores attachment files and restores a backup with them', () => {
    const { group, c1 } = seed(store);
    const m = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: c1.id, name: 'a', wonMonth: null } }]).result[0];
    const p = store.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 1, amount: 1, paidOn: '2026-09-05', mode: 'upi' } }]).result[0];
    const att = store.addAttachment({ paymentId: p.id, name: 'upi.png', type: 'image/png' }, Buffer.from([137, 80, 78, 71])).result;
    expect([...store.getBlob(att.id).data]).toEqual([137, 80, 78, 71]);
    const backup = store.backup();
    expect(backup.tables.attachments[0].blob.__blob).toBe('iVBORw==');

    const other = openStore(':memory:');
    const counts = other.runOps([{ op: 'restore', tables: JSON.parse(JSON.stringify(backup)).tables }]).result[0];
    expect(counts).toMatchObject({ groups: 1, contacts: 2, members: 1, payments: 1, attachments: 1 });
    expect([...other.getBlob(att.id).data]).toEqual([137, 80, 78, 71]);
    // numbering continues after the restored data
    expect(other.runOps([{ op: 'addPayment', payment: { groupId: group.id, memberId: m.id, month: 2, amount: 1, paidOn: 'x', mode: 'cash' } }]).result[0]).toMatchObject({ id: 2, receiptNo: 'R-000002' });
    other.close();
  });

  it('sets the admin password once, checks it, and manages sessions', () => {
    expect(store.hasAdmin()).toBe(false);
    expect(() => store.setupAdmin('short')).toThrow(/8 characters/);
    const admin = store.setupAdmin('nila-chit-2026');
    expect(() => store.setupAdmin('another-password')).toThrow(/already set/);
    expect(store.checkPassword('wrong-password')).toBeUndefined();
    expect(store.checkPassword('nila-chit-2026')?.id).toBe(admin.id);
    const s = store.createSession(admin.id);
    expect(store.sessionUser(s.token)?.name).toBe('admin');
    store.changePassword(admin.id, 'nila-chit-2026', 'new-password-1');
    expect(store.checkPassword('nila-chit-2026')).toBeUndefined();
    store.endSession(s.token);
    expect(store.sessionUser(s.token)).toBeUndefined();
  });
});

describe('http', () => {
  let store, app, base, dir;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nila-http-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Nila Chit</title>');
    store = openStore(':memory:');
    app = createAppServer({ store, distDir: dir, port: 0, host: '127.0.0.1' });
    const addr = await app.listen();
    base = `http://127.0.0.1:${addr.port}`;
  });
  afterEach(async () => {
    await app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const post = (path, body, cookie) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nila-Chit': '1', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];

  it('serves the app, asks for setup, then requires a login for data', async () => {
    expect(await (await fetch(base + '/contacts')).text()).toContain('Nila Chit'); // app pages fall back to index.html
    expect(await (await fetch(base + '/api/status')).json()).toMatchObject({ needsSetup: true, authed: false, local: true });
    expect((await fetch(base + '/api/snapshot')).status).toBe(401);

    const setup = await post('/api/setup', { password: 'nila-chit-2026' });
    expect(setup.status).toBe(200);
    expect(setup.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/);
    const cookie = cookieOf(setup);

    const ops = await post('/api/ops', { ops: [{ op: 'put', table: 'contacts', row: { name: 'முருகன்', phone: '1' } }] }, cookie);
    expect((await ops.json()).results[0]).toMatchObject({ id: 1, name: 'முருகன்' });
    const snap = await (await fetch(base + '/api/snapshot', { headers: { Cookie: cookie } })).json();
    expect(snap.tables.contacts).toHaveLength(1);
  });

  it('refuses wrong passwords, locks out after five tries, and refuses writes without the app header', async () => {
    store.setupAdmin('nila-chit-2026');
    for (let i = 0; i < 5; i++) expect((await post('/api/login', { password: 'nope' })).status).toBe(401);
    expect((await post('/api/login', { password: 'nila-chit-2026' })).status).toBe(429);

    const s = store.createSession(store.adminUser().id);
    const cookie = `nc_session=${s.token}`;
    const noHeader = await fetch(base + '/api/ops', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{"ops":[]}' });
    expect(noHeader.status).toBe(403);
    const otherSite = await fetch(base + '/api/ops', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-Nila-Chit': '1', Origin: 'http://evil.example' }, body: '{"ops":[]}' });
    expect(otherSite.status).toBe(403);
  });

  it('accepts only private network addresses', () => {
    for (const a of ['127.0.0.1', '::1', '::ffff:192.168.31.20', '10.1.2.3', '172.20.0.5', 'fe80::1', '100.73.67.79', '::ffff:100.127.0.1']) expect(isPrivateAddress(a)).toBe(true);
    for (const a of ['8.8.8.8', '172.32.0.1', '::ffff:49.204.1.1', '100.63.0.1', '100.128.0.1']) expect(isPrivateAddress(a)).toBe(false);
  });

  it('uses the phone address behind Tailscale HTTPS, trusting the header only from this PC', () => {
    const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    expect(clientAddress(req('127.0.0.1', '100.73.67.79'))).toBe('100.73.67.79');
    expect(clientAddress(req('::1', '100.73.67.79, 127.0.0.1'))).toBe('100.73.67.79');
    expect(clientAddress(req('127.0.0.1'))).toBe('127.0.0.1');
    expect(clientAddress(req('10.75.182.40', '127.0.0.1'))).toBe('10.75.182.40');
  });

  it('streams live changes to open screens', async () => {
    store.setupAdmin('nila-chit-2026');
    const s = store.createSession(store.adminUser().id);
    const res = await fetch(base + '/api/events', { headers: { Cookie: `nc_session=${s.token}` } });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let text = dec.decode((await reader.read()).value);
    expect(text).toContain('event: hello');
    store.runOps([{ op: 'put', table: 'contacts', row: { name: 'Lakshmi', phone: '2' } }]);
    while (!text.includes('"Lakshmi"')) text += dec.decode((await reader.read()).value);
    expect(text).toMatch(/data: \{"seq":\d+,"changes":\[\{"table":"contacts","op":"put"/);
    await reader.cancel();
  });
});
