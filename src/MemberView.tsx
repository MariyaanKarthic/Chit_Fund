import { useEffect, useRef, useState } from 'react';
import { IconAction, IconActions } from './ui';
import { showAlert } from './alerts';
import { ArrowLeft, Bell, Download, Eye, Mail, MapPin, Paperclip, Pencil, Phone, Printer, Receipt, Trophy, User, Wallet } from 'lucide-react';
import WhatsAppIcon from './WhatsAppIcon';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChitGroup, type Member, type Payment, type Payout } from './db';
import { useCompany, useGroupsData } from './data';
import { memberDue, memberLedger, modeLabel, todayIso } from './engine/collections';
import { inr } from './engine/schedule';
import { fmtDate, Stat, StatusPill } from './ui';
import Avatar from './Avatar';
import { TypePill, MemberDialog } from './App';
import { MergedMonthReceiptView, PaymentDialog, ReceiptDialog, ReceiptView } from './Collections';
import EditPaymentDialog from './EditPaymentDialog';
import { VoucherDialog } from './Payouts';
import DataTable, { type Column } from './DataTable';
import { useAttachmentCounts } from './Attachments';
import { api } from './data/api';
import { printElement } from './print';
import { downloadReceiptPdf } from './pdf';
import ReminderDialog from './ReminderDialog';

interface Props {
  memberId: number;
  groupId: number;
  onBack: () => void;
  onCollections?: (groupId: number) => void;
}

export default function MemberView({ memberId, groupId, onBack, onCollections }: Props) {
  const groupData = useGroupsData(groupId)?.[0];
  const group = useLiveQuery(() => db.groups.get(groupId), [groupId]) as ChitGroup | undefined;
  const member = useLiveQuery(() => db.members.get(memberId), [memberId]) as Member | undefined;
  const payments = (useLiveQuery(() => db.payments.where('memberId').equals(memberId).toArray(), [memberId]) ?? []) as Payment[];
  const payouts = (useLiveQuery(() => db.payouts.where('memberId').equals(memberId).toArray(), [memberId]) ?? []) as Payout[];
  const company = useCompany();
  const counts = useAttachmentCounts();

  const [editing, setEditing] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<Payment | null>(null);
  const [editPay, setEditPay] = useState<Payment | null>(null);
  const [selectedMonthReceipt, setSelectedMonthReceipt] = useState<{ month: number; payments: Payment[] } | null>(null);
  const [selectedVoucher, setSelectedVoucher] = useState<Payout | null>(null);
  const [payingMonth, setPayingMonth] = useState<{ month: number; balance: number } | null>(null);
  const [reminderMonth, setReminderMonth] = useState<{
    month: number;
    monthDue: number;
    paid: number;
    balance: number;
    dueDate: string;
  } | null>(null);
  const [directAction, setDirectAction] = useState<{
    month: number;
    payments: Payment[];
    action: 'print' | 'download';
  } | null>(null);
  const directActionContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!directAction || !directActionContainerRef.current) return;
    const timer = setTimeout(async () => {
      const el = directActionContainerRef.current?.firstElementChild as HTMLElement;
      if (!el) {
        setDirectAction(null);
        return;
      }
      try {
        if (directAction.action === 'print') {
          printElement(el);
        } else if (directAction.action === 'download') {
          const safeName = (member?.name || 'Member').replace(/[^a-zA-Z0-9_-]/g, '_');
          const fileName = `Receipt-Month${directAction.month}-${safeName}.pdf`;
          await downloadReceiptPdf(el, fileName);
        }
      } finally {
        setDirectAction(null);
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [directAction, member?.name]);

  if (!group || !member || !groupData) {
    return (
      <div className="card muted" style={{ padding: 32, textAlign: 'center' }}>
        Loading member information…
      </div>
    );
  }

  const today = todayIso();
  const rule = { wonMonth: member.wonMonth, penaltyPerMonth: group.settings.penaltyPerMonth ?? 0 };
  const ledger = memberLedger(groupData.rows, group.startDate, payments, today, rule);
  const isOrganiser = member.ticketNo === group.settings.organiserMonth;
  const wonMonth = member.wonMonth;
  const memberPayout = payouts.find((p) => p.memberId === member.id);
  const overpaidMonths = ledger.months.filter((m) => m.paid > m.due);

  async function reallocateExcessToAdvance(month: number) {
    if (!groupData) return;
    const monthDue = memberDue(groupData.rows[month - 1], rule);
    const monthPayments = payments
      .filter((p) => p.month === month)
      .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));

    let accumulated = 0;
    let targetMonth = month + 1;
    const toMove: { id: number; newMonth: number }[] = [];

    for (const p of monthPayments) {
      if (accumulated + p.amount <= monthDue) {
        accumulated += p.amount;
      } else {
        toMove.push({ id: p.id!, newMonth: targetMonth });
        targetMonth++;
        if (targetMonth > groupData.rows.length) targetMonth = groupData.rows.length;
      }
    }

    if (toMove.length === 0) return;

    // One step on the office PC: all receipts move together, or none.
    await api.movePayments(toMove.map((m) => ({ id: m.id, month: m.newMonth })));
  }

  // Group payments by month for quick lookup
  const paymentsByMonth = new Map<number, Payment[]>();
  for (const p of payments) {
    const list = paymentsByMonth.get(p.month) ?? [];
    list.push(p);
    paymentsByMonth.set(p.month, list);
  }
  for (const list of paymentsByMonth.values()) {
    list.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id ?? 0) - (b.id ?? 0));
  }

  // Monthly Payment History Columns for DataTable
  const monthlyColumns: Column<(typeof ledger.months)[0]>[] = [
    {
      key: 'month',
      label: 'Month',
      width: 110,
      sortValue: (m) => m.month,
      render: (m) => (
        <div>
          <strong>Month {m.month}</strong>
          {wonMonth === m.month && <div style={{ fontSize: 11, color: '#b45309', fontWeight: 600 }}>Winner 🏆</div>}
        </div>
      ),
    },
    {
      key: 'dueDate',
      label: 'Due date',
      width: 120,
      sortValue: (m) => m.dueDate,
      render: (m) => fmtDate(m.dueDate),
    },
    {
      key: 'due',
      label: 'Due',
      className: 'num',
      width: 110,
      sortValue: (m) => m.due,
      exportValue: (m) => m.due,
      render: (m) => inr(m.due),
    },
    ...(ledger.penaltyTotal > 0
      ? [
          {
            key: 'surcharge',
            label: 'Prized surcharge',
            className: 'num',
            width: 140,
            sortValue: (m: (typeof ledger.months)[number]) => m.penalty,
            render: (m: (typeof ledger.months)[number]) => (m.penalty > 0 ? <span className="penalty-note">+ {inr(m.penalty)}</span> : <span className="muted">—</span>),
          },
        ]
      : []),
    {
      key: 'paid',
      label: 'Paid',
      className: 'num',
      width: 120,
      sortValue: (m) => m.paid,
      render: (m) => {
        const monthPays = paymentsByMonth.get(m.month) ?? [];
        return (
          <div>
            <div>{m.paid > 0 ? inr(m.paid) : '—'}</div>
            {monthPays.length > 1 && (
              <div className="muted small" style={{ fontSize: 11, color: '#0284c7' }}>
                {monthPays.length} split payments
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'balance',
      label: 'Balance',
      className: 'num',
      width: 110,
      sortValue: (m) => m.balance,
      render: (m) =>
        m.balance > 0 ? <strong className="owed">{inr(m.balance)}</strong> : <span className="muted">{inr(0)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      width: 110,
      sortValue: (m) => m.status,
      render: (m) => <StatusPill status={m.status} />,
    },
    {
      key: 'records',
      label: 'Receipts & Split payments',
      width: 320,
      searchText: (m) => {
        const list = paymentsByMonth.get(m.month) ?? [];
        return list.map((p) => `${p.receiptNo} ${p.paidOn} ${p.amount} ${p.mode} ${p.reference}`).join(' ');
      },
      exportValue: (m) => (paymentsByMonth.get(m.month) ?? []).map((p) => `${p.receiptNo} (${inr(p.amount)}, ${fmtDate(p.paidOn)})`).join(', '),
      render: (m) => {
        const list = paymentsByMonth.get(m.month) ?? [];
        if (list.length === 0) return <span className="muted">—</span>;

        if (list.length === 1) {
          const p = list[0];
          const attCount = counts.payments.get(p.id!) ?? 0;
          return (
            <button
              type="button"
              className="link"
              title={`View receipt ${p.receiptNo} (${fmtDate(p.paidOn)}) - ${modeLabel(p.mode)}${attCount ? ` · ${attCount} attachment(s)` : ''}`}
              onClick={() => setSelectedReceipt(p)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 8px',
                background: 'var(--surface-soft, #f3f4f6)',
                borderRadius: 'var(--r-full, 9999px)',
                fontSize: 12,
                fontWeight: 500,
                textDecoration: 'none',
                border: '1px solid var(--hairline, #e5e7eb)',
              }}
            >
              <Receipt size={12} aria-hidden />
              <span>{p.receiptNo} ({inr(p.amount)})</span>
              {attCount > 0 && (
                <span title={`${attCount} attached file(s)`} style={{ color: '#0284c7', display: 'inline-flex', alignItems: 'center' }}>
                  <Paperclip size={11} aria-hidden />
                  {attCount}
                </span>
              )}
            </button>
          );
        }

        // Split payments: each receipt as its own chip (the merged month receipt is on the Receipt icon in Action).
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {list.map((p, idx) => {
              const attCount = counts.payments.get(p.id!) ?? 0;
              return (
                <button
                  key={p.id ?? idx}
                  type="button"
                  className="link receipt-chip"
                  title={`View receipt ${p.receiptNo} (${fmtDate(p.paidOn)}) - ${modeLabel(p.mode)}${attCount ? ` · ${attCount} attachment(s)` : ''}`}
                  onClick={() => setSelectedReceipt(p)}
                >
                  <Receipt size={12} aria-hidden />
                  <span>{p.receiptNo} ({inr(p.amount)})</span>
                  {attCount > 0 && (
                    <span title={`${attCount} attached file(s)`} style={{ color: '#0284c7', display: 'inline-flex', alignItems: 'center' }}>
                      <Paperclip size={11} aria-hidden />
                      {attCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      },
    },
  ];

  // Payment Transactions Columns for DataTable
  const sortedPayments = payments
    .slice()
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || (b.id ?? 0) - (a.id ?? 0));

  const transactionColumns: Column<Payment>[] = [
    {
      key: 'receiptNo',
      label: 'Receipt no',
      width: 130,
      sortValue: (p) => p.receiptNo,
      render: (p) => <strong style={{ fontFamily: 'monospace', fontSize: 13 }}>{p.receiptNo}</strong>,
    },
    {
      key: 'paidOn',
      label: 'Payment date',
      width: 120,
      sortValue: (p) => p.paidOn,
      render: (p) => fmtDate(p.paidOn),
    },
    {
      key: 'month',
      label: 'For month',
      width: 100,
      sortValue: (p) => p.month,
      render: (p) => `Month ${p.month}`,
    },
    {
      key: 'split',
      label: 'Instalment / Split',
      width: 150,
      render: (p) => {
        const monthPays = paymentsByMonth.get(p.month) ?? [];
        const monthDue = memberDue(groupData.rows[p.month - 1], rule);
        if (monthPays.length > 1) {
          const idx = monthPays.findIndex((x) => x.id === p.id);
          return (
            <span className="pill pill-neutral" style={{ fontSize: 12 }}>
              Split {idx >= 0 ? `${idx + 1} of ${monthPays.length}` : 'Part'}
            </span>
          );
        }
        return p.amount < monthDue ? (
          <span className="pill pill-neutral" style={{ fontSize: 12 }}>Part payment</span>
        ) : (
          <span className="pill pill-success" style={{ fontSize: 12, background: '#dcfce7', color: '#15803d' }}>Full instalment</span>
        );
      },
    },
    {
      key: 'amount',
      label: 'Amount',
      className: 'num',
      width: 110,
      sortValue: (p) => p.amount,
      render: (p) => <strong>{inr(p.amount)}</strong>,
    },
    {
      key: 'total',
      label: 'Total received',
      className: 'num',
      width: 120,
      sortValue: (p) => p.amount + p.lateFee,
      render: (p) => inr(p.amount + p.lateFee),
    },
    {
      key: 'mode',
      label: 'Payment mode',
      width: 130,
      sortValue: (p) => p.mode,
      render: (p) => (
        <span className="pill pill-neutral" style={{ textTransform: 'capitalize' }}>
          {modeLabel(p.mode)}
        </span>
      ),
    },
    {
      key: 'reference',
      label: 'Reference',
      width: 140,
      sortValue: (p) => p.reference,
      render: (p) => p.reference || <span className="muted">—</span>,
    },
    {
      key: 'attachments',
      label: 'Attachments',
      width: 130,
      sortValue: (p) => counts.payments.get(p.id!) ?? 0,
      render: (p) => {
        const attCount = counts.payments.get(p.id!) ?? 0;
        if (attCount === 0) return <span className="muted">—</span>;
        return (
          <button
            type="button"
            className="link"
            onClick={() => setSelectedReceipt(p)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 500, color: '#0284c7' }}
            title="Click to view attachment proofs"
          >
            <Paperclip size={14} aria-hidden />
            <span>{attCount} file{attCount === 1 ? '' : 's'}</span>
          </button>
        );
      },
    },
    {
      key: 'note',
      label: 'Note',
      width: 160,
      sortValue: (p) => p.note,
      render: (p) => p.note || <span className="muted">—</span>,
    },
  ];

  return (
    <div className="member-view-page">
      {/* Header Profile Card: back icon, then the photo */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="toolbar" style={{ margin: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <button type="button" className="back-icon" onClick={onBack} aria-label={`Back to ${group.name}`} title={`Back to ${group.name}`}>
              <ArrowLeft size={20} strokeWidth={2} aria-hidden />
            </button>
            <Avatar name={member.name} photo={member.photo} size={72} isOrganiser={isOrganiser} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0 }}>{member.name}</h1>
                <span className="pill pill-neutral">Ticket #{member.ticketNo}</span>
                <TypePill type={group.settings.type} />
                {wonMonth !== null && (
                  <span className="pill" style={{ background: '#fef3c7', color: '#b45309', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Trophy size={13} aria-hidden /> Won in Month {wonMonth}
                  </span>
                )}
                {member.status === 'stopped' && (
                  <span className="pill pill-err">Stopped paying</span>
                )}
              </div>
              <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 6, fontSize: 14 }}>
                <span>Group: <strong>{group.name}</strong></span>
                <span>·</span>
                <span>Chit value: <strong>{inr(group.chitValue)}</strong></span>
                <span>·</span>
                <span>Started: <strong>{fmtDate(group.startDate)}</strong></span>
              </div>
            </div>
          </div>
          <div className="toolbar-actions" style={{ alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-utility"
              onClick={() => {
                const firstDue = ledger.months.find((m) => m.balance > 0) || ledger.months[0];
                if (firstDue) {
                  setReminderMonth({
                    month: firstDue.month,
                    monthDue: firstDue.due,
                    paid: firstDue.paid,
                    balance: firstDue.balance,
                    dueDate: firstDue.dueDate,
                  });
                }
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#15803d', fontWeight: 500 }}
              title="Send WhatsApp payment reminder (English & Tamil)"
            >
              <Bell size={15} color="#16a34a" aria-hidden /> Reminder
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Pencil size={15} aria-hidden /> Edit member
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const firstUnpaid = ledger.months.find((m) => m.balance > 0);
                if (firstUnpaid) {
                  setPayingMonth({ month: firstUnpaid.month, balance: firstUnpaid.balance });
                } else {
                  showAlert({ title: 'All paid up', message: 'Every monthly installment is fully paid for this member.', tone: 'success' });
                }
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Wallet size={15} aria-hidden /> Record payment
            </button>
          </div>
        </div>

        {/* Member Contact Information Row */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 16,
            marginTop: 20,
            paddingTop: 16,
            borderTop: '1px solid var(--hairline-soft)',
            fontSize: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Phone size={16} className="muted" aria-hidden />
            <div>
              <div className="muted small">Phone</div>
              <div style={{ fontWeight: 500 }}>{member.phone || '—'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mail size={16} className="muted" aria-hidden />
            <div>
              <div className="muted small">Email</div>
              <div style={{ fontWeight: 500 }}>{member.email || '—'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MapPin size={16} className="muted" aria-hidden />
            <div>
              <div className="muted small">Address</div>
              <div style={{ fontWeight: 500 }}>{member.address || '—'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <User size={16} className="muted" aria-hidden />
            <div>
              <div className="muted small">Nominee</div>
              <div style={{ fontWeight: 500 }}>{member.nominee || '—'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Financial Overview Stats */}
      <div className="stats" style={{ margin: '0 0 24px' }}>
        <Stat label="Due so far" value={inr(ledger.dueSoFar)} note={`${ledger.months.filter((m) => m.isDue).length} months due`} />
        <Stat label="Total paid" value={inr(ledger.paidTotal)} note={ledger.lateFeesPaid > 0 ? `Includes ${inr(ledger.lateFeesPaid)} late fees` : undefined} />
        <div className="stat">
          <div className="eyebrow">Outstanding balance</div>
          <div className="value" style={{ color: ledger.outstanding > 0 ? 'var(--error)' : 'var(--success)' }}>
            {inr(ledger.outstanding)}
          </div>
          <div className="muted small">{ledger.outstanding === 0 ? 'All dues up to date' : 'Payment required'}</div>
        </div>
        <Stat
          label="Payout status"
          value={wonMonth !== null ? (memberPayout ? inr(memberPayout.netPaid) : 'Awarded') : 'Not won yet'}
          note={wonMonth !== null ? `Month ${wonMonth} winner` : 'Eligible for upcoming auctions'}
        />
        {ledger.penaltyTotal > 0 && (
          <Stat
            label="Prized surcharge"
            value={`${inr(ledger.penaltyDueSoFar)} of ${inr(ledger.penaltyTotal)}`}
            note={`${inr(group.settings.penaltyPerMonth ?? 0)} a month after the month ${wonMonth} payout · due so far of the whole chit`}
          />
        )}
      </div>

      {/* Overpayment Warning and One-Click Reallocation */}
      {overpaidMonths.map((m) => {
        const excess = m.paid - m.due;
        return (
          <div
            key={m.month}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 18px',
              marginBottom: 16,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 8,
              color: '#991b1b',
              fontSize: 14,
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div>
              <strong>⚠️ Overpayment detected on Month {m.month}:</strong> Total collected is <strong>{inr(m.paid)}</strong>, but the installment due is only <strong>{inr(m.due)}</strong> (Excess: <strong>{inr(excess)}</strong>).
              <div style={{ color: '#b91c1c', marginTop: 3, fontSize: 13 }}>
                Installments should not collect money over the monthly due. Reallocate the extra {inr(excess)} as Advance to upcoming months?
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => reallocateExcessToAdvance(m.month)}
              style={{ background: '#b91c1c', borderColor: '#991b1b', whiteSpace: 'nowrap' }}
            >
              Reallocate {inr(excess)} to Advance
            </button>
          </div>
        );
      })}

      {/* Monthly Payment History DataTable */}
      <div className="card" style={{ marginBottom: 24 }}>
        <DataTable
          title={<h2 style={{ margin: 0, marginRight: 12, whiteSpace: 'nowrap' }}>Monthly Payment History</h2>}
          rows={ledger.months}
          columns={monthlyColumns}
          rowKey={(m) => m.month}
          storageKey="member-monthly-history"
          noun={['month', 'months']}
          searchPlaceholder="Search month, status or receipt"
          selectable={false}
          exportName={`monthly-history-${member.name}-${group.name}`}
          actions={(m) => {
            const monthPayments = paymentsByMonth.get(m.month) ?? [];
            const isFullPaid = m.balance <= 0 && m.paid > 0;
            const isPartial = m.paid > 0 && m.balance > 0;

            const remind = () => setReminderMonth({ month: m.month, monthDue: m.due, paid: m.paid, balance: m.balance, dueDate: m.dueDate });
            if (isFullPaid) {
              return (
                <IconActions>
                  <IconAction
                    icon={Receipt}
                    label={`View receipt for month ${m.month}`}
                    onClick={() => {
                      if (monthPayments.length > 1) setSelectedMonthReceipt({ month: m.month, payments: monthPayments });
                      else if (monthPayments[0]) setSelectedReceipt(monthPayments[0]);
                    }}
                  />
                  <IconAction icon={Printer} label={`Print receipt for month ${m.month}`} onClick={() => setDirectAction({ month: m.month, payments: monthPayments, action: 'print' })} />
                  <IconAction icon={Download} label={`Download PDF receipt for month ${m.month}`} onClick={() => setDirectAction({ month: m.month, payments: monthPayments, action: 'download' })} />
                  <IconAction icon={WhatsAppIcon} tone="whatsapp" label="WhatsApp confirmation" onClick={remind} />
                </IconActions>
              );
            }

            // Partially paid or Nothing paid:
            return (
              <IconActions>
                <IconAction icon={Wallet} tone="primary" label={`Pay ${inr(isPartial ? m.balance : m.due)}`} onClick={() => setPayingMonth({ month: m.month, balance: isPartial ? m.balance : m.due })} />
                <IconAction icon={WhatsAppIcon} tone="whatsapp" label={`WhatsApp reminder (${inr(m.balance)})`} onClick={remind} />
              </IconActions>
            );
          }}
        />
      </div>

      {/* Receipts & Payment Transactions Log DataTable */}
      <div className="card" style={{ marginBottom: 24 }}>
        <DataTable
          title={<h2 style={{ margin: 0, marginRight: 12, whiteSpace: 'nowrap' }}>Payment Transactions ({payments.length})</h2>}
          rows={sortedPayments}
          columns={transactionColumns}
          rowKey={(p) => p.id!}
          storageKey="member-payment-transactions"
          noun={['receipt', 'receipts']}
          searchPlaceholder="Search receipt, date, mode, reference"
          selectable={false}
          exportName={`payment-transactions-${member.name}-${group.name}`}
          emptyText="No payments recorded yet for this member."
          actions={(p) => (
            <IconActions>
              <IconAction icon={Eye} label={`View receipt ${p.receiptNo}`} onClick={() => setSelectedReceipt(p)} />
              {p.payoutId == null && groupData && <IconAction icon={Pencil} label={`Edit or cancel ${p.receiptNo}`} onClick={() => setEditPay(p)} />}
            </IconActions>
          )}
        />
      </div>

      {/* Payout Information (if winner) */}
      {memberPayout && (
        <div className="card" style={{ marginBottom: 24, border: '1px solid #fef3c7', background: '#fffdf5' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Trophy size={20} color="#b45309" aria-hidden />
              <h2 style={{ margin: 0, color: '#8a4b00' }}>Payout Voucher #{memberPayout.voucherNo}</h2>
            </div>
            <button
              type="button"
              className="btn btn-utility btn-sm"
              onClick={() => setSelectedVoucher(memberPayout)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <Eye size={14} aria-hidden /> View voucher
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginTop: 12 }}>
            <div>
              <div className="muted small">Awarded month</div>
              <div style={{ fontWeight: 600 }}>Month {memberPayout.month}</div>
            </div>
            <div>
              <div className="muted small">Gross payout</div>
              <div style={{ fontWeight: 600 }}>{inr(memberPayout.gross)}</div>
            </div>
            <div>
              <div className="muted small">Deductions settled</div>
              <div style={{ fontWeight: 600, color: 'var(--error)' }}>{inr(memberPayout.deductions)}</div>
            </div>
            <div>
              <div className="muted small">Net paid out</div>
              <div style={{ fontWeight: 600, color: 'var(--success)', fontSize: 16 }}>{inr(memberPayout.netPaid)}</div>
            </div>
            <div>
              <div className="muted small">Disbursement date</div>
              <div style={{ fontWeight: 600 }}>{fmtDate(memberPayout.paidOn)}</div>
            </div>
          </div>
        </div>
      )}

      {/* Popups & Dialogs */}
      {editing && <MemberDialog member={member} onClose={() => setEditing(false)} />}
      {selectedMonthReceipt && (
        <ReceiptDialog
          payments={selectedMonthReceipt.payments}
          month={selectedMonthReceipt.month}
          memberId={member.id}
          data={groupData}
          company={company}
          onClose={() => setSelectedMonthReceipt(null)}
        />
      )}
      {editPay && groupData && <EditPaymentDialog data={groupData} payment={editPay} onClose={() => setEditPay(null)} />}
      {selectedReceipt && (
        <ReceiptDialog
          payment={selectedReceipt}
          data={groupData}
          company={company}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
      {selectedVoucher && (
        <VoucherDialog
          payout={selectedVoucher}
          data={groupData}
          company={company}
          onClose={() => setSelectedVoucher(null)}
        />
      )}
      {payingMonth && (
        <PaymentDialog
          data={groupData}
          member={member}
          month={payingMonth.month}
          balance={payingMonth.balance}
          onClose={() => setPayingMonth(null)}
          onSaved={(p) => {
            setPayingMonth(null);
            setSelectedReceipt(p);
          }}
        />
      )}
      {reminderMonth && (
        <ReminderDialog
          member={member}
          groupData={groupData}
          company={company}
          month={reminderMonth.month}
          monthDue={reminderMonth.monthDue}
          paid={reminderMonth.paid}
          balance={reminderMonth.balance}
          dueDate={reminderMonth.dueDate}
          totalOutstanding={ledger.outstanding}
          onClose={() => setReminderMonth(null)}
        />
      )}

      {/* Hidden offscreen container for direct Print & PDF Download */}
      {directAction && (
        <div
          ref={directActionContainerRef}
          style={{
            position: 'fixed',
            left: -9999,
            top: -9999,
            width: 800,
            background: '#ffffff',
            zIndex: -1,
            pointerEvents: 'none',
          }}
        >
          {directAction.payments.length > 1 ? (
            <MergedMonthReceiptView
              payments={directAction.payments}
              data={groupData}
              company={company}
              month={directAction.month}
              memberId={member.id!}
            />
          ) : directAction.payments[0] ? (
            <ReceiptView
              payment={directAction.payments[0]}
              data={groupData}
              company={company}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
