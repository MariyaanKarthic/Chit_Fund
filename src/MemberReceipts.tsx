import { useState } from 'react';
import { ArrowLeft, Eye, Layers, Paperclip, Pencil, Phone, Receipt, Wallet } from 'lucide-react';
import Avatar from './Avatar';
import DataTable, { type Column } from './DataTable';
import { Select } from './Dropdown';
import EditPaymentDialog from './EditPaymentDialog';
import { HistoryButton } from './History';
import { PaymentDialog, ReceiptDialog } from './Collections';
import { useAttachmentCounts } from './Attachments';
import { useCompany, useGroupsData } from './data';
import type { Member, Payment } from './db';
import { memberDue, memberLedger, modeLabel, monthDates, monthStatus, sumBy, todayIso } from './engine/collections';
import { inr } from './engine/schedule';
import { fmtDate, IconAction, IconActions, Stat, StatusPill } from './ui';
import { penaltyRule } from './reports/reports';

/**
 * Receipts of one member in one group, on their own page (opened from Collections).
 * Shows every receipt, or one month's, with view / print / share, edit and cancel.
 */
export default function MemberReceipts({ groupId, memberId, month: initialMonth, onBack }: { groupId: number; memberId: number; month?: number; onBack: (month?: number) => void }) {
  const data = useGroupsData(groupId)?.[0];
  const company = useCompany();
  const counts = useAttachmentCounts();
  const [month, setMonth] = useState<number | 'all'>(initialMonth ?? 'all');
  const [viewing, setViewing] = useState<{ payment?: Payment; payments?: Payment[]; month?: number } | null>(null);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [paying, setPaying] = useState(false);

  if (!data) return null;
  const member = data.members.find((m) => m.id === memberId) as Member | undefined;
  if (!member) {
    return (
      <>
        <button type="button" className="back-link" onClick={() => onBack()}><ArrowLeft size={16} aria-hidden /> Collections</button>
        <div className="card muted">This member is no longer in the group.</div>
      </>
    );
  }

  const today = todayIso();
  const all = (data.payments.filter((p) => p.memberId === memberId) as Payment[]).sort((a, b) => b.paidOn.localeCompare(a.paidOn) || (b.id ?? 0) - (a.id ?? 0));
  const rule = penaltyRule(data, member);
  const ledger = memberLedger(data.rows, data.group.startDate, all, today, rule);
  const shown = month === 'all' ? all : all.filter((p) => p.month === month);

  const selMonth = month === 'all' ? null : month;
  const selDue = selMonth ? memberDue(data.rows[selMonth - 1], rule) : 0;
  const selPaid = selMonth ? sumBy(all.filter((p) => p.month === selMonth), (p) => p.amount) : 0;
  const selBalance = Math.max(0, selDue - selPaid);
  const selDates = selMonth ? monthDates(data.group.startDate, selMonth) : null;
  // "Record payment" goes to the chosen month, or the first month that still has a balance.
  const nextUnpaid = ledger.months.find((m) => m.balance > 0);
  const payMonth = selMonth && selBalance > 0 ? { month: selMonth, balance: selBalance } : !selMonth && nextUnpaid ? { month: nextUnpaid.month, balance: nextUnpaid.balance } : null;
  const totalDueSoFar = sumBy(ledger.months.filter((m) => m.isDue), (m) => m.due);
  const monthsPaid = ledger.months.filter((m) => m.due > 0 && m.balance <= 0).length;

  const monthOptions = [
    { value: 'all', label: 'All months', hint: `${all.length} receipts` },
    ...data.rows.map((r) => {
      const paid = sumBy(all.filter((p) => p.month === r.month), (p) => p.amount);
      const n = all.filter((p) => p.month === r.month).length;
      return { value: String(r.month), label: `Month ${r.month} · ${monthDates(data.group.startDate, r.month).label}`, hint: n ? `${n} · ${inr(paid)}` : paid >= memberDue(r, rule) ? 'paid' : '—' };
    }),
  ];

  const columns: Column<Payment>[] = [
    { key: 'receipt', label: 'Receipt no', sortValue: (p) => p.receiptNo, render: (p) => <strong className="nowrap">{p.receiptNo}</strong> },
    { key: 'month', label: 'Month', sortValue: (p) => p.month, exportValue: (p) => p.month, render: (p) => <>{p.month}<div className="muted small">{monthDates(data.group.startDate, p.month).label}</div></> },
    { key: 'date', label: 'Paid on', sortValue: (p) => p.paidOn, exportValue: (p) => fmtDate(p.paidOn), render: (p) => <span className="nowrap">{fmtDate(p.paidOn)}</span> },
    { key: 'mode', label: 'Mode', sortValue: (p) => p.mode, exportValue: (p) => modeLabel(p.mode), render: (p) => modeLabel(p.mode) },
    { key: 'reference', label: 'Reference', sortValue: (p) => p.reference, render: (p) => p.reference || <span className="muted">—</span> },
    { key: 'amount', label: 'Amount', className: 'num', sortValue: (p) => p.amount, exportValue: (p) => p.amount, render: (p) => inr(p.amount) },
    { key: 'total', label: 'Total', className: 'num', sortValue: (p) => p.amount + p.lateFee, exportValue: (p) => p.amount + p.lateFee, render: (p) => <strong>{inr(p.amount + p.lateFee)}</strong> },
    { key: 'files', label: 'Files', sortValue: (p) => counts.payments.get(p.id!) ?? 0, exportValue: (p) => counts.payments.get(p.id!) ?? 0, render: (p) => (counts.payments.get(p.id!) ? <span className="nowrap files-count"><Paperclip size={14} aria-hidden /> {counts.payments.get(p.id!)}</span> : '') },
    { key: 'note', label: 'Note', sortValue: (p) => p.note, render: (p) => (p.payoutId != null ? <span className="muted small">{p.note || 'Deducted from payout'}</span> : p.note) },
  ];

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <button type="button" className="back-link" onClick={() => onBack(selMonth ?? undefined)}><ArrowLeft size={16} aria-hidden /> Collections</button>
        <span className="crumb-sep" aria-hidden>›</span>
        <span>{data.group.name}</span>
        <span className="crumb-sep" aria-hidden>›</span>
        <span aria-current="page">{member.name} · Receipts</span>
      </nav>

      <div className="toolbar">
        <div className="receipts-head">
          <Avatar name={member.name} photo={member.photo} size={56} isOrganiser={member.ticketNo === data.full.settings.organiserMonth} />
          <div>
            <h1 style={{ margin: 0 }}>Receipts · {member.name}</h1>
            <div className="muted receipts-sub">
              <span><Layers size={14} aria-hidden /> {data.group.name}</span>
              <span>Ticket {member.ticketNo}</span>
              <span>Chit value {inr(data.full.chitValue)}</span>
              {member.phone && <span><Phone size={14} aria-hidden /> {member.phone}</span>}
            </div>
          </div>
        </div>
        <div className="toolbar-actions">
          <HistoryButton module="collections" title="Collections" />
          {payMonth && (
            <button type="button" className="btn btn-primary btn-icon" onClick={() => setPaying(true)} title={`Month ${payMonth.month}: ${inr(payMonth.balance)} to pay`}>
              <Wallet size={16} aria-hidden /> Record payment{!selMonth ? ` · month ${payMonth.month}` : ''}
            </button>
          )}
        </div>
      </div>

      <div className="stats">
        <Stat label="Total paid" value={inr(sumBy(all, (p) => p.amount))} note={`of ${inr(totalDueSoFar)} due so far · ${all.length} ${all.length === 1 ? 'receipt' : 'receipts'}`} />
        <Stat label="Outstanding now" value={inr(ledger.outstanding)} note={ledger.outstanding ? 'Unpaid months that are due' : 'Nothing overdue'} />
        {selMonth && selDates ? (
          <div className="stat">
            <div className="eyebrow">Month {selMonth} · {selDates.label}</div>
            <div className="value">{inr(selPaid)} <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>of {inr(selDue)}</span></div>
            <div className="small" style={{ marginTop: 2 }}><StatusPill status={monthStatus(selDue, selPaid, selDates.due, today)} /> {selBalance > 0 && <span className="muted">{inr(selBalance)} left</span>}</div>
          </div>
        ) : (
          <Stat label="Months paid" value={`${monthsPaid} of ${data.group.months}`} />
        )}
      </div>

      {selMonth && shown.length > 1 && (
        <div className="receipts-merge">
          <div><strong>{shown.length} split payments</strong> for month {selMonth}, {inr(selPaid)} in total.</div>
          <button type="button" className="btn btn-utility btn-sm btn-icon" onClick={() => setViewing({ payments: shown, month: selMonth })}><Receipt size={15} aria-hidden /> Merged month receipt</button>
        </div>
      )}

      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(p) => p.id!}
        storageKey="member-receipts"
        noun={['receipt', 'receipts']}
        searchPlaceholder="Search receipt, date, mode or reference"
        selectable={false}
        exportName={`receipts-${member.name}-${data.group.name}${selMonth ? `-month-${selMonth}` : ''}`}
        emptyText={selMonth ? `No receipts for month ${selMonth} yet.` : 'No receipts yet for this member.'}
        extraFilter={{
          active: month !== 'all',
          clear: () => setMonth('all'),
          test: () => true,
          controls: <Select label="Month" layout="list" options={monthOptions} value={String(month)} onChange={(v: string) => setMonth(v === 'all' ? 'all' : Number(v))} />,
        }}
        actions={(p) => (
          <IconActions>
            <IconAction icon={Eye} label={`View, print or share ${p.receiptNo}`} onClick={() => setViewing({ payment: p })} />
            {p.payoutId == null && <IconAction icon={Pencil} label={`Edit or cancel ${p.receiptNo}`} onClick={() => setEditing(p)} />}
          </IconActions>
        )}
      />

      {shown.length > 0 && (
        <div className="receipts-total">
          <span>{shown.length} {shown.length === 1 ? 'receipt' : 'receipts'}{selMonth ? ` for month ${selMonth}` : ''}</span>
          <span>Paid <strong>{inr(sumBy(shown, (p) => p.amount))}</strong></span>
          <span>Total received <strong>{inr(sumBy(shown, (p) => p.amount + p.lateFee))}</strong></span>
        </div>
      )}

      {viewing && (
        <ReceiptDialog payment={viewing.payment} payments={viewing.payments} month={viewing.month} memberId={memberId} data={data} company={company} onClose={() => setViewing(null)} />
      )}
      {editing && <EditPaymentDialog data={data} payment={editing} onClose={() => setEditing(null)} />}
      {paying && payMonth && (
        <PaymentDialog data={data} member={member} month={payMonth.month} balance={payMonth.balance} onClose={() => setPaying(false)} onSaved={(p) => { setPaying(false); setViewing({ payment: p }); }} />
      )}
    </>
  );
}
