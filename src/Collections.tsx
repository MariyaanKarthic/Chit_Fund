import { CalendarDays, Check, Crown, Download, Layers, Paperclip, Printer, Receipt, Trash2, Wallet } from 'lucide-react';
import WhatsAppIcon from './WhatsAppIcon';
import EditPaymentDialog from './EditPaymentDialog';
import { HistoryButton } from './History';
import { askConfirm, showAlert } from './alerts';
import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ATTACHMENT_ACCEPT, formatSize } from './attachmentRules';
import { ShareReceiptMenu, getReceiptFileName, type ShareReceiptData } from './ShareReceipt';
import { downloadReceiptPdf } from './pdf';
import ReminderDialog from './ReminderDialog';
import Avatar from './Avatar';
import DataTable, { type Column } from './DataTable';
import { db, type Attachment, type CompanySettings, type Member, type Payment } from './db';
import { penaltyRule, type RPayment } from './reports/reports';
import { useCompany, useGroupsData, type FullGroupData } from './data';
import {
  amountInWords,
  chitMonthOn,
  memberDue,
  modeLabel,
  monthDates,
  monthStatus,
  STATUS_LABEL,
  sumBy,
  todayIso,
  type MonthStatus,
  type PayMode,
} from './engine/collections';
import { inr } from './engine/schedule';
import Modal from './Modal';
import { Select } from './Dropdown';
import { api, notify } from './data/api';
import { PAY_MODE_OPTIONS, STATUS_OPTIONS } from './options';
import { AttachmentList, AttachmentPicker, useAttachmentCounts } from './Attachments';
import { printElement } from './print';
import { fmtDate, IconAction, IconActions, Stat, StatusPill } from './ui';

/** The chit month to show by default: the current one, kept inside the chit. */
export const currentMonth = (d: FullGroupData, today = todayIso()) => Math.min(d.group.months, Math.max(1, chitMonthOn(d.group.startDate, d.group.months, today)));

type Row = { member: Member; due: number; penalty: number; paid: number; lateFee: number; balance: number; status: MonthStatus; payments: Payment[] };

export default function CollectionsPage({ initialGroupId, initialMonth, onOpenReceipts }: { initialGroupId?: number; initialMonth?: number; onOpenReceipts?: (groupId: number, memberId: number, month: number) => void }) {
  const all = useGroupsData();
  const company = useCompany();
  const counts = useAttachmentCounts();
  const [groupId, setGroupId] = useState<number | undefined>(initialGroupId);
  const [monthChoice, setMonthChoice] = useState<number | null>(initialMonth ?? null);
  const [statusFilter, setStatusFilter] = useState<MonthStatus[]>([]);
  const [paying, setPaying] = useState<Row | null>(null);
  const [receipt, setReceipt] = useState<Payment | null>(null);
  const [bulk, setBulk] = useState<Row[] | null>(null);
  const [batch, setBatch] = useState<Payment[] | null>(null);
  const [reminderRow, setReminderRow] = useState<Row | null>(null);
  const [editPay, setEditPay] = useState<Payment | null>(null);

  if (!all) return null;
  if (all.length === 0) {
    return (
      <>
        <h1>Collections</h1>
        <div className="card muted">Create a chit group and add members first. Their monthly payments are recorded here.</div>
      </>
    );
  }

  const d = all.find((x) => x.group.id === groupId) ?? all[0];
  const today = todayIso();
  const month = monthChoice !== null && monthChoice <= d.group.months ? monthChoice : currentMonth(d, today);
  const row = d.rows[month - 1];
  const dates = monthDates(d.group.startDate, month);
  const winner = row.isOrganiserMonth ? 'Organiser' : d.members.find((m) => m.wonMonth === month)?.name;

  const rows: Row[] = (d.members as Member[])
    .slice()
    .sort((a, b) => a.ticketNo - b.ticketNo)
    .map((member) => {
      const payments = d.payments.filter((p) => p.memberId === member.id && p.month === month) as Payment[];
      const paid = sumBy(payments, (p) => p.amount);
      const due = memberDue(row, penaltyRule(d, member)); // includes the prized surcharge after their payout
      return {
        member,
        due,
        penalty: due - row.paymentPerMember,
        paid,
        lateFee: sumBy(payments, (p) => p.lateFee),
        balance: Math.max(0, due - paid),
        status: monthStatus(due, paid, dates.due, today),
        payments: payments.sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
      };
    });

  const dueTotal = sumBy(rows, (r) => r.due);
  const penaltyDue = sumBy(rows, (r) => r.penalty);
  const hasSurcharge = (d.group.penaltyPerMonth ?? 0) > 0;
  // Surcharge actually collected: what each prized member paid above the normal instalment, up to the surcharge.
  const penaltyCollected = sumBy(rows, (r) => Math.min(r.penalty, Math.max(0, r.paid - (r.due - r.penalty))));
  // The organiser keeps, for this month: the collection minus the payout, plus the prized surcharges.
  const organiserSurplus = row.collection - row.payout + penaltyDue;
  const collected = sumBy(rows, (r) => r.paid);
  const count = (s: MonthStatus) => rows.filter((r) => r.status === s).length;

  const columns: Column<Row>[] = [
    { key: 'ticket', label: 'Ticket', sortValue: (r) => r.member.ticketNo, render: (r) => r.member.ticketNo },
    {
      key: 'name',
      label: 'Name',
      sortValue: (r) => r.member.name,
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Avatar name={r.member.name} photo={r.member.photo} isOrganiser={r.member.ticketNo === d.full.settings.organiserMonth} />
          <div>
            <div style={{ fontWeight: 500, lineHeight: 1.25 }}>{r.member.name}</div>
            {r.member.status === 'stopped' && <div className="muted small">Stopped paying</div>}
          </div>
        </div>
      ),
    },
    { key: 'phone', label: 'Phone', sortValue: (r) => r.member.phone, render: (r) => r.member.phone },
    ...(hasSurcharge
      ? [
          { key: 'instalment', label: 'Instalment', className: 'num', sortValue: (r: Row) => r.due - r.penalty, render: (r: Row) => inr(r.due - r.penalty) },
          { key: 'surcharge', label: 'Prized surcharge', className: 'num', sortValue: (r: Row) => r.penalty, render: (r: Row) => (r.penalty > 0 ? <span className="penalty-note">+ {inr(r.penalty)}</span> : <span className="muted">—</span>) },
        ]
      : []),
    { key: 'due', label: hasSurcharge ? 'Total due' : 'Due', className: 'num', sortValue: (r) => r.due, render: (r) => inr(r.due) },
    { key: 'paid', label: 'Paid', className: 'num', sortValue: (r) => r.paid, render: (r) => (<>{inr(r.paid)}{r.lateFee > 0 && <div className="muted small">+ {inr(r.lateFee)} late fee</div>}</>) },
    { key: 'balance', label: 'Balance', className: 'num', sortValue: (r) => r.balance, render: (r) => (r.balance > 0 ? <strong>{inr(r.balance)}</strong> : inr(0)) },
    { key: 'status', label: 'Status', sortValue: (r) => ['late', 'part', 'due', 'paid'].indexOf(r.status), searchText: (r) => r.status, exportValue: (r) => STATUS_LABEL[r.status], render: (r) => <StatusPill status={r.status} /> },
    { key: 'last', label: 'Last receipt', sortValue: (r) => r.payments.at(-1)?.paidOn, searchText: (r) => r.payments.map((p) => p.receiptNo).join(' '), exportValue: (r) => r.payments.map((p) => p.receiptNo).join(' '), render: (r) => { const p = r.payments.at(-1); const files = r.payments.reduce((a, x) => a + (counts.payments.get(x.id!) ?? 0), 0); return p ? <><span className="nowrap">{p.receiptNo}</span>{files > 0 && <span className="att-count" title={`${files} attachment${files === 1 ? '' : 's'}`}> 📎{files}</span>}<div className="muted small">{fmtDate(p.paidOn)}</div></> : <span className="muted">—</span>; } },
  ];

  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Collections</h1>
          <div className="muted">Members pay between the 1st and 10th. The payout is given on the 15th.</div>
        </div>
        <HistoryButton module="collections" title="Collections" />
      </div>

      <div className="card filter-bar">
        <label>Group
          <Select
            variant="field"
            label="Group"
            icon={Layers}
            layout={all.length > 8 ? 'list' : 'chips'}
            options={all.map((x) => ({ value: x.group.id, label: x.group.name, icon: Layers }))}
            value={d.group.id}
            onChange={(v) => { setGroupId(v); setMonthChoice(null); }}
          />
        </label>
        <label>Month
          <Select
            variant="field"
            label="Month"
            icon={CalendarDays}
            layout="list"
            searchable={d.rows.length > 12}
            options={d.rows.map((r) => ({
              value: r.month,
              label: `Month ${r.month} · ${monthDates(d.group.startDate, r.month).label}`,
              icon: r.isOrganiserMonth ? Crown : CalendarDays,
              hint: [r.isOrganiserMonth ? 'organiser' : '', r.month === currentMonth(d, today) ? 'this month' : ''].filter(Boolean).join(' · ') || undefined,
            }))}
            value={month}
            onChange={setMonthChoice}
          />
        </label>
        <div className="filter-facts">
          <div><span className="muted">Pay by</span> {fmtDate(dates.due)}</div>
          <div><span className="muted">Payout on</span> {fmtDate(dates.payout)}</div>
          <div><span className="muted">Winner</span> {winner ?? <span className="muted">not chosen</span>}</div>
        </div>
      </div>

      <div className="stats">
        <Stat label="Due this month" value={inr(dueTotal)} note={`${inr(row.paymentPerMember)} × ${rows.length} members${penaltyDue ? ` + ${inr(penaltyDue)} prized surcharge` : ''}`} />
        <Stat label="Collected" value={inr(collected)} note={dueTotal ? `${Math.round((collected / dueTotal) * 1000) / 10}% collected` : undefined} />
        <Stat label="Pending" value={inr(Math.max(0, dueTotal - collected))} />
        <Stat label="Members" value={`${count('paid')} paid`} note={`${count('part')} part paid · ${count('due')} due · ${count('late')} late`} />
        {hasSurcharge && <Stat label="Prized surcharge" value={inr(penaltyDue)} note={`${inr(penaltyCollected)} collected so far`} />}
        <Stat label="Organiser surplus this month" value={inr(organiserSurplus)} note={hasSurcharge ? `${inr(row.collection - row.payout)} margin + ${inr(penaltyDue)} surcharge` : 'Collection minus payout'} />
      </div>

      {rows.length === 0 ? (
        <div className="card muted">This group has no members yet. Add members on the group page.</div>
      ) : (
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.member.id!}
          storageKey="collections"
          noun={['member', 'members']}
          searchPlaceholder="Search name, phone or receipt"
          rowClassName={(r) => `status-${r.status}`}
          extraFilter={{
            active: statusFilter.length > 0,
            clear: () => setStatusFilter([]),
            test: (r) => statusFilter.length === 0 || statusFilter.includes(r.status),
            controls: (
              <Select
                multiple
                label="Status"
                placeholder="All statuses"
                options={STATUS_OPTIONS}
                value={statusFilter}
                onChange={setStatusFilter}
                results={{ count: (v) => rows.filter((r) => v.length === 0 || v.includes(r.status)).length, noun: ['member', 'members'] }}
              />
            ),
          }}
          exportName={`collections-${d.group.name}-month-${month}`}
          bulkActions={(sel, clear) => {
            const owing = sel.filter((r) => r.balance > 0);
            return (
              <button type="button" className="btn btn-primary btn-sm" disabled={owing.length === 0} title={owing.length === 0 ? 'Every ticked member has paid in full' : undefined} onClick={() => { setBulk(owing); clear(); }}>
                Record payment for {owing.length} {owing.length === 1 ? 'member' : 'members'}
              </button>
            );
          }}
          actions={(r) => (
            <IconActions>
              {r.balance > 0 ? (
                <IconAction icon={Wallet} tone="primary" label={`Pay ${inr(r.balance)}`} onClick={() => setPaying(r)} />
              ) : (
                <span className="paid-mark" title="Paid in full" aria-label="Paid in full"><Check size={16} strokeWidth={2.4} aria-hidden /></span>
              )}
              {r.payments.length > 0 && <IconAction icon={Receipt} label={`Receipts (${r.payments.length})`} badge={r.payments.length} onClick={() => onOpenReceipts?.(d.group.id, r.member.id!, month)} />}
              <IconAction icon={WhatsAppIcon} tone="whatsapp" label="WhatsApp reminder" onClick={() => setReminderRow(r)} />
            </IconActions>
          )}
        />
      )}

      {paying && (
        <PaymentDialog
          data={d}
          member={paying.member}
          month={month}
          balance={paying.balance}
          onClose={() => setPaying(null)}
          onSaved={(p) => { setPaying(null); setReceipt(p); }}
        />
      )}
      {bulk && <BulkPaymentDialog data={d} rows={bulk} month={month} onClose={() => setBulk(null)} onSaved={(ps) => { setBulk(null); setBatch(ps); }} />}
      {batch && <ReceiptBatchDialog payments={batch} data={d} company={company} onClose={() => setBatch(null)} />}
      {receipt && <ReceiptDialog payment={receipt} data={all.find((x) => x.group.id === receipt.groupId)!} company={company} onClose={() => setReceipt(null)} />}
      {editPay && <EditPaymentDialog data={all.find((x) => x.group.id === editPay.groupId)!} payment={editPay} onClose={() => setEditPay(null)} />}
      {reminderRow && (
        <ReminderDialog
          member={reminderRow.member}
          groupData={d}
          company={company}
          month={month}
          monthDue={reminderRow.due}
          paid={reminderRow.paid}
          balance={reminderRow.balance}
          dueDate={dates.due}
          totalOutstanding={reminderRow.balance}
          onClose={() => setReminderRow(null)}
        />
      )}
    </>
  );
}

/** Record a payment for one member and month. */
export function PaymentDialog({ data, member, month: initialMonth, balance, onClose, onSaved }: { data: FullGroupData; member: Member; month: number; balance: number; onClose: () => void; onSaved: (p: Payment) => void }) {
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const dates = monthDates(data.group.startDate, selectedMonth);
  const rule = penaltyRule(data, member);
  const monthDue = memberDue(data.rows[selectedMonth - 1], rule);
  const monthPenalty = monthDue - (data.rows[selectedMonth - 1]?.paymentPerMember ?? 0);

  const existingPayments = data.payments
    .filter((p) => p.memberId === member.id && p.month === selectedMonth)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));
  const alreadyPaid = existingPayments.reduce((acc, p) => acc + p.amount, 0);
  const currentBalance = Math.max(0, monthDue - alreadyPaid);
  const isPaidInFull = currentBalance <= 0;

  const [amount, setAmount] = useState(String(currentBalance > 0 ? currentBalance : ''));
  const [paidOn, setPaidOn] = useState(todayIso());
  const [mode, setMode] = useState<PayMode>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [applyAdvance, setApplyAdvance] = useState(false);
  const [busy, setBusy] = useState(false);

  const lateFee = 0; // late fees are not charged
  const amt = Number(amount) || 0;
  const isOverpaid = amt > currentBalance && currentBalance > 0;
  const excess = isOverpaid ? amt - currentBalance : 0;
  const nextMonth = selectedMonth + 1;
  const canAdvance = nextMonth <= data.rows.length;

  const valid = amt > 0 && paidOn !== '' && !isPaidInFull && (!isOverpaid || (applyAdvance && canAdvance));
  const dirty = amount !== String(currentBalance) || reference !== '' || note !== '' || files.length > 0;

  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard this payment?', message: 'The payment you started entering will not be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      if (isOverpaid && applyAdvance && canAdvance) {
        // This month in full plus the extra as an advance for next month, saved together in one step
        // (both receipts, or neither).
        const [p1] = await api.addPayments([
          {
            groupId: data.group.id,
            memberId: member.id!,
            month: selectedMonth,
            amount: currentBalance,
            lateFee,
            paidOn,
            mode,
            reference: reference.trim(),
            note: note.trim(),
            createdAt: Date.now(),
          },
          {
            groupId: data.group.id,
            memberId: member.id!,
            month: nextMonth,
            amount: excess,
            lateFee: 0,
            paidOn,
            mode,
            reference: reference.trim() ? `${reference.trim()} (Advance)` : 'Advance',
            note: note.trim() ? `${note.trim()} (Advance from Month ${selectedMonth})` : `Advance payment for Month ${nextMonth}`,
            createdAt: Date.now() + 1,
          },
        ]);
        for (const f of files) await api.uploadAttachment(f, { paymentId: p1.id });

        onSaved(p1);
      } else {
        // Standard payment within current month's remaining balance
        const payment = await api.addPayment({
          groupId: data.group.id,
          memberId: member.id!,
          month: selectedMonth,
          amount: amt,
          lateFee,
          paidOn,
          mode,
          reference: reference.trim(),
          note: note.trim(),
          createdAt: Date.now(),
        });
        for (const f of files) await api.uploadAttachment(f, { paymentId: payment.id });
        onSaved(payment);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Record payment · ${member.name}`} onRequestClose={requestClose}>
      <form onSubmit={save}>
        <p className="muted" style={{ marginTop: 0 }}>
          {data.group.name} · ticket {member.ticketNo} · month {selectedMonth} ({dates.label}) · due {inr(monthDue)}{monthPenalty > 0 && <span className="penalty-note"> (includes {inr(monthPenalty)} prized surcharge)</span>} by {fmtDate(dates.due)} · balance <strong>{inr(currentBalance)}</strong>
        </p>

        {isPaidInFull && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '12px 16px', marginBottom: 16, color: '#991b1b', fontSize: 13 }}>
            <strong>❌ Month {selectedMonth} is already paid in full ({inr(alreadyPaid)} of {inr(monthDue)}).</strong>
            <div style={{ marginTop: 4 }}>
              Overpayments are strictly not accepted on completed installments. If the member is paying extra money, it must be recorded as an Advance payment for an upcoming unpaid month.
            </div>
            {canAdvance && (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setSelectedMonth(nextMonth);
                    const nextDue = memberDue(data.rows[nextMonth - 1], rule);
                    const nextPaid = data.payments.filter((p) => p.memberId === member.id && p.month === nextMonth).reduce((a, b) => a + b.amount, 0);
                    const nextBal = Math.max(0, nextDue - nextPaid);
                    setAmount(String(nextBal > 0 ? nextBal : ''));
                  }}
                >
                  Pay Month {nextMonth} ({inr(memberDue(data.rows[nextMonth - 1], rule))} due)
                </button>
              </div>
            )}
          </div>
        )}

        {existingPayments.length > 0 && !isPaidInFull && (
          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#166534' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Split payment for Month {selectedMonth}:</div>
            <div>Month due: <strong>{inr(monthDue)}</strong> · Already paid: <strong>{inr(alreadyPaid)}</strong> ({existingPayments.length} payment{existingPayments.length === 1 ? '' : 's'}) · Remaining: <strong>{inr(currentBalance)}</strong></div>
            <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {existingPayments.map((p, i) => (
                <span key={p.id ?? i} style={{ background: '#dcfce7', padding: '2px 8px', borderRadius: 6, fontSize: 12 }}>
                  Split #{i + 1}: {inr(p.amount)} on {fmtDate(p.paidOn)} ({p.receiptNo})
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="modal-grid">
          <div>
            <label>Amount (₹)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={isPaidInFull} required /></label>
            {amt < currentBalance && currentBalance > 0 && (
              <div className="muted small" style={{ marginTop: 4, color: '#0284c7' }}>
                Split / Part payment: {inr(currentBalance - amt)} will remain due for Month {selectedMonth}.
              </div>
            )}
            {amt > 0 && currentBalance > 0 && amt !== currentBalance && (
              <button
                type="button"
                className="link small"
                style={{ marginTop: 4, display: 'inline-block' }}
                onClick={() => {
                  setAmount(String(currentBalance));
                  setApplyAdvance(false);
                }}
              >
                Set full remaining balance ({inr(currentBalance)})
              </button>
            )}
          </div>
          <label>Paid on<input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required /></label>
          <label>Mode
            <Select variant="field" label="Mode" options={PAY_MODE_OPTIONS} value={mode} onChange={setMode} />
          </label>
          <label>Reference<input value={reference} placeholder={mode === 'cash' ? 'Optional' : mode === 'upi' ? 'UPI transaction ID / UTR' : mode === 'cheque' ? 'Cheque number' : 'Bank reference'} onChange={(e) => setReference(e.target.value)} /></label>
          <label className="span-2">Note<input value={note} placeholder="Optional note for this instalment" onChange={(e) => setNote(e.target.value)} /></label>
          <AttachmentPicker files={files} onChange={setFiles} label="Attach proofs / screenshots" />
        </div>

        {isOverpaid && (
          <div style={{ background: '#fffbeb', border: '1px solid #fef3c7', borderRadius: 8, padding: '12px 14px', marginTop: 12, color: '#92400e', fontSize: 13 }}>
            <div style={{ fontWeight: 600 }}>⚠️ Amount exceeds remaining balance:</div>
            <div>Remaining due for Month {selectedMonth} is <strong>{inr(currentBalance)}</strong>. You entered <strong>{inr(amt)}</strong> (Extra: <strong>{inr(excess)}</strong>).</div>
            {canAdvance ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, cursor: 'pointer', fontWeight: 600, color: '#15803d' }}>
                <input
                  type="checkbox"
                  checked={applyAdvance}
                  onChange={(e) => setApplyAdvance(e.target.checked)}
                />
                <span>Add extra {inr(excess)} as Advance to Month {nextMonth}</span>
              </label>
            ) : (
              <div style={{ marginTop: 6, color: '#b91c1c' }}>
                This is the final month. Overpayments are not allowed.
              </div>
            )}
          </div>
        )}

        <div className="modal-actions">
          <span className="muted modal-total">Total received {inr((amt || 0) + lateFee)}</span>
          <button type="button" className="btn btn-utility" onClick={requestClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
            {isOverpaid && applyAdvance ? `Save & Advance to Month ${nextMonth}` : 'Save and show receipt'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Receiver's signature block at the bottom right of a receipt (the member does not sign). */
export function ReceiverSign({ company }: { company: CompanySettings }) {
  return (
    <div className="receipt-sign receipt-sign-end">
      <div className="receipt-signer">
        {company.receiverSignature ? <img className="receipt-sign-img" src={company.receiverSignature} alt="Receiver's signature" /> : <div className="receipt-sign-space" />}
        <div className="receipt-signer-line">Receiver's signature</div>
        {company.receiverName && <div className="receipt-signer-name">{company.receiverName}</div>}
      </div>
    </div>
  );
}

/** Printable receipt for one payment. */
/** The receipt itself (what gets printed). */
export function ReceiptView({ payment, data, company }: { payment: Payment | RPayment; data: FullGroupData; company: CompanySettings }) {
  const member = data.members.find((m) => m.id === payment.memberId);
  const dates = monthDates(data.group.startDate, payment.month);
  const total = payment.amount + payment.lateFee;
  const monthDue = memberDue(data.rows[payment.month - 1], penaltyRule(data, member));

  // Month payments for this member, ordered chronologically
  const monthPayments = data.payments
    .filter((p) => p.memberId === payment.memberId && p.month === payment.month)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));

  const paymentIndex = monthPayments.findIndex((p) => p.id === payment.id || p.receiptNo === payment.receiptNo);
  const isSplit = monthPayments.length > 1;

  // Prior payments before this receipt
  const priorPayments = paymentIndex > 0 ? monthPayments.slice(0, paymentIndex) : [];
  const priorPaid = priorPayments.reduce((acc, p) => acc + p.amount, 0);

  // Paid up to and including this receipt
  const paidUpToThis = priorPaid + payment.amount;
  const balanceAfterThis = Math.max(0, monthDue - paidUpToThis);

  // Overall current balance for this month after all payments
  const totalPaidForMonth = monthPayments.reduce((acc, p) => acc + p.amount, 0);
  const currentMonthBalance = Math.max(0, monthDue - totalPaidForMonth);

  // Attachments for this payment
  const attachments = useLiveQuery<Attachment[]>(
    () => (payment.id !== undefined ? db.attachments.where('paymentId').equals(payment.id).toArray() : Promise.resolve([] as Attachment[])),
    [payment.id],
  ) ?? [];

  return (
    <div className="receipt">
      <div className="receipt-head">
        <img className="print-logo" src="./brand/nila-chit-icon.svg" alt="" width={40} height={40} />
        <div className="receipt-from">
          <div className="receipt-company">{company.name || 'Nila Chit'}</div>
          {company.address && <div>{company.address}</div>}
          {company.phone && <div>Phone: {company.phone}</div>}
        </div>
        <div className="receipt-title">
          <div>RECEIPT</div>
          <div className="receipt-no">{payment.receiptNo}</div>
          <div>Date: {fmtDate(payment.paidOn)}</div>
        </div>
      </div>
      <table className="receipt-lines">
        <tbody>
          <tr><th>Received from</th><td>{member?.name ?? 'Member'} (ticket {member?.ticketNo ?? '—'})</td></tr>
          <tr><th>Group</th><td>{data.group.name}</td></tr>
          <tr>
            <th>For</th>
            <td>
              Month {payment.month} ({dates.label}) instalment{payment.mode === 'adjustment' ? ', deducted from payout' : ''}
              {isSplit && (
                <span className="pill pill-neutral" style={{ marginLeft: 8, fontSize: 12 }}>
                  Split Payment {paymentIndex >= 0 ? `(${paymentIndex + 1} of ${monthPayments.length})` : ''}
                </span>
              )}
            </td>
          </tr>
          <tr><th>Instalment due</th><td>{inr(monthDue)}</td></tr>
          {isSplit && priorPaid > 0 && (
            <tr><th>Previously paid</th><td>{inr(priorPaid)}</td></tr>
          )}
          <tr><th>Amount received</th><td><strong>{inr(payment.amount)}</strong></td></tr>
          {payment.lateFee > 0 && <tr><th>Late fee</th><td>{inr(payment.lateFee)}</td></tr>}
          <tr className="receipt-total"><th>Total received</th><td>{inr(total)}</td></tr>
          <tr><th>In words</th><td>{amountInWords(total)}</td></tr>
          <tr><th>Paid by</th><td>{modeLabel(payment.mode)}{payment.reference ? ` · Ref: ${payment.reference}` : ''}</td></tr>
          {'note' in payment && payment.note && <tr><th>Note</th><td>{payment.note}</td></tr>}
          {attachments.length > 0 && (
            <tr>
              <th>Attachments / Proofs</th>
              <td>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {attachments.map((a) => (
                    <span key={a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      📎 <strong>{a.name}</strong> <span className="muted small">({formatSize(a.size)})</span>
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          )}
          <tr>
            <th>Balance for this month</th>
            <td>
              {balanceAfterThis > 0 ? (
                <strong style={{ color: '#e11d48' }}>{inr(balanceAfterThis)}</strong>
              ) : (
                <span style={{ color: '#16a34a', fontWeight: 600 }}>{inr(0)} (Paid in full)</span>
              )}
              {isSplit && currentMonthBalance !== balanceAfterThis && (
                <span className="muted small" style={{ marginLeft: 8 }}>(Current: {inr(currentMonthBalance)})</span>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      {isSplit && (
        <div style={{ margin: '14px 0 6px', padding: '10px 14px', background: 'var(--surface-soft, #f9fafb)', borderRadius: 8, border: '1px solid var(--hairline-soft, #e5e7eb)', fontSize: 13 }}>
          <div style={{ fontWeight: 600, marginBottom: 6, color: 'var(--ink)' }}>Month {payment.month} Payment Splits (Total Due: {inr(monthDue)})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {monthPayments.map((p, idx) => (
              <div key={p.id ?? idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: idx < monthPayments.length - 1 ? '1px dashed var(--hairline-soft, #e5e7eb)' : undefined, fontWeight: p.id === payment.id ? 600 : 400, color: p.id === payment.id ? '#e11d48' : 'inherit' }}>
                <span>
                  Split #{idx + 1}: {fmtDate(p.paidOn)} · {p.receiptNo} ({modeLabel(p.mode)}{p.reference ? ` - ${p.reference}` : ''})
                  {p.id === payment.id && <span style={{ marginLeft: 6, fontSize: 11, background: '#fee2e2', color: '#b91c1c', padding: '1px 6px', borderRadius: 4 }}>Current receipt</span>}
                </span>
                <span>{inr(p.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ReceiverSign company={company} />
    </div>
  );
}

export function MergedMonthReceiptView({
  payments,
  data,
  company,
  month,
  memberId,
}: {
  payments: (Payment | RPayment)[];
  data: FullGroupData;
  company: CompanySettings;
  month: number;
  memberId: number;
}) {
  const member = data.members.find((m) => m.id === memberId);
  const dates = monthDates(data.group.startDate, month);
  const monthDue = memberDue(data.rows[month - 1], penaltyRule(data, member));

  const sortedPayments = payments
    .slice()
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));

  const totalAmount = sortedPayments.reduce((acc, p) => acc + p.amount, 0);
  const totalLateFee = sortedPayments.reduce((acc, p) => acc + p.lateFee, 0);
  const grandTotal = totalAmount + totalLateFee;
  const balance = Math.max(0, monthDue - totalAmount);

  // Attachments across all these payments
  const paymentIds = sortedPayments.map((p) => p.id!).filter(Boolean);
  const attachments = useLiveQuery<Attachment[]>(
    () => (paymentIds.length ? db.attachments.where('paymentId').anyOf(paymentIds).toArray() : Promise.resolve([] as Attachment[])),
    [paymentIds.join(',')],
  ) ?? [];

  const latestDate = sortedPayments.at(-1)?.paidOn ?? dates.due;
  const receiptNos = sortedPayments.map((p) => p.receiptNo).join(', ');

  return (
    <div className="receipt">
      <div className="receipt-head">
        <img className="print-logo" src="./brand/nila-chit-icon.svg" alt="" width={40} height={40} />
        <div className="receipt-from">
          <div className="receipt-company">{company.name || 'Nila Chit'}</div>
          {company.address && <div>{company.address}</div>}
          {company.phone && <div>Phone: {company.phone}</div>}
        </div>
        <div className="receipt-title">
          <div>CONSOLIDATED RECEIPT</div>
          <div className="receipt-no" style={{ fontSize: 16 }}>Month {month} ({sortedPayments.length} payments)</div>
          <div className="muted small">{receiptNos}</div>
          <div style={{ marginTop: 4 }}>Date: {fmtDate(latestDate)}</div>
        </div>
      </div>

      <table className="receipt-lines">
        <tbody>
          <tr><th>Received from</th><td>{member?.name ?? 'Member'} (ticket {member?.ticketNo ?? '—'}) {member?.phone ? `· ${member.phone}` : ''}</td></tr>
          <tr><th>Group</th><td>{data.group.name}</td></tr>
          <tr>
            <th>For</th>
            <td>
              Month {month} ({dates.label}) Full Instalment
              <span className="pill pill-success" style={{ marginLeft: 8, fontSize: 12, background: '#dcfce7', color: '#15803d' }}>
                Merged Receipt ({sortedPayments.length} splits)
              </span>
            </td>
          </tr>
          <tr><th>Month instalment due</th><td>{inr(monthDue)}</td></tr>
        </tbody>
      </table>

      {/* Itemized Table of All Split Payments with Dates and Modes */}
      <div style={{ margin: '14px 0 10px' }}>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, color: 'var(--ink)' }}>
          Payment Breakdown ({sortedPayments.length} split payments recorded for Month {month})
        </div>
        <table style={{ width: '100%', border: '1px solid var(--hairline)', borderRadius: 6, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: 'var(--surface-soft, #f9fafb)', borderBottom: '1px solid var(--hairline)' }}>
              <th style={{ padding: '8px 10px', textAlign: 'left', width: 36 }}>#</th>
              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Date</th>
              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Receipt #</th>
              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Mode</th>
              <th style={{ padding: '8px 10px', textAlign: 'left' }}>Reference / UTR</th>
              <th style={{ padding: '8px 10px', textAlign: 'right' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {sortedPayments.map((p, idx) => (
              <tr key={p.id ?? idx} style={{ borderBottom: idx < sortedPayments.length - 1 ? '1px solid var(--hairline-soft)' : undefined }}>
                <td style={{ padding: '8px 10px' }}>{idx + 1}</td>
                <td style={{ padding: '8px 10px' }}>{fmtDate(p.paidOn)}</td>
                <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontWeight: 600 }}>{p.receiptNo}</td>
                <td style={{ padding: '8px 10px' }}>{modeLabel(p.mode as any)}</td>
                <td style={{ padding: '8px 10px' }} className="muted">{p.reference || '—'}</td>
                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{inr(p.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <table className="receipt-lines">
        <tbody>
          <tr><th>Total instalment paid</th><td><strong>{inr(totalAmount)}</strong></td></tr>
          {totalLateFee > 0 && <tr><th>Total late fees</th><td>{inr(totalLateFee)}</td></tr>}
          <tr className="receipt-total"><th>Grand total received</th><td>{inr(grandTotal)}</td></tr>
          <tr><th>In words</th><td>{amountInWords(grandTotal)}</td></tr>
          {attachments.length > 0 && (
            <tr>
              <th>Attached proofs ({attachments.length})</th>
              <td>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {attachments.map((a) => (
                    <span key={a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      📎 <strong>{a.name}</strong> <span className="muted small">({formatSize(a.size)})</span>
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          )}
          <tr>
            <th>Balance for Month {month}</th>
            <td>
              {balance > 0 ? (
                <strong style={{ color: '#e11d48' }}>{inr(balance)}</strong>
              ) : (
                <span style={{ color: '#16a34a', fontWeight: 600 }}>{inr(0)} (Paid in full ✓)</span>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      <ReceiverSign company={company} />
    </div>
  );
}

export function ReceiptDialog({
  payment,
  payments: initialPayments,
  month: propMonth,
  memberId: propMemberId,
  data,
  company,
  onClose,
}: {
  payment?: Payment | RPayment | null;
  payments?: (Payment | RPayment)[] | null;
  month?: number;
  memberId?: number;
  data: FullGroupData;
  company: CompanySettings;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** Deletes (cancels) a receipt through the office PC; it is recorded in the History log. */
  async function deleteReceipt(p: Payment) {
    if (p.payoutId !== undefined && p.payoutId !== null) {
      await showAlert({ title: "This receipt can't be deleted", message: `${p.receiptNo} was made when the deduction was taken out of a payout (${p.reference}). It changes with that payout.` });
      return;
    }
    const who = data.members.find((m) => m.id === p.memberId)?.name ?? 'this member';
    const ok = await askConfirm({
      title: `Delete receipt ${p.receiptNo}?`,
      message: (
        <>
          This removes the payment of <strong>{inr(p.amount + (p.lateFee ?? 0))}</strong> by <strong>{who}</strong> for month {p.month}, with its attached files. The month will show as due again.
        </>
      ),
      note: `This cannot be undone. The receipt number ${p.receiptNo} will not be reused.`,
      confirmLabel: 'Delete receipt',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await api.deletePayment(p.id!);
      notify(`Receipt ${p.receiptNo} deleted.`);
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  // Active single payment
  const [currentSingle, setCurrentSingle] = useState<Payment | RPayment | null>(payment ?? initialPayments?.[0] ?? null);

  const month = propMonth ?? payment?.month ?? initialPayments?.[0]?.month ?? 1;
  const memberId = propMemberId ?? payment?.memberId ?? initialPayments?.[0]?.memberId ?? 0;
  const member = data.members.find((m) => m.id === memberId);

  // Find all month payments for this member & month
  const allMonthPayments = (
    initialPayments && initialPayments.length > 0
      ? initialPayments
      : data.payments.filter((p) => p.memberId === memberId && p.month === month)
  )
    .slice()
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));

  const hasMultiple = allMonthPayments.length > 1;

  // View mode: 'merged' or 'single'
  const [viewMode, setViewMode] = useState<'merged' | 'single'>(
    initialPayments && initialPayments.length > 1 ? 'merged' : payment ? 'single' : hasMultiple ? 'merged' : 'single',
  );

  const activeSinglePayment = currentSingle ?? allMonthPayments[0] ?? null;

  const monthDue = memberDue(data.rows[month - 1], penaltyRule(data, data.members.find((m) => m.id === (activeSinglePayment?.memberId ?? propMemberId))));
  const totalPaidForMonth = allMonthPayments.reduce((acc, p) => acc + p.amount, 0);
  const monthBalance = Math.max(0, monthDue - totalPaidForMonth);

  const sharePayments = viewMode === 'merged' ? allMonthPayments : activeSinglePayment ? [activeSinglePayment] : allMonthPayments;
  const shareBalance = viewMode === 'merged' ? monthBalance : Math.max(0, monthDue - (activeSinglePayment?.amount ?? 0));

  const shareData: ShareReceiptData = {
    company,
    data,
    member,
    month,
    payments: sharePayments,
    balance: shareBalance,
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    const targetPaymentId = activeSinglePayment?.id ?? allMonthPayments[0]?.id;
    if (!list || !targetPaymentId) return;
    setUploading(true);
    try {
      for (const f of Array.from(list)) {
        await api.uploadAttachment(f, { paymentId: targetPaymentId });
      }
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <Modal
      title={
        viewMode === 'merged'
          ? `Consolidated Month ${month} Receipt · ${member?.name ?? 'Member'}`
          : `Receipt ${activeSinglePayment?.receiptNo ?? ''}`
      }
      onRequestClose={onClose}
      wide
    >
      {hasMultiple && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 14px',
            background: 'var(--surface-soft, #f9fafb)',
            borderRadius: 8,
            marginBottom: 14,
            border: '1px solid var(--hairline-soft, #e5e7eb)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            Month {month} has <strong>{allMonthPayments.length} split payments</strong> (Total: {inr(totalPaidForMonth)})
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'merged' ? 'btn-primary' : 'btn-utility'}`}
              onClick={() => setViewMode('merged')}
            >
              🧾 Merged Month Receipt
            </button>
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'single' ? 'btn-primary' : 'btn-utility'}`}
              onClick={() => {
                setViewMode('single');
                if (!currentSingle && allMonthPayments[0]) setCurrentSingle(allMonthPayments[0]);
              }}
            >
              Single Receipt
            </button>
          </div>
        </div>
      )}

      {hasMultiple && viewMode === 'single' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14, flexWrap: 'wrap', fontSize: 13 }}>
          <span className="muted">Viewing split:</span>
          {allMonthPayments.map((p, i) => (
            <button
              key={p.id ?? i}
              type="button"
              className={`pill ${p.id === activeSinglePayment?.id ? 'pill-primary' : 'pill-neutral'}`}
              onClick={() => setCurrentSingle(p)}
              style={{
                cursor: 'pointer',
                fontWeight: p.id === activeSinglePayment?.id ? 600 : 400,
                background: p.id === activeSinglePayment?.id ? 'var(--primary, #e11d48)' : undefined,
                color: p.id === activeSinglePayment?.id ? '#fff' : undefined,
              }}
            >
              #{i + 1}: {p.receiptNo} ({inr(p.amount)})
            </button>
          ))}
        </div>
      )}

      <div ref={ref}>
        {viewMode === 'merged' ? (
          <MergedMonthReceiptView
            payments={allMonthPayments}
            data={data}
            company={company}
            month={month}
            memberId={memberId}
          />
        ) : activeSinglePayment ? (
          <ReceiptView payment={activeSinglePayment} data={data} company={company} />
        ) : null}
      </div>

      {viewMode === 'single' && activeSinglePayment?.id !== undefined && (
        <AttachmentList paymentId={activeSinglePayment.id} />
      )}
      {viewMode === 'merged' && (
        <div style={{ marginTop: 12 }}>
          {allMonthPayments.map(
            (p) =>
              p.id !== undefined && (
                <AttachmentList
                  key={p.id}
                  paymentId={p.id}
                  title={`Files attached with ${p.receiptNo} (${fmtDate(p.paidOn)})`}
                />
              ),
          )}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleUpload}
      />

      {!company.name && <p className="muted small">Tip: add your company name and address in Settings to show them on receipts.</p>}

      <div className="modal-actions receipt-footer">
        <div className="receipt-footer-group">
          <ShareReceiptMenu shareData={shareData} receiptElementRef={ref} />
          {activeSinglePayment?.id !== undefined && (
            <button
              type="button"
              className="btn btn-utility"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Paperclip size={15} aria-hidden /> {uploading ? 'Attaching…' : 'Attach proof'}
            </button>
          )}
          {activeSinglePayment?.id !== undefined && (
            <span className="receipt-delete"><IconAction icon={Trash2} tone="danger" label={deleting ? 'Deleting…' : `Delete receipt ${activeSinglePayment.receiptNo}`} onClick={() => deleteReceipt(activeSinglePayment as Payment)} disabled={deleting} /></span>
          )}
        </div>
        <div className="receipt-footer-group">
          <button type="button" className="btn btn-utility" onClick={onClose}>Close</button>
          <button
            type="button"
            className="btn btn-utility"
            onClick={async () => {
              const el = ref.current;
              if (!el) return;
              setDownloadingPdf(true);
              try {
                const fname = getReceiptFileName(shareData);
                await downloadReceiptPdf(el, fname);
              } finally {
                setDownloadingPdf(false);
              }
            }}
            disabled={downloadingPdf}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            title="Download crisp PDF document"
          >
            <Download size={16} aria-hidden /> {downloadingPdf ? 'Saving…' : 'PDF'}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            onClick={() => printElement(ref.current?.firstElementChild as HTMLElement)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Printer size={16} aria-hidden /> Print
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Record the full balance for several members at once, with one date and mode. */
function BulkPaymentDialog({ data, rows, month, onClose, onSaved }: { data: FullGroupData; rows: Row[]; month: number; onClose: () => void; onSaved: (ps: Payment[]) => void }) {
  const dates = monthDates(data.group.startDate, month);
  const [paidOn, setPaidOn] = useState(todayIso());
  const [mode, setMode] = useState<PayMode>('cash');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const fee = 0; // late fees are not charged
  const total = rows.reduce((a, r) => a + r.balance + fee, 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !paidOn) return;
    setBusy(true);
    try {
      // One request: all receipts are saved together, or none.
      const saved = await api.addPayments(rows.map((r) => ({ groupId: data.group.id, memberId: r.member.id!, month, amount: r.balance, lateFee: fee, paidOn, mode, reference: reference.trim(), note: '', createdAt: Date.now() })));
      onSaved(saved);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Record payment for ${rows.length} ${rows.length === 1 ? 'member' : 'members'}`} onRequestClose={onClose} wide>
      <form onSubmit={save}>
        <p className="muted" style={{ marginTop: 0 }}>{data.group.name} · month {month} ({dates.label}) · each member pays their full balance. For a part payment, use Record payment on that row.</p>
        <div className="modal-grid">
          <label>Paid on<input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required /></label>
          <label>Mode
            <Select variant="field" label="Mode" options={PAY_MODE_OPTIONS} value={mode} onChange={setMode} />
          </label>
          <label className="span-2">Reference<input value={reference} placeholder="Optional, same for every receipt" onChange={(e) => setReference(e.target.value)} /></label>
        </div>
        <table className="bulk-list">
          <thead><tr><th>Ticket</th><th>Name</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.member.id}><td>{r.member.ticketNo}</td><td>{r.member.name}</td><td className="num">{inr(r.balance)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions">
          <span className="muted modal-total">{rows.length} receipts · total {inr(total)}</span>
          <button type="button" className="btn btn-utility" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || rows.length === 0}>Save {rows.length} payments</button>
        </div>
      </form>
    </Modal>
  );
}

/** Receipts just created together, with Print all (one receipt per page). */
function ReceiptBatchDialog({ payments, data, company, onClose }: { payments: Payment[]; data: FullGroupData; company: CompanySettings; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const total = payments.reduce((a, p) => a + p.amount + p.lateFee, 0);
  function printAll() {
    const el = ref.current;
    if (!el) return;
    el.hidden = false;
    printElement(el);
    el.hidden = true;
  }
  async function downloadAllPdf() {
    const el = ref.current;
    if (!el) return;
    setDownloadingAll(true);
    try {
      el.hidden = false;
      await downloadReceiptPdf(el, `Receipts-Batch-${payments.length}-items.pdf`);
    } finally {
      el.hidden = true;
      setDownloadingAll(false);
    }
  }
  return (
    <Modal title={`${payments.length} receipts saved`} onRequestClose={onClose} wide>
      <table>
        <thead><tr><th>Receipt</th><th>Name</th><th className="num">Total</th></tr></thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}><td>{p.receiptNo}</td><td>{data.members.find((m) => m.id === p.memberId)?.name}</td><td className="num">{inr(p.amount + p.lateFee)}</td></tr>
          ))}
        </tbody>
      </table>
      <div ref={ref} className="receipt-batch" hidden>
        {payments.map((p) => <ReceiptView key={p.id} payment={p} data={data} company={company} />)}
      </div>
      <div className="modal-actions">
        <span className="muted modal-total">Total {inr(total)}</span>
        <button type="button" className="btn btn-utility" onClick={onClose}>Close</button>
        <button type="button" className="btn btn-utility" onClick={downloadAllPdf} disabled={downloadingAll}>
          <Download size={16} aria-hidden /> {downloadingAll ? 'Exporting…' : 'Download all PDF'}
        </button>
        <button type="button" className="btn btn-primary" onClick={printAll}><Printer size={16} aria-hidden /> Print all</button>
      </div>
    </Modal>
  );
}
