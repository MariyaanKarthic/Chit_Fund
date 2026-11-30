// Report calculations. Pure functions over plain data, so they can be tested and reused.

import { chitMonthOn, memberDue, memberLedger, monthDates, sumBy, type MemberLedger, type PaymentLike, type PenaltyRule } from '../engine/collections';
import type { MonthRow } from '../engine/schedule';

export interface RGroup { id: number; name: string; startDate: string; months: number; /** prized surcharge per month after a member's payout */ penaltyPerMonth?: number }
export interface RMember { id: number; groupId: number; ticketNo: number; name: string; phone: string; contactId?: number; wonMonth: number | null; status?: string }
export interface RPayment extends PaymentLike { id?: number; groupId: number; receiptNo: string; mode: string; reference?: string }
export interface RPayout { id?: number; groupId: number; memberId: number | null; month: number; gross: number; deductions: number; netPaid: number; paidOn: string; mode: string; voucherNo: string; promissoryNoteSigned: boolean; guarantor?: string }

/** Everything about one group a report needs. */
export interface GroupData {
  group: RGroup;
  rows: MonthRow[]; // the schedule
  members: RMember[];
  payments: RPayment[];
  payouts: RPayout[];
}

/** A member's prized surcharge rule in a group: the month they took the payout, and the group's amount. */
export const penaltyRule = (d: Pick<GroupData, 'group'>, member?: Pick<RMember, 'wonMonth'> | null): PenaltyRule => ({ wonMonth: member?.wonMonth ?? null, penaltyPerMonth: d.group.penaltyPerMonth ?? 0 });

export const ledgerOf = (d: GroupData, memberId: number, asOf: string): MemberLedger =>
  memberLedger(d.rows, d.group.startDate, d.payments.filter((p) => p.memberId === memberId), asOf, penaltyRule(d, d.members.find((m) => m.id === memberId)));

const payeeName = (d: GroupData, memberId: number | null) =>
  memberId === null ? 'Organiser' : d.members.find((m) => m.id === memberId)?.name ?? `Member ${memberId}`;

// 1. Dues list ------------------------------------------------------------

export interface DueRow { groupId: number; group: string; memberId: number; ticketNo: number; name: string; phone: string; months: number[]; amount: number }

/** Members who owe money for months whose due date is on or before `asOf`. */
export function duesList(data: GroupData[], asOf: string) {
  const rows: DueRow[] = [];
  for (const d of data) {
    for (const m of [...d.members].sort((a, b) => a.ticketNo - b.ticketNo)) {
      const l = ledgerOf(d, m.id, asOf);
      if (l.outstanding <= 0) continue;
      rows.push({
        groupId: d.group.id,
        group: d.group.name,
        memberId: m.id,
        ticketNo: m.ticketNo,
        name: m.name,
        phone: m.phone,
        months: l.months.filter((x) => x.isDue && x.balance > 0).map((x) => x.month),
        amount: l.outstanding,
      });
    }
  }
  return { rows, total: sumBy(rows, (r) => r.amount) };
}

// 2. Day book ------------------------------------------------------------

export interface DayBookRow { date: string; kind: 'Receipt' | 'Payout'; no: string; group: string; name: string; month: number; mode: string; received: number; paid: number }

/**
 * Cash book: receipts (amount + late fee) and payouts (net paid) between two dates, inclusive.
 * Dues deducted from a payout are left out: no cash changed hands, and the payout row already shows the net.
 */
export function dayBook(data: GroupData[], from: string, to: string) {
  const rows: DayBookRow[] = [];
  for (const d of data) {
    for (const p of d.payments) {
      if (p.paidOn < from || p.paidOn > to || p.mode === 'adjustment') continue;
      rows.push({ date: p.paidOn, kind: 'Receipt', no: p.receiptNo, group: d.group.name, name: payeeName(d, p.memberId), month: p.month, mode: p.mode, received: p.amount + p.lateFee, paid: 0 });
    }
    for (const p of d.payouts) {
      if (p.paidOn < from || p.paidOn > to) continue;
      rows.push({ date: p.paidOn, kind: 'Payout', no: p.voucherNo, group: d.group.name, name: payeeName(d, p.memberId), month: p.month, mode: p.mode, received: 0, paid: p.netPaid });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
  const byMode = new Map<string, { received: number; paid: number }>();
  for (const r of rows) {
    const t = byMode.get(r.mode) ?? { received: 0, paid: 0 };
    t.received += r.received;
    t.paid += r.paid;
    byMode.set(r.mode, t);
  }
  const received = sumBy(rows, (r) => r.received);
  const paid = sumBy(rows, (r) => r.paid);
  return { rows, byMode: [...byMode.entries()].map(([mode, t]) => ({ mode, ...t })), received, paid, net: received - paid };
}

// 3. Monthly collection summary --------------------------------------------

export interface SummaryRow { groupId: number; group: string; month: number; label: string; due: number; collected: number; pending: number; percent: number }

/** For a calendar month (YYYY-MM): each running group's due, collected and pending for that chit month. */
export function monthlySummary(data: GroupData[], yearMonth: string) {
  const rows: SummaryRow[] = [];
  for (const d of data) {
    const month = chitMonthOn(d.group.startDate, d.group.months, `${yearMonth}-01`);
    if (month < 1 || month > d.group.months) continue;
    const row = d.rows[month - 1];
    const due = sumBy(d.members, (m) => memberDue(row, penaltyRule(d, m)));
    const collected = sumBy(d.payments.filter((p) => p.month === month), (p) => p.amount);
    rows.push({
      groupId: d.group.id,
      group: d.group.name,
      month,
      label: monthDates(d.group.startDate, month).label,
      due,
      collected,
      pending: Math.max(0, due - collected),
      percent: due > 0 ? Math.round((collected / due) * 1000) / 10 : 0,
    });
  }
  const due = sumBy(rows, (r) => r.due);
  const collected = sumBy(rows, (r) => r.collected);
  return { rows, due, collected, pending: sumBy(rows, (r) => r.pending), percent: due > 0 ? Math.round((collected / due) * 1000) / 10 : 0 };
}

// 4. Group ledger ----------------------------------------------------------

export interface LedgerRow { month: number; label: string; organiser: boolean; planCollection: number; collected: number; planPayout: number; paidOut: number; payee: string; planHeld: number; actualHeld: number }

/** Month by month: planned vs actual collections and payouts, and money held. */
export function groupLedger(d: GroupData) {
  let actualHeld = 0;
  const rows: LedgerRow[] = d.rows.map((r) => {
    const collected = sumBy(d.payments.filter((p) => p.month === r.month), (p) => p.amount);
    const outs = d.payouts.filter((p) => p.month === r.month);
    // Deductions are counted as collections (they settle dues), so the payout counts in full.
    const paidOut = sumBy(outs, (p) => p.gross);
    actualHeld += collected - paidOut;
    const winner = r.isOrganiserMonth ? 'Organiser' : d.members.find((m) => m.wonMonth === r.month)?.name ?? '';
    return {
      month: r.month,
      label: monthDates(d.group.startDate, r.month).label,
      organiser: r.isOrganiserMonth,
      planCollection: r.collection,
      collected,
      planPayout: r.payout,
      paidOut,
      payee: outs.length ? outs.map((p) => payeeName(d, p.memberId)).join(', ') : winner,
      planHeld: r.balance,
      actualHeld,
    };
  });
  return {
    rows,
    planCollection: sumBy(rows, (r) => r.planCollection),
    collected: sumBy(rows, (r) => r.collected),
    planPayout: sumBy(rows, (r) => r.planPayout),
    paidOut: sumBy(rows, (r) => r.paidOut),
    held: actualHeld,
  };
}

// 5. Member statement -------------------------------------------------------

export interface StatementGroup {
  groupId: number;
  group: string;
  memberId: number;
  ticketNo: number;
  ledger: MemberLedger;
  payments: RPayment[];
  payouts: RPayout[];
  received: number; // net payouts received
}

/** A contact's dues, payments and payouts in every group they belong to. */
export function memberStatement(data: GroupData[], contactId: number, asOf: string) {
  const groups: StatementGroup[] = [];
  for (const d of data) {
    for (const m of d.members.filter((x) => x.contactId === contactId)) {
      const payouts = d.payouts.filter((p) => p.memberId === m.id);
      groups.push({
        groupId: d.group.id,
        group: d.group.name,
        memberId: m.id,
        ticketNo: m.ticketNo,
        ledger: ledgerOf(d, m.id, asOf),
        payments: d.payments.filter((p) => p.memberId === m.id).sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
        payouts,
        received: sumBy(payouts, (p) => p.netPaid),
      });
    }
  }
  return {
    groups,
    dueSoFar: sumBy(groups, (g) => g.ledger.dueSoFar),
    paid: sumBy(groups, (g) => g.ledger.paidTotal),
    lateFees: sumBy(groups, (g) => g.ledger.lateFeesPaid),
    outstanding: sumBy(groups, (g) => g.ledger.outstanding),
    received: sumBy(groups, (g) => g.received),
  };
}

// 6. Payouts register ------------------------------------------------------

export interface RegisterRow { groupId: number; group: string; month: number; label: string; payee: string; ticketNo: number | null; plan: number; gross: number; deductions: number; net: number; paidOn: string; voucherNo: string; mode: string; promissory: string; guarantor: string; status: 'Paid' | 'Not paid' }

/** Every month of every group: who won, and the payout if it has been made. */
export function payoutsRegister(data: GroupData[]) {
  const rows: RegisterRow[] = [];
  for (const d of data) {
    for (const r of d.rows) {
      const outs = d.payouts.filter((p) => p.month === r.month);
      const winner = r.isOrganiserMonth ? null : d.members.find((m) => m.wonMonth === r.month);
      if (outs.length === 0) {
        if (!r.isOrganiserMonth && !winner) continue; // nobody chosen yet
        rows.push({ groupId: d.group.id, group: d.group.name, month: r.month, label: monthDates(d.group.startDate, r.month).label, payee: r.isOrganiserMonth ? 'Organiser' : winner!.name, ticketNo: winner?.ticketNo ?? null, plan: r.payout, gross: 0, deductions: 0, net: 0, paidOn: '', voucherNo: '', mode: '', promissory: '', guarantor: '', status: 'Not paid' });
      }
      for (const p of outs) {
        const m = p.memberId === null ? null : d.members.find((x) => x.id === p.memberId);
        rows.push({ groupId: d.group.id, group: d.group.name, month: r.month, label: monthDates(d.group.startDate, r.month).label, payee: payeeName(d, p.memberId), ticketNo: m?.ticketNo ?? null, plan: r.payout, gross: p.gross, deductions: p.deductions, net: p.netPaid, paidOn: p.paidOn, voucherNo: p.voucherNo, mode: p.mode, promissory: p.memberId === null ? 'Not needed' : p.promissoryNoteSigned ? 'Signed' : 'Not signed', guarantor: p.guarantor ?? '', status: 'Paid' });
      }
    }
  }
  return { rows, gross: sumBy(rows, (r) => r.gross), deductions: sumBy(rows, (r) => r.deductions), net: sumBy(rows, (r) => r.net) };
}

// Dashboard ---------------------------------------------------------------

/** Headline numbers for today: collected this calendar month, dues outstanding, payouts due this month, running groups. */
export function dashboard(data: GroupData[], today: string) {
  const ym = today.slice(0, 7);
  let collectedThisMonth = 0;
  let pendingDues = 0;
  let payoutsDueCount = 0;
  let payoutsDueAmount = 0;
  let activeGroups = 0;
  for (const d of data) {
    collectedThisMonth += sumBy(d.payments.filter((p) => p.paidOn.startsWith(ym) && p.mode !== 'adjustment'), (p) => p.amount + p.lateFee);
    for (const m of d.members) pendingDues += ledgerOf(d, m.id, today).outstanding;
    const month = chitMonthOn(d.group.startDate, d.group.months, today);
    if (month >= 1 && month <= d.group.months) {
      activeGroups++;
      if (!d.payouts.some((p) => p.month === month)) {
        payoutsDueCount++;
        payoutsDueAmount += d.rows[month - 1].payout;
      }
    }
  }
  return { collectedThisMonth, pendingDues, payoutsDueCount, payoutsDueAmount, activeGroups };
}
