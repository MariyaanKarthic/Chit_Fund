import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStore } from './store.mjs';

const nila = { type: 'bid', members: 3, months: 3, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 };

function seed(store) {
  const [group, contact] = store.runOps([
    { op: 'put', table: 'groups', row: { name: 'Nila 2L-3', chitValue: 30000, startDate: '2026-09-01', settings: nila } },
    { op: 'put', table: 'contacts', row: { name: 'Ramana', phone: '9876543210' } },
  ]).result;
  const member = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId: contact.id, name: 'Ramana-1', wonMonth: null } }]).result[0];
  const pay = (month, amount) => ({ op: 'addPayment', payment: { groupId: group.id, memberId: member.id, month, amount, lateFee: 0, paidOn: '2026-09-05', mode: 'cash', reference: '', note: '' } });
  return { group, member, pay };
}

describe('restore keeps receipt and voucher numbers moving forward', () => {
  let store;
  beforeEach(() => (store = openStore(':memory:')));
  afterEach(() => store.close());

  it('never lowers the counters, even from an older backup or one without counters', () => {
    const { pay } = seed(store);
    const old = JSON.parse(JSON.stringify(store.snapshot().tables)); // backup taken before any receipt
    store.runOps([pay(1, 100), pay(1, 200), pay(2, 300)]); // R-000001..R-000003 handed out
    store.runOps([{ op: 'restore', tables: old }]);
    expect(store.runOps([pay(1, 50)]).result[0].receiptNo).toBe('R-000004');

    const noCounters = { ...old, counters: [] };
    store.runOps([{ op: 'restore', tables: noCounters }]);
    expect(store.runOps([pay(1, 50)]).result[0].receiptNo).toBe('R-000005');
  });

  it('continues after the highest receipt in the backup when its counter is missing', () => {
    const { pay } = seed(store);
    store.runOps([pay(1, 100), pay(1, 200)]);
    const backup = JSON.parse(JSON.stringify(store.snapshot().tables));
    const fresh = openStore(':memory:');
    try {
      fresh.runOps([{ op: 'restore', tables: { ...backup, counters: [] } }]);
      const p = fresh.runOps([{ op: 'addPayment', payment: { ...backup.payments[0], id: undefined, amount: 1 } }]).result[0];
      expect(p.receiptNo).toBe('R-000003');
    } finally {
      fresh.close();
    }
  });
});

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from './http.mjs';

describe('attachments are only safe file types', () => {
  let store, app, base, dir, cookie, paymentId;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'nila-att-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    store = openStore(':memory:');
    const { pay } = seed(store);
    paymentId = store.runOps([pay(1, 100)]).result[0].id;
    store.setupAdmin('nila-chit-2026');
    cookie = `nc_session=${store.createSession(store.adminUser().id).token}`;
    app = createAppServer({ store, distDir: dir, port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(await app.listen()).port}`;
  });
  afterEach(async () => {
    await app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const upload = (type, body) => fetch(`${base}/api/attachments?paymentId=${paymentId}`, { method: 'POST', headers: { 'X-Nila-Chit': '1', Cookie: cookie, 'Content-Type': type, 'X-File-Name': 'f' }, body });

  it('refuses SVG and serves files so a browser never runs them', async () => {
    expect((await upload('image/svg+xml', '<svg onload="alert(1)"/>')).status).toBe(400);
    expect((await upload('text/html', '<script>')).status).toBe(400);
    const ok = await upload('image/png', Buffer.from([137, 80, 78, 71]));
    expect(ok.status).toBe(200);
    const { id } = await ok.json();
    const res = await fetch(`${base}/api/attachments/${id}`, { headers: { Cookie: cookie } });
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(res.headers.get('content-security-policy')).toMatch(/sandbox/);

    // an SVG saved before this change is served as a plain download, never as an image
    const old = store.addAttachment({ paymentId, name: 'old.svg', type: 'image/svg+xml' }, Buffer.from('<svg/>')).result;
    const r2 = await fetch(`${base}/api/attachments/${old.id}`, { headers: { Cookie: cookie } });
    expect(r2.headers.get('content-type')).toBe('application/octet-stream');
  });
});

describe('money records only change through their own steps', () => {
  let store;
  beforeEach(() => (store = openStore(':memory:')));
  afterEach(() => store.close());

  it('refuses direct edits of payments, payouts, counters and attachments', () => {
    const { pay } = seed(store);
    const p = store.runOps([pay(1, 100)]).result[0];
    expect(() => store.runOps([{ op: 'update', table: 'payments', id: p.id, changes: { amount: 1 } }])).toThrow(/only be changed/);
    expect(() => store.runOps([{ op: 'delete', table: 'payments', id: p.id }])).toThrow(/only be changed/);
    expect(() => store.runOps([{ op: 'put', table: 'counters', row: { name: 'receipt', value: 0 } }])).toThrow(/only be changed/);
    expect(() => store.runOps([{ op: 'bulkPut', table: 'payouts', rows: [] }])).toThrow(/only be changed/);
    expect(() => store.runOps([{ op: 'put', table: 'attachments', row: { name: 'x' } }])).toThrow(/only be changed/);
    expect(store.snapshot().tables.payments[0].amount).toBe(100);
    // other tables still work as before
    expect(store.runOps([{ op: 'update', table: 'contacts', id: 1, changes: { phone: '1' } }]).result[0].phone).toBe('1');
  });

  it('moves receipts to other months together, keeping receipt numbers, and logs it', () => {
    const { pay } = seed(store);
    const [a, b] = store.runOps([pay(1, 6400), pay(1, 500)]).result;
    const moved = store.runOps([{ op: 'movePayments', moves: [{ id: b.id, month: 2 }] }]).result[0];
    expect(moved[0]).toMatchObject({ id: b.id, month: 2, receiptNo: b.receiptNo });
    expect(store.auditList({ q: 'moved' })[0].description).toBe(`Receipt ${b.receiptNo} for Ramana-1 moved: ${b.receiptNo} month 1 → 2`);
    // a bad month cancels the whole batch
    expect(() => store.runOps([{ op: 'movePayments', moves: [{ id: a.id, month: 2 }, { id: b.id, month: 9 }] }])).toThrow(/not part of this chit/);
    expect(store.snapshot().tables.payments.find((p) => p.id === a.id).month).toBe(1);
  });

  it('saves an overpayment split as both receipts or neither', () => {
    const { pay } = seed(store);
    expect(() => store.runOps([pay(1, 6400), { op: 'addPayment', payment: { memberId: 999 } }])).toThrow(/Member not found/);
    expect(store.snapshot().tables.payments).toHaveLength(0);
    expect(store.runOps([pay(1, 6400), pay(2, 100)]).result.map((p) => p.receiptNo)).toEqual(['R-000001', 'R-000002']);
  });
});

describe('payouts, files and groups can be edited or removed safely', () => {
  let store;
  beforeEach(() => (store = openStore(':memory:')));
  afterEach(() => store.close());

  it('edits a payout (details only) and cancels it with its deduction receipts and files', () => {
    const { group, member, pay } = seed(store);
    store.runOps([pay(1, 100)]);
    const { payout, receipts } = store.runOps([{ op: 'addPayout', payout: { groupId: group.id, memberId: member.id, month: 1, gross: 30000, deductions: 6300, netPaid: 23700, paidOn: '2026-09-15', mode: 'bank', reference: '', promissoryNoteSigned: true, guarantor: '', note: '' }, deductions: [{ month: 1, amount: 6300 }] }]).result[0];
    const edited = store.runOps([{ op: 'updatePayout', id: payout.id, changes: { reference: 'NEFT9', mode: 'upi', netPaid: 1, memberId: 99 } }]).result[0];
    expect(edited).toMatchObject({ reference: 'NEFT9', mode: 'upi', netPaid: 23700, memberId: member.id, voucherNo: payout.voucherNo });
    store.addAttachment({ payoutId: payout.id, name: 'proof.pdf', type: 'application/pdf' }, Buffer.from('%PDF'));
    const out = store.runOps([{ op: 'deletePayout', id: payout.id }]).result[0];
    expect(out).toMatchObject({ voucherNo: 'P-000001', receipts: [receipts[0].receiptNo] });
    const t = store.snapshot().tables;
    expect(t.payouts).toHaveLength(0);
    expect(t.payments.map((p) => p.receiptNo)).toEqual(['R-000001']); // the member's own receipt stays
    expect(t.attachments).toHaveLength(0);
    expect(store.auditList({ module: 'payouts' })[0].description).toMatch(/^Payout P-000001 cancelled/);
  });

  it('removes one attached file', () => {
    const { pay } = seed(store);
    const p = store.runOps([pay(1, 100)]).result[0];
    const f = store.addAttachment({ paymentId: p.id, name: 'upi.png', type: 'image/png' }, Buffer.from([1])).result;
    store.runOps([{ op: 'deleteAttachment', id: f.id }]);
    expect(store.snapshot().tables.attachments).toHaveLength(0);
    expect(store.getBlob(f.id)).toBeUndefined();
  });

  it('takes several deductions from one payout: own dues, another chit of the same person, and other reasons', () => {
    const { group, member } = seed(store);
    const contactId = member.contactId;
    const second = store.runOps([{ op: 'addMember', member: { groupId: group.id, contactId, name: 'Ramana-2', wonMonth: null } }]).result[0];
    const other = store.runOps([{ op: 'addMember', member: { groupId: group.id, name: 'Someone else', wonMonth: null } }]).result[0];
    const base = { groupId: group.id, memberId: member.id, month: 1, gross: 30000, deductions: 0, netPaid: 30000, paidOn: '2026-09-15', mode: 'bank', reference: '', promissoryNoteSigned: true, guarantor: '', note: '' };
    const items = [
      { kind: 'instalment', memberId: second.id, month: 1, amount: 6300 },
      { kind: 'instalment', memberId: member.id, month: 2, amount: 2000 },
      { kind: 'other', reason: 'Borrowed amount', amount: 10000 },
    ];
    expect(() => store.runOps([{ op: 'addPayout', payout: base, items: [{ kind: 'instalment', memberId: other.id, month: 1, amount: 100 }] }])).toThrow(/not the same person/);
    expect(() => store.runOps([{ op: 'addPayout', payout: base, items: [{ kind: 'other', reason: ' ', amount: 100 }] }])).toThrow(/reason/);
    expect(() => store.runOps([{ op: 'addPayout', payout: base, items: [{ kind: 'other', reason: 'x', amount: 40000 }] }])).toThrow(/more than the payout/);
    const { payout, receipts } = store.runOps([{ op: 'addPayout', payout: base, deductions: [{ month: 1, amount: 6300 }], items }]).result[0];
    expect(payout).toMatchObject({ deductions: 24600, netPaid: 5400 });
    expect(payout.deductionItems.map((d) => [d.kind, d.amount])).toEqual([['dues', 6300], ['instalment', 6300], ['instalment', 2000], ['other', 10000]]);
    expect(payout.deductionItems[3].reason).toBe('Borrowed amount');
    expect(receipts.map((r) => [r.memberId, r.month, r.amount, r.payoutId])).toEqual([[member.id, 1, 6300, payout.id], [second.id, 1, 6300, payout.id], [member.id, 2, 2000, payout.id]]);
    expect(store.auditList({ module: 'payouts' })[0].description).toMatch(/Deductions: Unpaid dues · this chit · month 1 ₹6,300 \+ Instalment · Nila 2L-3 · ticket 2 · month 1 ₹6,300 \+ .* \+ Borrowed amount ₹10,000/);
    store.runOps([{ op: 'deletePayout', id: payout.id }]);
    expect(store.snapshot().tables.payments).toHaveLength(0);
  });

  it('saves a receipt from a phone only once, even when it is sent again', () => {
    const { group, member } = seed(store);
    const payment = { groupId: group.id, memberId: member.id, month: 1, amount: 6400, lateFee: 0, paidOn: '2026-09-05', mode: 'cash', reference: '', note: '', clientRef: 'phone-abc-1' };
    const first = store.runOps([{ op: 'addPayment', payment }]).result[0];
    const again = store.runOps([{ op: 'addPayment', payment }]).result[0];
    expect(again).toMatchObject({ id: first.id, receiptNo: first.receiptNo });
    expect(store.snapshot().tables.payments).toHaveLength(1);
    expect(store.auditList({ module: 'collections' }).filter((e) => e.action === 'receipt.created')).toHaveLength(1);
    const other = store.runOps([{ op: 'addPayment', payment: { ...payment, clientRef: 'phone-abc-2' } }]).result[0];
    expect(other.receiptNo).not.toBe(first.receiptNo);
  });

  it('renames an attached file and keeps its extension and content', () => {
    const { pay } = seed(store);
    const p = store.runOps([pay(1, 100)]).result[0];
    const f = store.addAttachment({ paymentId: p.id, name: 'upi.png', type: 'image/png' }, Buffer.from([7])).result;
    const r = store.runOps([{ op: 'renameAttachment', id: f.id, name: ' GPay March ' }]).result[0];
    expect(r.name).toBe('GPay March.png');
    expect(store.runOps([{ op: 'renameAttachment', id: f.id, name: 'cheque.png' }]).result[0].name).toBe('cheque.png');
    expect(() => store.runOps([{ op: 'renameAttachment', id: f.id, name: '  ' }])).toThrow(/Enter a file name/);
    expect(store.getBlob(f.id).data[0]).toBe(7);
    expect(store.auditList({})[0].description).toBe('File GPay March.png renamed to cheque.png');
  });

  it('deletes a group only while no money is recorded in it', () => {
    const { group, pay } = seed(store);
    const r = store.runOps([pay(1, 100)]).result[0];
    expect(() => store.runOps([{ op: 'deleteGroup', id: group.id }])).toThrow(/cannot be deleted/);
    store.runOps([{ op: 'deletePayment', id: r.id }]);
    expect(store.runOps([{ op: 'deleteGroup', id: group.id }]).result[0]).toMatchObject({ name: 'Nila 2L-3', members: 1 });
    expect(store.snapshot().tables.groups).toHaveLength(0);
    expect(store.snapshot().tables.members).toHaveLength(0);
  });
});
