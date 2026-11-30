import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from './Modal';
import { Select } from './Dropdown';
import { askConfirm } from './alerts';
import { api, notify } from './data/api';
import type { FullGroupData } from './data';
import type { Payout } from './db';
import { monthDates, type PayMode } from './engine/collections';
import { inr } from './engine/schedule';
import { PAY_MODE_OPTIONS } from './options';
import { AttachmentList } from './Attachments';

/**
 * Edit a payout's details (date, mode, reference, guarantor, promissory note, note), or cancel it.
 * The amounts, member, month and voucher number don't change. Cancelling also removes the receipts made
 * from its deduction; the voucher number is never reused.
 */
export default function EditPayoutDialog({ data, payout, onClose }: { data: FullGroupData; payout: Payout; onClose: () => void }) {
  const payee = payout.memberId === null ? 'Organiser' : data.members.find((m) => m.id === payout.memberId)?.name ?? 'Member';
  const dates = monthDates(data.group.startDate, payout.month);
  const initial = { paidOn: payout.paidOn, mode: payout.mode, reference: payout.reference ?? '', guarantor: payout.guarantor ?? '', promissory: !!payout.promissoryNoteSigned, note: payout.note ?? '' };
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => f[k] !== initial[k]);
  const deductionReceipts = data.payments.filter((p) => (p as { payoutId?: number }).payoutId === payout.id);

  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard changes?', message: `The changes to ${payout.voucherNo} will be lost.`, confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !f.paidOn) return;
    setBusy(true);
    try {
      await api.updatePayout(payout.id!, { paidOn: f.paidOn, mode: f.mode, reference: f.reference.trim(), guarantor: f.guarantor.trim(), promissoryNoteSigned: f.promissory, note: f.note.trim() });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function cancelPayout() {
    const ok = await askConfirm({
      title: `Cancel payout ${payout.voucherNo}?`,
      message: (
        <>
          This removes the payout of <strong>{inr(payout.netPaid)}</strong> to <strong>{payee}</strong> for month {payout.month}, with its attached files.
        </>
      ),
      list: deductionReceipts.length ? deductionReceipts.map((p) => `${p.receiptNo} · month ${p.month} · ${inr(p.amount)} (deduction receipt, removed too)`) : undefined,
      note: `This cannot be undone. The voucher number ${payout.voucherNo} will not be reused.`,
      confirmLabel: 'Cancel payout',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.deletePayout(payout.id!);
      notify(`Payout ${payout.voucherNo} cancelled.`);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Edit payout ${payout.voucherNo}`} onRequestClose={requestClose}>
      <form onSubmit={save}>
        <div className="edit-pay-summary">
          <div><span className="muted">Paid to</span><strong>{payee}</strong></div>
          <div><span className="muted">Month</span><strong>{payout.month}</strong><span className="muted small">{dates.label}</span></div>
          <div><span className="muted">Net paid</span><strong>{inr(payout.netPaid)}</strong><span className="muted small">{inr(payout.gross)} − {inr(payout.deductions)}</span></div>
        </div>
        {(payout.deductionItems?.length ?? 0) > 0 && (
          <div className="ded-view">
            <div className="ded-head"><span className="ded-title">Deductions</span><span className="muted small">Fixed once recorded. To change them, cancel this payout and record it again.</span></div>
            {payout.deductionItems!.map((d, i) => <div className="ded-view-row" key={i}><span>{d.reason}</span><strong>{inr(d.amount)}</strong></div>)}
            <div className="ded-view-row ded-view-total"><span>Total deductions</span><strong>{inr(payout.deductions)}</strong></div>
          </div>
        )}
        <div className="modal-grid">
          <label>Paid on<input type="date" value={f.paidOn} required onChange={(e) => setF({ ...f, paidOn: e.target.value })} /></label>
          <label>Mode
            <Select variant="field" label="Mode" options={PAY_MODE_OPTIONS} value={f.mode} onChange={(v: PayMode) => setF({ ...f, mode: v })} />
          </label>
          <label>Reference<input value={f.reference} placeholder="Transaction ID / cheque number" onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>
          <label>Guarantor<input value={f.guarantor} placeholder="Optional" onChange={(e) => setF({ ...f, guarantor: e.target.value })} /></label>
          {payout.memberId !== null && (
            <label className="check span-2"><input type="checkbox" checked={f.promissory} onChange={(e) => setF({ ...f, promissory: e.target.checked })} /> Promissory note signed</label>
          )}
          <label className="span-2">Note<input value={f.note} placeholder="Optional" onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <div className="span-2"><AttachmentList payoutId={payout.id} title="Attached files" /></div>
        </div>
        <div className="modal-actions edit-pay-actions">
          <button type="button" className="btn btn-utility btn-danger-ghost edit-pay-cancel" onClick={cancelPayout} disabled={busy}>
            <Trash2 size={15} aria-hidden /> Cancel payout
          </button>
          <span className="modal-total" />
          <button type="button" className="btn btn-utility" onClick={requestClose}>Close</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>Save changes</button>
        </div>
      </form>
    </Modal>
  );
}
