import { describe, expect, it } from 'vitest';
import { buildSchedule, type ChitSettings } from './schedule';
import { memberDue, memberLedger, penaltyFor } from './collections';

// A 5-member fixed chit: ₹13,500 a month; prized surcharge ₹500 a month after taking the payout.
const fixed: ChitSettings = { type: 'fixed', members: 5, months: 5, organiserMonth: null, fixedPayment: 13500, penaltyPerMonth: 500, stages: [{ fromMonth: 1, toMonth: 5, amount: 60000, step: 1000 }] };
const rows = buildSchedule(fixed).rows;
const START = '2026-01-01';

describe('prized surcharge (penalty) after taking the payout', () => {
  it('changes nothing when the amount is 0 or the member has not won', () => {
    expect(penaltyFor(4, { wonMonth: 2, penaltyPerMonth: 0 })).toBe(0);
    expect(penaltyFor(4, { wonMonth: null, penaltyPerMonth: 500 })).toBe(0);
    const plain = memberLedger(rows, START, [], '2026-12-31');
    expect(plain.months.map((m) => m.due)).toEqual([13500, 13500, 13500, 13500, 13500]);
    expect(plain.penaltyTotal).toBe(0);
  });

  it('adds the amount from the month after the payout to the last month', () => {
    const rule = { wonMonth: 2, penaltyPerMonth: 500 };
    expect([1, 2, 3, 4, 5].map((m) => penaltyFor(m, rule))).toEqual([0, 0, 500, 500, 500]);
    expect(memberDue(rows[2], rule)).toBe(14000);
    const l = memberLedger(rows, START, [], '2026-12-31', rule);
    expect(l.months.map((m) => [m.due, m.penalty])).toEqual([[13500, 0], [13500, 0], [14000, 500], [14000, 500], [14000, 500]]);
    expect(l.penaltyTotal).toBe(1500);
    expect(l.dueSoFar).toBe(13500 * 5 + 1500);
  });

  it('counts a month as paid only when the prized surcharge is paid too', () => {
    const rule = { wonMonth: 1, penaltyPerMonth: 500 };
    const pay = (month: number, amount: number) => ({ memberId: 1, month, amount, lateFee: 0, paidOn: '2026-02-05' });
    const l = memberLedger(rows, START, [pay(1, 13500), pay(2, 13500)], '2026-02-28', rule);
    expect(l.months[0]).toMatchObject({ status: 'paid', balance: 0 });
    expect(l.months[1]).toMatchObject({ due: 14000, balance: 500, status: 'part' });
    expect(l.outstanding).toBe(500);
    expect(l.paidTotal).toBe(27000); // total a member paid, prized surcharge months included
  });
});
