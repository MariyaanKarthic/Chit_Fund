import { describe, expect, it } from 'vitest';
import { buildSchedule, type ChitSettings } from './schedule';

// The real 2L-Chit: 20 members, 20 months, organiser month 2.
const twoLakh: ChitSettings = { type: 'bid', members: 20, months: 20, organiserMonth: 2, startPayment: 6400, paymentStep: 200, organiserPayment: 10000 };

describe('removing the organiser month', () => {
  it('can keep every month exactly as it was, so a member simply takes that month', () => {
    const before = buildSchedule(twoLakh);
    const keep: ChitSettings = { ...twoLakh, organiserMonth: null, overrides: Object.fromEntries(before.rows.map((r) => [r.month, { payment: r.paymentPerMember, payout: r.payout }])) };
    const after = buildSchedule(keep);
    expect(after.rows.map((r) => [r.paymentPerMember, r.payout])).toEqual(before.rows.map((r) => [r.paymentPerMember, r.payout]));
    expect(after.rows.some((r) => r.isOrganiserMonth)).toBe(false);
    expect(after.rows[1]).toMatchObject({ month: 2, paymentPerMember: 10000, payout: 200000 });
    expect(after.totalPaidPerMember).toBe(before.totalPaidPerMember);
  });

  it('or work the amounts out again (each later month moves up one step)', () => {
    const again = buildSchedule({ ...twoLakh, organiserMonth: null });
    expect(again.rows[1].paymentPerMember).toBe(6600);
    expect(again.rows[19].paymentPerMember).toBe(10200);
  });
});
