import { describe, expect, it } from 'vitest';
import {
  allocateDeduction,
  amountInWords,
  calendarMonth,
  chitMonthOn,
  defaultDeduction,
  formatReceiptNo,
  lateFee,
  memberLedger,
  monthDates,
  monthStatus,
  type PaymentLike,
} from './collections';
import { buildSchedule } from './schedule';

// Nila ₹2,00,000 card: 20 members, organiser month 2, starts 1 Jan 2026.
const nila = buildSchedule({ type: 'bid', members: 20, months: 20, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 });
const START = '2026-01-01';

describe('dates', () => {
  it('maps chit months to calendar months, due on the 10th and payout on the 15th', () => {
    expect(calendarMonth('2026-11-20', 3)).toEqual({ year: 2027, month: 1 });
    expect(monthDates(START, 3)).toEqual({ first: '2026-03-01', due: '2026-03-10', payout: '2026-03-15', label: 'Mar 2026' });
  });

  it('finds the chit month for a date', () => {
    expect(chitMonthOn(START, 20, '2026-03-25')).toBe(3);
    expect(chitMonthOn(START, 20, '2025-12-31')).toBe(0);
    expect(chitMonthOn(START, 20, '2027-09-01')).toBe(21);
  });
});

describe('late fee', () => {
  it('charges per started week after the 10th', () => {
    expect(lateFee('2026-03-10', '2026-03-10', 50)).toBe(0);
    expect(lateFee('2026-03-10', '2026-03-11', 50)).toBe(50);
    expect(lateFee('2026-03-10', '2026-03-17', 50)).toBe(50);
    expect(lateFee('2026-03-10', '2026-03-18', 50)).toBe(100);
    expect(lateFee('2026-03-10', '2026-04-02', 0)).toBe(0);
  });
});

describe('status', () => {
  it('is Paid, Part paid, Due before the 10th and Late after it', () => {
    expect(monthStatus(6600, 6600, '2026-03-10', '2026-03-20')).toBe('paid');
    expect(monthStatus(6600, 3000, '2026-03-10', '2026-03-20')).toBe('part');
    expect(monthStatus(6600, 0, '2026-03-10', '2026-03-05')).toBe('due');
    expect(monthStatus(6600, 0, '2026-03-10', '2026-03-11')).toBe('late');
  });
});

describe('Nila member ledger with a partial and a late payment', () => {
  // Member 7: month 1 paid on time, month 2 (organiser month, ₹10,000) paid in full but late,
  // month 3 (₹6,600) only ₹4,000 so far. As of 20 Mar 2026.
  const payments: PaymentLike[] = [
    { memberId: 7, month: 1, amount: 6400, lateFee: 0, paidOn: '2026-01-08' },
    { memberId: 7, month: 2, amount: 10000, lateFee: lateFee('2026-02-10', '2026-02-20', 50), paidOn: '2026-02-20' },
    { memberId: 7, month: 3, amount: 4000, lateFee: 0, paidOn: '2026-03-09' },
  ];
  const ledger = memberLedger(nila.rows, START, payments, '2026-03-20');

  it('works out dues, payments and what is still owed', () => {
    expect(payments[1].lateFee).toBe(100); // 10 days late = 2 weeks x ₹50
    expect(ledger.months.slice(0, 4).map((m) => [m.month, m.due, m.paid, m.balance, m.status])).toEqual([
      [1, 6400, 6400, 0, 'paid'],
      [2, 10000, 10000, 0, 'paid'],
      [3, 6600, 4000, 2600, 'part'],
      [4, 6800, 0, 6800, 'due'],
    ]);
    expect(ledger.dueSoFar).toBe(6400 + 10000 + 6600);
    expect(ledger.paidSoFar).toBe(20400);
    expect(ledger.outstanding).toBe(2600);
    expect(ledger.lateFeesPaid).toBe(100);
  });

  it('deducts unpaid dues from a payout, oldest month first', () => {
    expect(defaultDeduction(ledger, 3)).toBe(2600);
    expect(defaultDeduction(ledger, 4)).toBe(2600 + 6800);
    expect(allocateDeduction(ledger, 5000, 4)).toEqual([
      { month: 3, amount: 2600 },
      { month: 4, amount: 2400 },
    ]);
  });

  it('counts a whole Nila month: 18 paid, 1 part paid, 1 late', () => {
    const asOf = '2026-03-20';
    const all: PaymentLike[] = [];
    for (let id = 1; id <= 20; id++) {
      if (id === 19) all.push({ memberId: id, month: 3, amount: 3000, lateFee: 0, paidOn: '2026-03-12' });
      else if (id !== 20) all.push({ memberId: id, month: 3, amount: 6600, lateFee: 0, paidOn: '2026-03-05' });
    }
    const statuses = Array.from({ length: 20 }, (_, i) => memberLedger(nila.rows, START, all.filter((p) => p.memberId === i + 1), asOf).months[2].status);
    expect(statuses.filter((s) => s === 'paid')).toHaveLength(18);
    expect(statuses[18]).toBe('part');
    expect(statuses[19]).toBe('late');
    const collected = all.reduce((a, p) => a + p.amount, 0);
    expect(collected).toBe(18 * 6600 + 3000);
    expect(nila.rows[2].collection - collected).toBe(3600 + 6600); // pending
  });
});

describe('receipts', () => {
  it('numbers receipts and writes amounts in Indian words', () => {
    expect(formatReceiptNo(1)).toBe('R-000001');
    expect(amountInWords(6600)).toBe('Rupees Six Thousand Six Hundred Only');
    expect(amountInWords(215600)).toBe('Rupees Two Lakh Fifteen Thousand Six Hundred Only');
    expect(amountInWords(12500000)).toBe('Rupees One Crore Twenty Five Lakh Only');
    expect(amountInWords(0)).toBe('Rupees Zero Only');
    expect(amountInWords(101.5)).toBe('Rupees One Hundred One and Fifty Paise Only');
  });
});
