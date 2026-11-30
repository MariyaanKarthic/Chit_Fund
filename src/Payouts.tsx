import { Printer } from 'lucide-react';
import { IconAction, IconActions } from './ui';
import { Eye, HandCoins, Pencil } from 'lucide-react';
import EditPayoutDialog from './EditPayoutDialog';
import { HistoryButton } from './History';
import { askConfirm } from './alerts';
import { useRef, useState } from 'react';
import DataTable, { type Column } from './DataTable';
import { type CompanySettings, type Member, type Payout } from './db';
import { useCompany, useGroupsData, type FullGroupData } from './data';
import { DeductionList, lineReady, linesToItems, type DeductionLine } from './PayoutDeductions';
import {
  allocateDeduction,
  amountInWords,
  defaultDeduction,
  memberLedger,
  modeLabel,
  monthDates,
  todayIso,
  type PayMode,
} from './engine/collections';
import { inr, type MonthRow } from './engine/schedule';
import Modal from './Modal';
import { Select } from './Dropdown';
import { api } from './data/api';
import { PAY_MODE_OPTIONS } from './options';
import { AttachmentList, AttachmentPicker, useAttachmentCounts } from './Attachments';
import { printElement } from './print';
import { fmtDate } from './ui';

type Row = { r: MonthRow; payee: Member | null; organiser: boolean; payout: Payout | undefined };

/** Payouts for every month of a group: who gets it, and record / view the payout. */
export default function PayoutsSection({ data }: { data: FullGroupData }) {
  const company = useCompany();
  const counts = useAttachmentCounts();
  const [recording, setRecording] = useState<Row | null>(null);
  const [viewing, setViewing] = useState<Payout | null>(null);
  const [editingPayout, setEditingPayout] = useState<Payout | null>(null);
  const members = data.members as Member[];

  const rows: Row[] = data.rows.map((r) => ({
    r,
    organiser: r.isOrganiserMonth,
    payee: r.isOrganiserMonth ? null : members.find((m) => m.wonMonth === r.month) ?? null,
    payout: (data.payouts as Payout[]).find((p) => p.month === r.month),
  }));

  const name = (x: Row) => (x.organiser ? 'Organiser' : x.payee?.name ?? '');
  const columns: Column<Row>[] = [
    { key: 'month', label: 'Month', sortValue: (x) => x.r.month, render: (x) => <>{x.r.month}<div className="muted small">{monthDates(data.group.startDate, x.r.month).label}</div></> },
    { key: 'payee', label: 'Paid to', sortValue: name, render: (x) => name(x) || <span className="muted">Winner not chosen</span> },
    { key: 'plan', label: 'Payout', className: 'num', sortValue: (x) => x.payout?.gross ?? x.r.payout, render: (x) => (x.payout ? inr(x.payout.gross) : <span className="muted">{inr(x.r.payout)} planned</span>) },
    { key: 'deductions', label: 'Deductions', className: 'num', sortValue: (x) => x.payout?.deductions, render: (x) => (x.payout ? inr(x.payout.deductions) : '') },
    { key: 'net', label: 'Net paid', className: 'num', sortValue: (x) => x.payout?.netPaid, render: (x) => (x.payout ? <strong>{inr(x.payout.netPaid)}</strong> : '') },
    { key: 'status', label: 'Status', sortValue: (x) => (x.payout ? 1 : 0), searchText: (x) => (x.payout ? `paid ${x.payout.voucherNo}` : 'not paid'), exportValue: (x) => (x.payout ? `Paid ${fmtDate(x.payout.paidOn)} ${x.payout.voucherNo}` : 'Not paid'), render: (x) => (x.payout ? <><span className="pill pill-full">Paid {fmtDate(x.payout.paidOn)}</span><div className="muted small">{x.payout.voucherNo}{counts.payouts.get(x.payout.id!) ? ` · 📎 ${counts.payouts.get(x.payout.id!)}` : ''}</div></> : <span className="muted">Not paid</span>) },
  ];

  return (
    <div className="card" style={{ marginTop: 24 }}>
      <div className="section-head"><h2>Payouts</h2><HistoryButton module="payouts" title="Payouts" small /></div>
      <p className="muted" style={{ marginTop: -8 }}>Set each month's winner in the Members table. Payouts are given on the 15th; the winner signs a promissory note first.</p>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(x) => x.r.month}
        storageKey="payouts"
        noun={['month', 'months']}
        searchPlaceholder="Search payouts"
        rowClassName={(x) => (x.organiser ? 'organiser' : '')}
        actions={(x) =>
          x.payout ? (
            <IconActions>
              <IconAction icon={Eye} label={`View / print ${x.payout.voucherNo}`} onClick={() => setViewing(x.payout!)} />
              <IconAction icon={Pencil} label={`Edit or cancel ${x.payout.voucherNo}`} onClick={() => setEditingPayout(x.payout!)} />
            </IconActions>
          ) : x.organiser || x.payee ? (
            <IconActions><IconAction icon={HandCoins} tone="primary" label={`Record payout for month ${x.r.month}`} onClick={() => setRecording(x)} /></IconActions>
          ) : null
        }
      />
      {recording && <PayoutDialog data={data} row={recording.r} payee={recording.payee} onClose={() => setRecording(null)} onSaved={(p) => { setRecording(null); setViewing(p); }} />}
      {editingPayout && <EditPayoutDialog data={data} payout={editingPayout} onClose={() => setEditingPayout(null)} />}
      {viewing && <VoucherDialog payout={viewing} data={data} company={company} onClose={() => setViewing(null)} />}
    </div>
  );
}

function PayoutDialog({ data, row, payee, onClose, onSaved }: { data: FullGroupData; row: MonthRow; payee: Member | null; onClose: () => void; onSaved: (p: Payout) => void }) {
  const today = todayIso();
  const dates = monthDates(data.group.startDate, row.month);
  const ledger = payee ? memberLedger(data.rows, data.group.startDate, data.payments.filter((p) => p.memberId === payee.id), today, { wonMonth: payee.wonMonth, penaltyPerMonth: data.group.penaltyPerMonth }) : null;
  const suggested = ledger ? defaultDeduction(ledger, row.month) : 0;
  const [gross, setGross] = useState(String(row.payout));
  const [deductions, setDeductions] = useState(String(suggested));
  const [lines, setLines] = useState<DeductionLine[]>([]);
  const allGroups = useGroupsData();
  const duesMonthList = ledger ? ledger.months.filter((m) => m.month <= row.month && m.balance > 0).map((m) => m.month) : [];
  const duesMonths = suggested > 0 ? `${inr(suggested)} unpaid · month${duesMonthList.length > 1 ? `s ${duesMonthList[0]}–${duesMonthList[duesMonthList.length - 1]}` : ` ${duesMonthList[0]}`}` : 'Nothing unpaid up to this month';
  const [paidOn, setPaidOn] = useState(dates.payout <= today ? today : dates.payout);
  const [mode, setMode] = useState<PayMode>('bank');
  const [reference, setReference] = useState('');
  const [promissory, setPromissory] = useState(false);
  const [guarantor, setGuarantor] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  const g = Number(gross) || 0;
  const duesAmount = Math.max(0, Number(deductions) || 0);
  const ded = duesAmount + lines.reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const net = g - ded;
  const linesOk = lines.every(lineReady);
  const isMember = payee !== null;
  const stoppedEarly = isMember && payee.status === 'stopped' && row.month < data.group.months;
  const valid = g > 0 && paidOn !== '' && (!isMember || promissory) && linesOk && ded <= g;

  const requestClose = async () => {
    if (!(reference || note || guarantor || promissory || files.length || lines.length) || (await askConfirm({ title: 'Discard this payout?', message: 'The payout you started entering will not be saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    if (stoppedEarly && !(await askConfirm({ title: 'Member has stopped paying', message: <><strong>{payee!.name}</strong> has stopped paying. By the rules they are paid only when the chit ends (month {data.group.months}). Record this payout now anyway?</>, confirmLabel: 'Record payout' }))) return;
    setBusy(true);
    try {
      // The office PC gives the voucher number and turns the deduction into receipts, oldest month first.
      const { payout } = await api.addPayout(
        {
          groupId: data.group.id,
          memberId: payee?.id ?? null,
          month: row.month,
          gross: g,
          deductions: ded,
          netPaid: net,
          paidOn,
          mode,
          reference: reference.trim(),
          promissoryNoteSigned: isMember ? promissory : false,
          guarantor: guarantor.trim(),
          note: note.trim(),
          createdAt: Date.now(),
        },
        ledger && duesAmount > 0 ? allocateDeduction(ledger, duesAmount) : [],
        linesToItems(lines),
      );
      for (const f of files) await api.uploadAttachment(f, { payoutId: payout.id });
      onSaved(payout);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Record payout · month ${row.month}`} onRequestClose={requestClose}>
      <form onSubmit={save}>
        <p className="muted" style={{ marginTop: 0 }}>
          {data.group.name} · {dates.label} · {isMember ? `${payee.name} (ticket ${payee.ticketNo})` : 'Organiser month: the full collection goes to the organiser'}
        </p>
        {stoppedEarly && <div className="warn">{payee!.name} has stopped paying. By the rules they are paid only at the end of the chit (month {data.group.months}).</div>}
        <div className="modal-grid">
          <label>Payout (₹)<input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} required /></label>
          <div />
          {isMember && (
            <DeductionList all={allGroups} payee={payee} payoutMonth={row.month} today={today} dues={deductions} duesMonths={duesMonths} onDues={setDeductions} lines={lines} onLines={setLines} />
          )}
          <label>Paid on<input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required /></label>
          <label>Mode
            <Select variant="field" label="Mode" options={PAY_MODE_OPTIONS} value={mode} onChange={setMode} />
          </label>
          <label>Reference<input value={reference} placeholder="Cheque / UTR number" onChange={(e) => setReference(e.target.value)} /></label>
          {isMember && <label>Guarantor<input value={guarantor} placeholder="Name of guarantor" onChange={(e) => setGuarantor(e.target.value)} /></label>}
          <label className="span-2">Note<input value={note} placeholder="Optional" onChange={(e) => setNote(e.target.value)} /></label>
          {isMember && (
            <label className="check span-2 required-check">
              <input type="checkbox" checked={promissory} onChange={(e) => setPromissory(e.target.checked)} />
              Promissory note signed by {payee.name} (required)
            </label>
          )}
          <AttachmentPicker files={files} onChange={setFiles} label={isMember ? 'Attach signed promissory note or other files' : 'Attach files'} />
        </div>
        <div className="payout-sum">
          <div><span className="muted">Payout</span> {inr(g)}</div>
          {isMember && <div><span className="muted">Less deductions{lines.length ? ` (${lines.length + (duesAmount > 0 ? 1 : 0)})` : ''}</span> {inr(ded)}</div>}
          <div className={`payout-net${net < 0 ? ' payout-neg' : ''}`}><span className="muted">Net to pay</span> {inr(net)}</div>
        </div>
        <div className="modal-actions">
          {ded > g ? <span className="error modal-total">Deductions are more than the payout.</span> : !linesOk ? <span className="muted modal-total">Fill the reason or month and amount of each deduction.</span> : isMember && !promissory && <span className="muted modal-total">Tick the promissory note to save.</span>}
          <button type="button" className="btn btn-utility" onClick={requestClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!valid || busy}>Save payout</button>
        </div>
      </form>
    </Modal>
  );
}

export function VoucherDialog({ payout, data, company, onClose }: { payout: Payout; data: FullGroupData; company: CompanySettings; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const member = payout.memberId === null ? null : data.members.find((m) => m.id === payout.memberId);
  const dates = monthDates(data.group.startDate, payout.month);
  return (
    <Modal title={`Payout voucher ${payout.voucherNo}`} onRequestClose={onClose} wide>
      <div ref={ref} className="receipt">
        <div className="receipt-head">
          <img className="print-logo" src="./brand/nila-chit-icon.svg" alt="" width={40} height={40} />
          <div className="receipt-from">
            <div className="receipt-company">{company.name || 'Nila Chit'}</div>
            {company.address && <div>{company.address}</div>}
            {company.phone && <div>Phone: {company.phone}</div>}
          </div>
          <div className="receipt-title">
            <div>PAYOUT VOUCHER</div>
            <div className="receipt-no">{payout.voucherNo}</div>
            <div>Date: {fmtDate(payout.paidOn)}</div>
          </div>
        </div>
        <table className="receipt-lines">
          <tbody>
            <tr><th>Paid to</th><td>{member ? `${member.name} (ticket ${member.ticketNo})` : 'Organiser'}</td></tr>
            <tr><th>Group</th><td>{data.group.name}</td></tr>
            <tr><th>For</th><td>Month {payout.month} ({dates.label}) chit amount</td></tr>
            <tr><th>Payout</th><td>{inr(payout.gross)}</td></tr>
            {payout.deductionItems?.length
              ? payout.deductionItems.map((d, i) => <tr key={i}><th>{i === 0 ? 'Less' : ''}</th><td>{d.reason}: {inr(d.amount)}</td></tr>)
              : payout.deductions > 0 && <tr><th>Less unpaid dues</th><td>{inr(payout.deductions)}</td></tr>}
            {(payout.deductionItems?.length ?? 0) > 1 && <tr><th>Total deductions</th><td>{inr(payout.deductions)}</td></tr>}
            <tr className="receipt-total"><th>Net paid</th><td>{inr(payout.netPaid)}</td></tr>
            <tr><th>In words</th><td>{amountInWords(payout.netPaid)}</td></tr>
            <tr><th>Paid by</th><td>{modeLabel(payout.mode)}{payout.reference ? ` · ${payout.reference}` : ''}</td></tr>
            {member && <tr><th>Promissory note</th><td>{payout.promissoryNoteSigned ? 'Signed' : 'Not signed'}{payout.guarantor ? ` · Guarantor: ${payout.guarantor}` : ''}</td></tr>}
            {payout.note && <tr><th>Note</th><td>{payout.note}</td></tr>}
          </tbody>
        </table>
        <div className="receipt-sign">
          <div>Received by (signature)</div>
          <div>Paid by</div>
        </div>
      </div>
      {payout.id !== undefined && <AttachmentList payoutId={payout.id} />}
      <div className="modal-actions">
        <button type="button" className="btn btn-utility" onClick={onClose}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => printElement(ref.current)}><Printer size={16} aria-hidden /> Print</button>
      </div>
    </Modal>
  );
}
