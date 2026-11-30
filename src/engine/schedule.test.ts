import { describe, expect, it } from 'vitest';
import { buildSchedule, type ChitSettings } from './schedule';

// Nila bid chit card: ₹2,00,000, 20 members, 20 months.
const nilaBid: ChitSettings = {
  type: 'bid',
  members: 20,
  months: 20,
  organiserMonth: 2,
  startPayment: 6400,
  paymentStep: 200,
};

// Each row on the card: [month, member pays, payout]
const nilaCard: [number, number, number][] = [
  [1, 6400, 128000], [2, 10000, 200000], [3, 6600, 132000], [4, 6800, 136000],
  [5, 7000, 140000], [6, 7200, 144000], [7, 7400, 148000], [8, 7600, 152000],
  [9, 7800, 156000], [10, 8000, 160000], [11, 8200, 164000], [12, 8400, 168000],
  [13, 8600, 172000], [14, 8800, 176000], [15, 9000, 180000], [16, 9200, 184000],
  [17, 9400, 188000], [18, 9600, 192000], [19, 9800, 196000], [20, 10000, 200000],
];

// Fixed chit card: ₹13,500 a month, 25 members, 25 months.
const fixedChit: ChitSettings = {
  type: 'fixed',
  members: 25,
  months: 25,
  organiserMonth: 2,
  fixedPayment: 13500,
  stages: [
    { fromMonth: 1, toMonth: 10, amount: 300000, step: 0 },
    { fromMonth: 11, toMonth: 25, amount: 320000, step: 5000 },
  ],
};

const fixedCard: number[] = [
  300000, 337500, 300000, 300000, 300000, 300000, 300000, 300000, 300000, 300000,
  320000, 325000, 330000, 335000, 340000, 345000, 350000, 355000, 360000, 365000,
  370000, 375000, 380000, 385000, 390000,
];

describe('bid amount chit (Nila card)', () => {
  const s = buildSchedule(nilaBid);
  it.each(nilaCard)('month %i: pays %i, payout %i', (month, pay, payout) => {
    const row = s.rows[month - 1];
    expect(row.paymentPerMember).toBe(pay);
    expect(row.payout).toBe(payout);
  });
  it('each member pays ₹1,65,800 in total', () => {
    expect(s.totalPaidPerMember).toBe(165800);
  });
  it('month 2 is the organiser month with the full ₹2,00,000', () => {
    expect(s.organiserMonthPayout).toBe(200000);
    expect(s.shortfallMonth).toBeNull();
  });
});

describe('fixed amount chit (₹13,500 x 25 card)', () => {
  const s = buildSchedule(fixedChit);
  it('matches every settlement on the card', () => {
    expect(s.rows.map((r) => r.payout)).toEqual(fixedCard);
  });
  it('collects ₹3,37,500 a month and leaves the organiser ₹75,000', () => {
    expect(s.rows.every((r) => r.collection === 337500)).toBe(true);
    expect(s.totalCollected).toBe(8437500);
    expect(s.totalPaidOut).toBe(8362500);
    expect(s.organiserMargin).toBe(75000);
  });
  it('never runs short of cash', () => {
    expect(s.shortfallMonth).toBeNull();
  });
});

describe('admin edits', () => {
  it('a single-month override replaces the formula for that month', () => {
    const s = buildSchedule({ ...fixedChit, overrides: { 5: { payout: 310000 } } });
    expect(s.rows[4].payout).toBe(310000);
    expect(s.organiserMargin).toBe(65000);
  });
  it('organiser month can be turned off', () => {
    const s = buildSchedule({ ...nilaBid, organiserMonth: null });
    expect(s.rows[1].paymentPerMember).toBe(6600);
    expect(s.rows[19].paymentPerMember).toBe(10200);
  });
  it('flags a cash shortfall', () => {
    const s = buildSchedule({ ...fixedChit, overrides: { 1: { payout: 400000 } } });
    expect(s.shortfallMonth).toBe(1);
  });
});
