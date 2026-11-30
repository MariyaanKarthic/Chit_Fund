import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from './Modal';
import { Select } from './Dropdown';
import { askConfirm } from './alerts';
import { api } from './data/api';
import type { FullGroupData } from './data';
import type { Payment } from './db';
import { memberDue, modeLabel, monthDates, type PayMode } from './engine/collections';
import { penaltyRule } from './reports/reports';
import { inr } from './engine/schedule';
import { PAY_MODE_OPTIONS } from './options';
import { AttachmentList, AttachmentPicker } from './Attachments';
import { fmtDate } from './ui';

/**
 * Edit a collected payment (receipt): amount, late fee, date, mode, reference and note.
 * The receipt number, member and month stay as they are. "Cancel receipt" removes it after a confirm;
 * the receipt number is never given to another payment.
 */
export default function EditPaymentDialog({ data, payment, onClose }: { data: FullGroupData; payment: Payment; onClose: () => void }) {
  const member = data.members.find((m) => m.id === payment.memberId);
  const dates = monthDates(data.group.startDate, payment.month);
  const monthDue = memberDue(data.rows[payment.month - 1], penaltyRule(data, member));
  const others = data.payments.filter((p) => p.memberId === payment.memberId && p.month === payment.month && p.id !== payment.id);
  const otherPaid = others.reduce((a, p) => a + p.amount, 0);
  const maxAmount = Math.max(0, monthDue - otherPaid);
  const fromPayout = payment.payoutId !== undefined && payment.payoutId !== null;

  const initial = { amount: String(payment.amount), lateFee: String(payment.lateFee ?? 0), paidOn: payment.paidOn, mode: payment.mode, reference: payment.reference ?? '', note: payment.note ?? '' };
  const [f, setF] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof initial>(k: K, v: (typeof initial)[K]) => setF((x) => ({ ...x, [k]: v }));

  const amt = Number(f.amount);
  const fee = Number(f.lateFee || 0);
  const tooMuch = monthDue > 0 && amt > maxAmount;
  const valid = !fromPayout && amt > 0 && Number.isFinite(amt) && fee >= 0 && Number.isFinite(fee) && f.paidOn !== '' && !tooMuch;
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => f[k] !== initial[k]) || files.length > 0;

  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard changes?', message: `The changes to ${payment.receiptNo} will be lost.`, confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      await api.updatePayment(payment.id!, { amount: amt, lateFee: fee, paidOn: f.paidOn, mode: f.mode, reference: f.reference.trim(), note: f.note.trim() });
      for (const file of files) await api.uploadAttachment(file, { paymentId: payment.id });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function cancelReceipt() {
    const ok = await askConfirm({
      title: `Cancel receipt ${payment.receiptNo}?`,
      message: (
        <>
          This removes the payment of <strong>{inr(payment.amount + (payment.lateFee ?? 0))}</strong> by <strong>{member?.name ?? 'this member'}</strong> for month {payment.month}, with its attached files. The month will show as due again.
        </>
      ),
      note: `The receipt number ${payment.receiptNo} will not be reused.`,
      confirmLabel: 'Cancel receipt',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.deletePayment(payment.id!);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Edit receipt ${payment.receiptNo}`} onRequestClose={requestClose}>
      <form onSubmit={save}>
        <div className="edit-pay-summary">
          <div><span className="muted">Member</span><strong>{member?.name ?? '—'}</strong>{member && <span className="muted small">Ticket {member.ticketNo}</span>}</div>
          <div><span className="muted">Month</span><strong>{payment.month}</strong><span className="muted small">{dates.label}</span></div>
          <div><span className="muted">Month due</span><strong>{inr(monthDue)}</strong>{otherPaid > 0 && <span className="muted small">{inr(otherPaid)} in other receipts</span>}</div>
        </div>

        {fromPayout ? (
          <p className="field-note">
            This receipt was made when the deduction was taken out of a payout ({payment.reference}). It changes with that payout, so it cannot be edited or cancelled here.
          </p>
        ) : (
          <div className="modal-grid">
            <div>
              <label>Amount (₹)<input inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} required data-autofocus /></label>
              {tooMuch && <div className="field-error">At most {inr(maxAmount)} for this month{otherPaid > 0 ? ` (other receipts already have ${inr(otherPaid)})` : ''}.</div>}
            </div>
            <label>Paid on<input type="date" value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} required /></label>
            <label>Mode
              <Select variant="field" label="Mode" options={PAY_MODE_OPTIONS} value={f.mode} onChange={(v: PayMode) => set('mode', v)} />
            </label>
            <label>Reference<input value={f.reference} placeholder={f.mode === 'cash' ? 'Optional' : 'Transaction ID / cheque number'} onChange={(e) => set('reference', e.target.value)} /></label>
            <div className="field-note">Due by {fmtDate(dates.due)}. Saved as {modeLabel(payment.mode)} on {fmtDate(payment.paidOn)}.</div>
            <label className="span-2">Note<input value={f.note} placeholder="Optional note" onChange={(e) => set('note', e.target.value)} /></label>
            <div className="span-2"><AttachmentList paymentId={payment.id} title="Attached files" /></div>
            <AttachmentPicker files={files} onChange={setFiles} label="Attach more files" />
          </div>
        )}

        <div className="modal-actions edit-pay-actions">
          {!fromPayout && (
            <button type="button" className="btn btn-utility btn-danger-ghost edit-pay-cancel" onClick={cancelReceipt} disabled={busy}>
              <Trash2 size={15} aria-hidden /> Cancel receipt
            </button>
          )}
          <span className="modal-total" />
          <button type="button" className="btn btn-utility" onClick={requestClose}>Close</button>
          {!fromPayout && <button type="submit" className="btn btn-primary" disabled={!valid || busy || !dirty}>Save changes</button>}
        </div>
      </form>
    </Modal>
  );
}
