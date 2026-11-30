// Collections, late fees, balances and payouts. Pure functions, no storage.
// Rules from the Nila card: members pay between the 1st and 10th of each month,
// the payout is given on the 15th, and month 1 is the calendar month of the start date.

import type { MonthRow } from './schedule';

export const DUE_DAY = 10;
export const PAYOUT_DAY = 15;

export type PayMode = 'cash' | 'upi' | 'cheque' | 'bank' | 'adjustment';
export const PAY_MODES: { value: PayMode; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'adjustment', label: 'Deducted from payout' },
];
export const modeLabel = (m: string) => PAY_MODES.find((x) => x.value === m)?.label ?? m;

export type MonthStatus = 'paid' | 'part' | 'due' | 'late';
export const STATUS_LABEL: Record<MonthStatus, string> = { paid: 'Paid', part: 'Part paid', due: 'Due', late: 'Late' };

export interface PaymentLike {
  memberId: number;
  month: number;
  amount: number; // towards the month's due
  lateFee: number; // collected on top, does not reduce the due
  paidOn: string; // YYYY-MM-DD
}

// ---------- dates (all as YYYY-MM-DD strings, no time zones) ----------

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function todayIso(now = new Date()): string {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Calendar year and month (1-12) of chit month `month` for a group starting on `startDate`. */
export function calendarMonth(startDate: string, month: number): { year: number; month: number } {
  const [y, m] = startDate.split('-').map(Number);
  const index = y * 12 + (m - 1) + (month - 1);
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthDates(startDate: string, month: number) {
  const c = calendarMonth(startDate, month);
  return {
    first: isoDate(c.year, c.month, 1),
    due: isoDate(c.year, c.month, DUE_DAY),
    payout: isoDate(c.year, c.month, PAYOUT_DAY),
    label: `${MONTH_NAMES[c.month - 1]} ${c.year}`,
  };
}

/** Chit month whose calendar month contains `date`; 0 before the chit starts, months+1 after it ends. */
export function chitMonthOn(startDate: string, months: number, date: string): number {
  const [sy, sm] = startDate.split('-').map(Number);
  const [y, m] = date.split('-').map(Number);
  const n = y * 12 + m - (sy * 12 + sm) + 1;
  return Math.max(0, Math.min(months + 1, n));
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

/** Whole or part weeks after the due date, times the weekly fee. Paying on or before the due date costs nothing. */
export function lateFee(dueDate: string, paidOn: string, feePerWeek: number): number {
  if (!feePerWeek || feePerWeek <= 0) return 0;
  const daysLate = dayNumber(paidOn) - dayNumber(dueDate);
  return daysLate > 0 ? Math.ceil(daysLate / 7) * feePerWeek : 0;
}

export function monthStatus(due: number, paid: number, dueDate: string, today: string): MonthStatus {
  if (paid >= due) return 'paid';
  if (paid > 0) return 'part';
  return today > dueDate ? 'late' : 'due';
}

// ---------- member ledger ----------

export interface LedgerMonth {
  month: number;
  dueDate: string;
  due: number; // the schedule's payment plus any prized surcharge (penalty)
  penalty: number; // prized surcharge included in `due` (after the member took the payout)
  paid: number;
  lateFeePaid: number;
  balance: number; // due - paid, never below 0
  status: MonthStatus;
  isDue: boolean; // due date on or before the "as of" date
}

export interface MemberLedger {
  months: LedgerMonth[];
  dueSoFar: number;
  paidSoFar: number; // payments towards months due so far
  paidTotal: number; // every payment, including advances
  lateFeesPaid: number;
  outstanding: number; // unpaid dues for months due so far
  penaltyDueSoFar: number; // prized surcharges in the months due so far
  penaltyTotal: number; // prized surcharges over the whole chit
}

/** Who pays a prized surcharge: the month they took the payout, and the group's amount per month. */
export interface PenaltyRule {
  wonMonth?: number | null;
  penaltyPerMonth?: number;
}

/**
 * Prized surcharge (penalty) for one member in one month: a member who took the payout in month W pays
 * the group's fixed extra amount every month after W (W+1 to the last month). 0 otherwise.
 */
export function penaltyFor(month: number, rule?: PenaltyRule): number {
  const amount = rule?.penaltyPerMonth ?? 0;
  const won = rule?.wonMonth;
  return amount > 0 && won !== null && won !== undefined && month > won ? amount : 0;
}

/** One member's due for a month: the schedule's payment plus any prized surcharge. */
export const memberDue = (row: Pick<MonthRow, 'month' | 'paymentPerMember'> | undefined, rule?: PenaltyRule) =>
  row ? row.paymentPerMember + penaltyFor(row.month, rule) : 0;

/** One member's dues and payments month by month, as of a date (with their prized surcharge, if any). */
export function memberLedger(rows: MonthRow[], startDate: string, payments: PaymentLike[], asOf: string, rule?: PenaltyRule): MemberLedger {
  const months = rows.map((r) => {
    const { due: dueDate } = monthDates(startDate, r.month);
    const mine = payments.filter((p) => p.month === r.month);
    const paid = sumBy(mine, (p) => p.amount);
    const penalty = penaltyFor(r.month, rule);
    const due = r.paymentPerMember + penalty;
    return {
      month: r.month,
      dueDate,
      due,
      penalty,
      paid,
      lateFeePaid: sumBy(mine, (p) => p.lateFee),
      balance: Math.max(0, due - paid),
      status: monthStatus(due, paid, dueDate, asOf),
      isDue: dueDate <= asOf,
    };
  });
  const dueMonths = months.filter((m) => m.isDue);
  return {
    months,
    dueSoFar: sumBy(dueMonths, (m) => m.due),
    paidSoFar: sumBy(dueMonths, (m) => Math.min(m.paid, m.due)),
    paidTotal: sumBy(payments, (p) => p.amount),
    lateFeesPaid: sumBy(payments, (p) => p.lateFee),
    outstanding: sumBy(dueMonths, (m) => m.balance),
    penaltyDueSoFar: sumBy(dueMonths, (m) => m.penalty),
    penaltyTotal: sumBy(months, (m) => m.penalty),
  };
}

/** Splits a payout deduction across the member's unpaid months, oldest first. */
export function allocateDeduction(ledger: MemberLedger, amount: number, upToMonth?: number): { month: number; amount: number }[] {
  const out: { month: number; amount: number }[] = [];
  let left = amount;
  for (const m of ledger.months) {
    if (left <= 0) break;
    if (upToMonth !== undefined && m.month > upToMonth) break;
    if (m.balance <= 0) continue;
    const take = Math.min(m.balance, left);
    out.push({ month: m.month, amount: take });
    left -= take;
  }
  return out;
}

/** Unpaid dues a payout in `month` should deduct by default: every month up to and including it. */
export function defaultDeduction(ledger: MemberLedger, month: number): number {
  return sumBy(ledger.months.filter((m) => m.month <= month), (m) => m.balance);
}

// ---------- receipts ----------

export const formatReceiptNo = (n: number) => `R-${String(n).padStart(6, '0')}`;
export const formatVoucherNo = (n: number) => `P-${String(n).padStart(6, '0')}`;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (r) parts.push(r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ' ' + ONES[r % 10] : ''}`);
  return parts.join(' ');
}

/** Indian system words: 2,15,600 → "Rupees Two Lakh Fifteen Thousand Six Hundred Only". */
export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    return [
      crore ? `${words(crore)} Crore` : '',
      lakh ? `${below1000(lakh)} Lakh` : '',
      thousand ? `${below1000(thousand)} Thousand` : '',
      rest ? below1000(rest) : '',
    ].filter(Boolean).join(' ');
  };
  return `Rupees ${words(rupees)}${paise ? ` and ${below1000(paise)} Paise` : ''} Only`;
}

export const sumBy = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
