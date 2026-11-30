import { Plus, X } from 'lucide-react';
import { Select, type Option } from './Dropdown';
import type { FullGroupData } from './data';
import type { Member } from './db';
import { memberLedger, monthDates } from './engine/collections';
import { inr } from './engine/schedule';

/** One extra deduction line in the Record payout popup. */
export interface DeductionLine {
  key: number;
  /** 'other' = any reason (borrowed money, …); otherwise the member id of one of the payee's chits. */
  target: 'other' | number;
  month: number | null;
  amount: string;
  reason: string;
}

/** What the server needs for the extra lines. */
export function linesToItems(lines: DeductionLine[]) {
  return lines.map((l) =>
    l.target === 'other'
      ? { kind: 'other' as const, reason: l.reason.trim(), amount: Number(l.amount) || 0 }
      : { kind: 'instalment' as const, memberId: l.target, month: l.month ?? 0, amount: Number(l.amount) || 0 },
  );
}

/** A line is ready when it has an amount and either a reason or a month. */
export const lineReady = (l: DeductionLine) => (Number(l.amount) || 0) > 0 && (l.target === 'other' ? l.reason.trim() !== '' : l.month !== null);

type Ticket = { m: Member; gd: FullGroupData; own: boolean };

/** The payee's chits in every group (this one included), with the months still unpaid on each. */
function payeeTickets(all: FullGroupData[] | undefined, payee: Member, payoutMonth: number, today: string) {
  const tickets: Ticket[] = (all ?? []).flatMap((gd) =>
    (gd.members as Member[])
      .filter((m) => m.id === payee.id || (payee.contactId !== undefined && payee.contactId !== null && m.contactId === payee.contactId))
      .map((m) => ({ m, gd, own: m.id === payee.id })),
  );
  const monthsFor = (t: Ticket) => {
    const ledger = memberLedger(t.gd.rows, t.gd.group.startDate, t.gd.payments.filter((p) => p.memberId === t.m.id), today, { wonMonth: t.m.wonMonth, penaltyPerMonth: t.gd.group.penaltyPerMonth });
    // On the chit being paid out, months up to the payout month are already in "Unpaid dues".
    return ledger.months.filter((x) => x.balance > 0 && (!t.own || x.month > payoutMonth));
  };
  return { tickets, monthsFor };
}

/** Itemised deductions: this chit's unpaid dues, plus any number of lines (another chit's instalment, or any other reason). */
export function DeductionList({
  all,
  payee,
  payoutMonth,
  today,
  dues,
  duesMonths,
  onDues,
  lines,
  onLines,
}: {
  all: FullGroupData[] | undefined;
  payee: Member;
  payoutMonth: number;
  today: string;
  dues: string;
  duesMonths: string;
  onDues: (v: string) => void;
  lines: DeductionLine[];
  onLines: (l: DeductionLine[]) => void;
}) {
  const { tickets, monthsFor } = payeeTickets(all, payee, payoutMonth, today);
  const ticketLabel = (t: Ticket) => (t.own ? `This chit · ticket ${t.m.ticketNo} (advance)` : `${t.gd.group.name} · ticket ${t.m.ticketNo}`);
  const reasonOptions: Option<string>[] = [
    { value: 'other', label: 'Other reason', hint: 'borrowed amount, loan…' },
    ...tickets.map((t) => {
      const none = monthsFor(t).length === 0;
      return { value: String(t.m.id), label: `Instalment · ${ticketLabel(t)}`, disabled: none, title: none ? 'Nothing unpaid on this chit' : undefined };
    }),
  ];
  const set = (key: number, patch: Partial<DeductionLine>) => onLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function chooseTarget(l: DeductionLine, v: string) {
    if (v === 'other') return set(l.key, { target: 'other', month: null });
    const t = tickets.find((x) => x.m.id === Number(v));
    const first = t ? monthsFor(t)[0] : undefined;
    set(l.key, { target: Number(v), month: first?.month ?? null, amount: first ? String(first.balance) : l.amount });
  }

  function chooseMonth(l: DeductionLine, month: number) {
    const t = tickets.find((x) => x.m.id === l.target);
    const due = t ? monthsFor(t).find((x) => x.month === month) : undefined;
    set(l.key, { month, amount: due ? String(due.balance) : l.amount });
  }

  const add = () => onLines([...lines, { key: Date.now() + Math.random(), target: 'other', month: null, amount: '', reason: '' }]);

  return (
    <div className="ded span-2">
      <div className="ded-head">
        <span className="ded-title">Deductions</span>
        <span className="muted small">Taken out of this payout</span>
      </div>
      <div className="ded-row ded-fixed">
        <div className="ded-reason">
          <strong>Unpaid dues · this chit</strong>
          <span className="muted small">{duesMonths}</span>
        </div>
        <label className="ded-amount"><span className="sr-only">Unpaid dues amount</span><span className="ded-rupee">₹</span><input inputMode="decimal" value={dues} onChange={(e) => onDues(e.target.value)} /></label>
        <span className="ded-x-space" />
      </div>
      {lines.map((l) => {
        const t = l.target === 'other' ? undefined : tickets.find((x) => x.m.id === l.target);
        const monthOptions: Option<number>[] = t ? monthsFor(t).map((x) => ({ value: x.month, label: `Month ${x.month} · ${monthDates(t.gd.group.startDate, x.month).label}`, hint: `${inr(x.balance)} due` })) : [];
        return (
          <div className="ded-row" key={l.key}>
            <div className="ded-reason">
              <Select variant="field" label="Reason" options={reasonOptions} value={l.target === 'other' ? 'other' : String(l.target)} onChange={(v) => chooseTarget(l, v)} layout="list" />
              {l.target === 'other' ? (
                <input value={l.reason} placeholder="e.g. Borrowed amount" maxLength={120} onChange={(e) => set(l.key, { reason: e.target.value })} aria-label="Reason" />
              ) : (
                <Select variant="field" label="Month" placeholder="Choose month" options={monthOptions} value={l.month} onChange={(v) => chooseMonth(l, v)} layout="list" />
              )}
            </div>
            <label className="ded-amount"><span className="sr-only">Amount</span><span className="ded-rupee">₹</span><input inputMode="decimal" value={l.amount} placeholder="0" onChange={(e) => set(l.key, { amount: e.target.value })} /></label>
            <button type="button" className="ded-x" aria-label="Remove this deduction" title="Remove" onClick={() => onLines(lines.filter((x) => x.key !== l.key))}><X size={16} aria-hidden /></button>
          </div>
        );
      })}
      <button type="button" className="ded-add" onClick={add}><Plus size={16} aria-hidden /> Add deduction</button>
      <p className="muted small ded-help">An instalment line marks that month as paid on that chit (a receipt is made). "Other reason" is only written on the payout voucher.</p>
    </div>
  );
}
