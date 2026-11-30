// Chit schedule calculations. Pure functions, no storage, so they can be tested
// against real chit cards and reused by the desktop app and the future server.

export type ChitType = 'bid' | 'fixed';

/** A run of months whose settlement starts at `amount` and rises by `step` each month. */
export interface SettlementStage {
  fromMonth: number; // 1-based, inclusive
  toMonth: number; // 1-based, inclusive
  amount: number; // settlement in the first month of the stage
  step: number; // added each following month (0 = flat)
}

export interface ChitSettings {
  type: ChitType;
  members: number; // member count, set by the Admin
  months: number; // duration, defaults to member count
  /** Month whose full collection goes to the organiser. null = no organiser month. */
  organiserMonth: number | null;

  // Bid amount chit: each member's payment rises month by month.
  startPayment?: number; // payment in the first member month
  paymentStep?: number; // added each member month
  organiserPayment?: number; // payment in the organiser month (defaults to the last month's payment)

  // Fixed amount chit: same payment every month, settlement rises in stages.
  fixedPayment?: number;
  stages?: SettlementStage[];

  /**
   * Prized surcharge (penalty): a member who takes the payout in month W pays this much extra every month
   * after W, to the last month. 0 or missing = none. Offered for fixed amount chits.
   */
  penaltyPerMonth?: number;

  /** Admin overrides for single months, applied after the formula. */
  overrides?: Record<number, { payment?: number; payout?: number }>;
}

export interface MonthRow {
  month: number;
  isOrganiserMonth: boolean;
  paymentPerMember: number;
  collection: number; // payment x members
  payout: number; // amount given to that month's winner
  balance: number; // money held by the company after this month (collections - payouts so far)
}

export interface ScheduleSummary {
  rows: MonthRow[];
  totalPaidPerMember: number;
  totalCollected: number;
  totalPaidOut: number;
  organiserMonthPayout: number;
  /** Collected minus paid out, kept by the organiser at the end. */
  organiserMargin: number;
  /** First month where the company would need more money than it holds, or null. */
  shortfallMonth: number | null;
}

function bidPayments(s: ChitSettings): number[] {
  const start = req(s.startPayment, 'startPayment');
  const step = s.paymentStep ?? 0;
  const payments: number[] = [];
  let k = 0;
  for (let m = 1; m <= s.months; m++) {
    if (m === s.organiserMonth) {
      payments.push(NaN); // filled below once the last payment is known
    } else {
      payments.push(start + k * step);
      k++;
    }
  }
  const memberPayments = payments.filter((p) => !Number.isNaN(p));
  const last = memberPayments[memberPayments.length - 1] ?? start;
  const organiserPayment = s.organiserPayment ?? last;
  return payments.map((p) => (Number.isNaN(p) ? organiserPayment : p));
}

function fixedPayouts(s: ChitSettings): number[] {
  const stages = s.stages ?? [];
  const payouts: number[] = [];
  for (let m = 1; m <= s.months; m++) {
    const stage = stages.find((st) => m >= st.fromMonth && m <= st.toMonth);
    payouts.push(stage ? stage.amount + (m - stage.fromMonth) * stage.step : 0);
  }
  return payouts;
}

export function buildSchedule(s: ChitSettings): ScheduleSummary {
  validate(s);
  const n = s.members;
  const payments =
    s.type === 'bid'
      ? bidPayments(s)
      : Array.from({ length: s.months }, () => req(s.fixedPayment, 'fixedPayment'));
  const payouts =
    s.type === 'bid' ? payments.map((p) => p * n) : fixedPayouts(s);

  const rows: MonthRow[] = [];
  let balance = 0;
  let shortfallMonth: number | null = null;
  for (let i = 0; i < s.months; i++) {
    const month = i + 1;
    const o = s.overrides?.[month];
    const isOrganiserMonth = month === s.organiserMonth;
    const paymentPerMember = o?.payment ?? payments[i];
    const collection = paymentPerMember * n;
    // The organiser's month pays out the whole collection.
    const payout = o?.payout ?? (isOrganiserMonth ? collection : payouts[i]);
    balance += collection - payout;
    if (balance < 0 && shortfallMonth === null) shortfallMonth = month;
    rows.push({ month, isOrganiserMonth, paymentPerMember, collection, payout, balance });
  }

  const totalCollected = sum(rows.map((r) => r.collection));
  const totalPaidOut = sum(rows.map((r) => r.payout));
  return {
    rows,
    totalPaidPerMember: sum(rows.map((r) => r.paymentPerMember)),
    totalCollected,
    totalPaidOut,
    organiserMonthPayout: rows.find((r) => r.isOrganiserMonth)?.payout ?? 0,
    organiserMargin: totalCollected - totalPaidOut,
    shortfallMonth,
  };
}

function validate(s: ChitSettings) {
  if (!Number.isInteger(s.members) || s.members < 2) throw new Error('Member count must be 2 or more');
  if (!Number.isInteger(s.months) || s.months < 1) throw new Error('Months must be 1 or more');
  if (s.organiserMonth !== null && (s.organiserMonth < 1 || s.organiserMonth > s.months))
    throw new Error('Organiser month must be within the chit duration');
}

function req(v: number | undefined, name: string): number {
  if (v === undefined || Number.isNaN(v)) throw new Error(`${name} is required`);
  return v;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Indian number format: 3,37,500 */
export const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
