import { describe, expect, it } from 'vitest';
import { buildSchedule } from '../engine/schedule';
import { toCsv } from './csv';
import { dashboard, dayBook, duesList, groupLedger, memberStatement, monthlySummary, payoutsRegister, type GroupData } from './reports';

// Nila 20-member card, started 1 Jan 2026. Looking at it on 20 Mar 2026.
const nila = buildSchedule({ type: 'bid', members: 20, months: 20, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 });
const TODAY = '2026-03-20';

function nilaData(): GroupData {
  const members = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    groupId: 1,
    ticketNo: i + 1,
    name: i === 0 ? 'முருகன்' : `Member ${i + 1}`,
    phone: `90000000${String(i + 1).padStart(2, '0')}`,
    contactId: 100 + i + 1,
    wonMonth: i === 0 ? 1 : i === 2 ? 3 : null,
  }));
  const payments: GroupData['payments'] = [];
  let r = 0;
  const pay = (memberId: number, month: number, amount: number, paidOn: string, mode = 'cash', lateFee = 0) =>
    payments.push({ groupId: 1, memberId, month, amount, lateFee, paidOn, mode, receiptNo: `R-${String(++r).padStart(6, '0')}` });
  for (let id = 1; id <= 20; id++) {
    pay(id, 1, 6400, '2026-01-05');
    pay(id, 2, 10000, '2026-02-06', id % 2 ? 'cash' : 'upi');
  }
  // Month 3: 17 paid on time, member 18 paid late (₹50 fee), 19 part paid, 20 nothing.
  for (let id = 1; id <= 17; id++) pay(id, 3, 6600, '2026-03-08');
  pay(18, 3, 6600, '2026-03-14', 'upi', 50);
  pay(19, 3, 3000, '2026-03-14');
  return {
    group: { id: 1, name: 'Nila 2L-20', startDate: '2026-01-01', months: 20 },
    rows: nila.rows,
    members,
    payments,
    payouts: [
      { groupId: 1, memberId: 1, month: 1, gross: 128000, deductions: 0, netPaid: 128000, paidOn: '2026-01-15', mode: 'bank', voucherNo: 'P-000001', promissoryNoteSigned: true, guarantor: 'Selvi' },
      { groupId: 1, memberId: null, month: 2, gross: 200000, deductions: 0, netPaid: 200000, paidOn: '2026-02-15', mode: 'bank', voucherNo: 'P-000002', promissoryNoteSigned: false },
    ],
  };
}

describe('reports on the Nila card', () => {
  const data = [nilaData()];

  it('dues list: who owes what on 20 March', () => {
    const d = duesList(data, TODAY);
    expect(d.rows.map((r) => [r.ticketNo, r.months, r.amount])).toEqual([
      [19, [3], 3600],
      [20, [3], 6600],
    ]);
    expect(d.total).toBe(10200);
  });

  it('day book: March receipts with totals by mode', () => {
    const b = dayBook(data, '2026-03-01', '2026-03-31');
    expect(b.rows).toHaveLength(19);
    expect(b.received).toBe(17 * 6600 + 6650 + 3000);
    expect(b.byMode).toEqual([
      { mode: 'cash', received: 17 * 6600 + 3000, paid: 0 },
      { mode: 'upi', received: 6650, paid: 0 },
    ]);
    const jan = dayBook(data, '2026-01-15', '2026-01-15');
    expect(jan.paid).toBe(128000);
    expect(jan.net).toBe(-128000);
  });

  it('monthly summary: March is month 3, ₹1,32,000 due', () => {
    const s = monthlySummary(data, '2026-03');
    expect(s.rows[0]).toMatchObject({ month: 3, due: 132000, collected: 121800, pending: 10200, percent: 92.3 });
    expect(monthlySummary(data, '2025-12').rows).toEqual([]);
  });

  it('group ledger: planned vs actual, with the organiser month', () => {
    const l = groupLedger(data[0]);
    expect(l.rows[0]).toMatchObject({ month: 1, collected: 128000, paidOut: 128000, payee: 'முருகன்', planHeld: 0, actualHeld: 0 });
    expect(l.rows[1]).toMatchObject({ month: 2, organiser: true, collected: 200000, paidOut: 200000, payee: 'Organiser' });
    expect(l.rows[2]).toMatchObject({ month: 3, planCollection: 132000, collected: 121800, paidOut: 0, payee: 'Member 3', actualHeld: 121800 });
  });

  it('member statement: payments, payout and balance for one person', () => {
    const s = memberStatement(data, 101, TODAY);
    expect(s.groups).toHaveLength(1);
    expect(s.paid).toBe(6400 + 10000 + 6600);
    expect(s.outstanding).toBe(0);
    expect(s.received).toBe(128000);
    const late = memberStatement(data, 118, TODAY);
    expect(late.lateFees).toBe(50);
  });

  it('payouts register: paid months and the chosen winner still to be paid', () => {
    const r = payoutsRegister(data);
    expect(r.rows.map((x) => [x.month, x.payee, x.status, x.promissory])).toEqual([
      [1, 'முருகன்', 'Paid', 'Signed'],
      [2, 'Organiser', 'Paid', 'Not needed'],
      [3, 'Member 3', 'Not paid', ''],
    ]);
    expect(r.net).toBe(328000);
  });

  it('dashboard for 20 March', () => {
    expect(dashboard(data, TODAY)).toEqual({
      collectedThisMonth: 17 * 6600 + 6650 + 3000,
      pendingDues: 10200,
      payoutsDueCount: 1,
      payoutsDueAmount: 132000,
      activeGroups: 1,
    });
  });
});

describe('payout deductions', () => {
  // Member 20 owes month 3 (₹6,600); month 4 winner, paid out on 15 Apr with the dues deducted.
  const d = nilaData();
  d.members[19].wonMonth = 4;
  d.payouts.push({ groupId: 1, memberId: 20, month: 4, gross: 136000, deductions: 6600, netPaid: 129400, paidOn: '2026-04-15', mode: 'bank', voucherNo: 'P-000003', promissoryNoteSigned: true });
  d.payments.push({ groupId: 1, memberId: 20, month: 3, amount: 6600, lateFee: 0, paidOn: '2026-04-15', mode: 'adjustment', receiptNo: 'R-000999' });

  it('day book shows the cash paid, not the deduction as money received', () => {
    const b = dayBook([d], '2026-04-15', '2026-04-15');
    expect(b.rows.map((r) => [r.kind, r.received, r.paid])).toEqual([['Payout', 0, 129400]]);
  });

  it('group ledger counts the deduction as collected and the payout in full, so money held matches cash', () => {
    const l = groupLedger(d);
    const cashIn = d.payments.filter((p) => p.mode !== 'adjustment').reduce((a, p) => a + p.amount, 0);
    const cashOut = d.payouts.reduce((a, p) => a + p.netPaid, 0);
    expect(l.rows[3].paidOut).toBe(136000);
    expect(l.held).toBe(cashIn - cashOut);
  });

  it('dues list no longer shows the deducted month', () => {
    expect(duesList([d], '2026-04-20').rows.find((r) => r.ticketNo === 20)?.months).toEqual([4]);
  });
});

describe('CSV', () => {
  it('adds a BOM for Excel, quotes commas and quotes, keeps Tamil, and guards formulas', () => {
    const csv = toCsv(['Name', 'Address', 'Amount'], [['முருகன்', '12, North St', 6600], ['Ravi "RK"', '=cmd()', null]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿Name,Address,Amount\r\nமுருகன்,"12, North St",6600\r\n"Ravi ""RK""","\'=cmd()",\r\n');
  });
});
