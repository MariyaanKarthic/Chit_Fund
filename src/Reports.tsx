import { Download, Printer } from 'lucide-react';
import { HistoryButton } from './History';
import { useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import DataTable, { type Column } from './DataTable';
import { db } from './db';
import { useCompany, useGroupsData } from './data';
import { modeLabel, monthDates, STATUS_LABEL, todayIso } from './engine/collections';
import { inr } from './engine/schedule';
import { printElement } from './print';
import { Select } from './Dropdown';
import { CircleCheck, Clock, Layers, User } from 'lucide-react';
import { AttachmentList, useAttachmentCounts } from './Attachments';
import { downloadCsv, type CsvValue } from './reports/csv';
import { downloadXlsx } from './table/export';
import {
  dashboard,
  dayBook,
  duesList,
  groupLedger,
  memberStatement,
  monthlySummary,
  payoutsRegister,
  type DayBookRow,
  type DueRow,
  type LedgerRow,
  type RegisterRow,
  type SummaryRow,
} from './reports/reports';
import { fmtDate, Stat, StatusPill } from './ui';

export type ReportKey = 'dues' | 'daybook' | 'summary' | 'ledger' | 'statement' | 'payouts';

const REPORTS: { key: ReportKey; label: string }[] = [
  { key: 'dues', label: 'Dues list' },
  { key: 'daybook', label: 'Day book' },
  { key: 'summary', label: 'Monthly summary' },
  { key: 'ledger', label: 'Group ledger' },
  { key: 'statement', label: 'Member statement' },
  { key: 'payouts', label: 'Payouts register' },
];

/** What a report shows on screen, prints, and exports. */
interface Output {
  title: string;
  subtitle: string;
  body: ReactNode;
  totals: [string, string][];
  csv: { file: string; headers: string[]; rows: CsvValue[][] };
}

export default function ReportsPage({ initialReport = 'dues', initialContactId }: { initialReport?: ReportKey; initialContactId?: number }) {
  const all = useGroupsData();
  const company = useCompany();
  const contacts = useLiveQuery(() => db.contacts.orderBy('name').toArray(), []) ?? [];
  const counts = useAttachmentCounts();
  const today = todayIso();
  const [report, setReport] = useState<ReportKey>(initialReport);
  const [groupId, setGroupId] = useState(''); // '' = all groups
  const [asOf, setAsOf] = useState(today);
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [yearMonth, setYearMonth] = useState(today.slice(0, 7));
  const [contactId, setContactId] = useState<number | ''>(initialContactId ?? '');
  const [payoutStatus, setPayoutStatus] = useState<'' | 'Paid' | 'Not paid'>('');
  const printRef = useRef<HTMLDivElement>(null);

  if (!all) return null;
  const d = all.filter((x) => !groupId || x.group.id === Number(groupId));
  const groupLabel = groupId ? all.find((x) => x.group.id === Number(groupId))?.group.name ?? '' : 'All groups';
  const dash = dashboard(all, today);

  const groupSelect = (allowAll = true) => (
    <label>Group
      <Select
        variant="field"
        label="Group"
        icon={Layers}
        layout={all.length > 8 ? 'list' : 'chips'}
        options={[...(allowAll ? [{ value: '', label: 'All groups' }] : []), ...all.map((x) => ({ value: String(x.group.id), label: x.group.name, icon: Layers }))]}
        value={groupId}
        onChange={setGroupId}
      />
    </label>
  );

  let filters: ReactNode = null;
  let out: Output | null = null;

  if (report === 'dues') {
    filters = <>{groupSelect()}<label>As of<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label></>;
    const r = duesList(d, asOf);
    const cols: Column<DueRow>[] = [
      { key: 'group', label: 'Group', sortValue: (x) => x.group, render: (x) => x.group },
      { key: 'ticket', label: 'Ticket', sortValue: (x) => x.ticketNo, render: (x) => x.ticketNo },
      { key: 'name', label: 'Name', sortValue: (x) => x.name, render: (x) => x.name },
      { key: 'phone', label: 'Phone', sortValue: (x) => x.phone, render: (x) => x.phone },
      { key: 'months', label: 'Unpaid months', sortValue: (x) => x.months.length, searchText: (x) => x.months.join(' '), render: (x) => x.months.join(', ') },
      { key: 'amount', label: 'Amount due', className: 'num', sortValue: (x) => x.amount, render: (x) => <strong>{inr(x.amount)}</strong> },
    ];
    out = {
      title: 'Dues list',
      subtitle: `${groupLabel} · as of ${fmtDate(asOf)}`,
      body: <DataTable rows={r.rows} columns={cols} rowKey={(x) => `${x.groupId}-${x.memberId}`} storageKey="report-dues" noun={['member', 'members']} emptyText="Nobody owes anything for this date." />,
      totals: [['Members owing', String(r.rows.length)], ['Total outstanding', inr(r.total)]],
      csv: { file: `dues-${asOf}.csv`, headers: ['Group', 'Ticket', 'Name', 'Phone', 'Unpaid months', 'Amount due'], rows: r.rows.map((x) => [x.group, x.ticketNo, x.name, x.phone, x.months.join(' '), x.amount]) },
    };
  } else if (report === 'daybook') {
    filters = <>{groupSelect()}<label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></>;
    const r = dayBook(d, from, to);
    const cols: Column<DayBookRow>[] = [
      { key: 'date', label: 'Date', sortValue: (x) => x.date, render: (x) => fmtDate(x.date) },
      { key: 'kind', label: 'Type', sortValue: (x) => x.kind, render: (x) => x.kind },
      { key: 'no', label: 'No', sortValue: (x) => x.no, render: (x) => x.no },
      { key: 'group', label: 'Group', sortValue: (x) => x.group, render: (x) => x.group },
      { key: 'name', label: 'Name', sortValue: (x) => x.name, render: (x) => x.name },
      { key: 'month', label: 'Month', sortValue: (x) => x.month, render: (x) => x.month },
      { key: 'mode', label: 'Mode', sortValue: (x) => modeLabel(x.mode), render: (x) => modeLabel(x.mode) },
      { key: 'in', label: 'Received', className: 'num', sortValue: (x) => x.received, render: (x) => (x.received ? inr(x.received) : '') },
      { key: 'out', label: 'Paid out', className: 'num', sortValue: (x) => x.paid, render: (x) => (x.paid ? inr(x.paid) : '') },
    ];
    out = {
      title: 'Day book',
      subtitle: `${groupLabel} · ${fmtDate(from)} to ${fmtDate(to)}`,
      body: (
        <>
          <DataTable rows={r.rows} columns={cols} rowKey={(x) => x.no} storageKey="report-daybook" noun={['entry', 'entries']} emptyText="No receipts or payouts in these dates." />
          {r.byMode.length > 0 && (
            <table className="mode-totals">
              <thead><tr><th>Mode</th><th className="num">Received</th><th className="num">Paid out</th></tr></thead>
              <tbody>{r.byMode.map((m) => <tr key={m.mode}><td>{modeLabel(m.mode)}</td><td className="num">{inr(m.received)}</td><td className="num">{inr(m.paid)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      ),
      totals: [['Received', inr(r.received)], ['Paid out', inr(r.paid)], ['Net', inr(r.net)]],
      csv: { file: `day-book-${from}-to-${to}.csv`, headers: ['Date', 'Type', 'No', 'Group', 'Name', 'Month', 'Mode', 'Received', 'Paid out'], rows: r.rows.map((x) => [x.date, x.kind, x.no, x.group, x.name, x.month, modeLabel(x.mode), x.received || '', x.paid || '']) },
    };
  } else if (report === 'summary') {
    filters = <>{groupSelect()}<label>Month<input type="month" value={yearMonth} onChange={(e) => setYearMonth(e.target.value)} /></label></>;
    const r = monthlySummary(d, yearMonth);
    const cols: Column<SummaryRow>[] = [
      { key: 'group', label: 'Group', sortValue: (x) => x.group, render: (x) => x.group },
      { key: 'month', label: 'Chit month', sortValue: (x) => x.month, render: (x) => `${x.month} (${x.label})` },
      { key: 'due', label: 'Due', className: 'num', sortValue: (x) => x.due, render: (x) => inr(x.due) },
      { key: 'collected', label: 'Collected', className: 'num', sortValue: (x) => x.collected, render: (x) => inr(x.collected) },
      { key: 'pending', label: 'Pending', className: 'num', sortValue: (x) => x.pending, render: (x) => inr(x.pending) },
      { key: 'pct', label: '% collected', className: 'num', sortValue: (x) => x.percent, render: (x) => <Progress pct={x.percent} /> },
    ];
    out = {
      title: 'Monthly collection summary',
      subtitle: `${groupLabel} · ${yearMonth}`,
      body: <DataTable rows={r.rows} columns={cols} rowKey={(x) => x.groupId} storageKey="report-summary" noun={['group', 'groups']} emptyText="No group is running in this month." />,
      totals: [['Due', inr(r.due)], ['Collected', inr(r.collected)], ['Pending', inr(r.pending)], ['Collected %', `${r.percent}%`]],
      csv: { file: `collection-summary-${yearMonth}.csv`, headers: ['Group', 'Chit month', 'Month', 'Due', 'Collected', 'Pending', '% collected'], rows: r.rows.map((x) => [x.group, x.month, x.label, x.due, x.collected, x.pending, x.percent]) },
    };
  } else if (report === 'ledger') {
    const g = all.find((x) => x.group.id === Number(groupId)) ?? all[0];
    filters = (
      <label>Group
        <Select
          variant="field"
          label="Group"
          icon={Layers}
          layout={all.length > 8 ? 'list' : 'chips'}
          options={all.map((x) => ({ value: String(x.group.id), label: x.group.name, icon: Layers }))}
          value={g ? String(g.group.id) : null}
          onChange={setGroupId}
        />
      </label>
    );
    if (g) {
      const r = groupLedger(g);
      const cols: Column<LedgerRow>[] = [
        { key: 'month', label: 'Month', sortValue: (x) => x.month, render: (x) => <>{x.month}{x.organiser ? ' · organiser' : ''}<div className="muted small">{x.label}</div></> },
        { key: 'plan', label: 'Planned collection', className: 'num', sortValue: (x) => x.planCollection, render: (x) => inr(x.planCollection) },
        { key: 'collected', label: 'Collected', className: 'num', sortValue: (x) => x.collected, render: (x) => inr(x.collected) },
        { key: 'planOut', label: 'Planned payout', className: 'num', sortValue: (x) => x.planPayout, render: (x) => inr(x.planPayout) },
        { key: 'paidOut', label: 'Paid out', className: 'num', sortValue: (x) => x.paidOut, render: (x) => inr(x.paidOut) },
        { key: 'payee', label: 'Paid to', sortValue: (x) => x.payee, render: (x) => x.payee || <span className="muted">—</span> },
        { key: 'planHeld', label: 'Planned held', className: 'num', sortValue: (x) => x.planHeld, render: (x) => inr(x.planHeld) },
        { key: 'held', label: 'Actually held', className: 'num', sortValue: (x) => x.actualHeld, render: (x) => <strong>{inr(x.actualHeld)}</strong> },
      ];
      out = {
        title: 'Group ledger',
        subtitle: `${g.group.name} · starts ${fmtDate(g.group.startDate)}`,
        body: <DataTable rows={r.rows} columns={cols} rowKey={(x) => x.month} storageKey="report-ledger" noun={['month', 'months']} rowClassName={(x) => (x.organiser ? 'organiser' : '')} />,
        totals: [['Collected', `${inr(r.collected)} of ${inr(r.planCollection)}`], ['Paid out', `${inr(r.paidOut)} of ${inr(r.planPayout)}`], ['Money held now', inr(r.held)]],
        csv: { file: `ledger-${g.group.name}.csv`, headers: ['Month', 'Calendar month', 'Organiser month', 'Planned collection', 'Collected', 'Planned payout', 'Paid out', 'Paid to', 'Planned held', 'Actually held'], rows: r.rows.map((x) => [x.month, x.label, x.organiser ? 'Yes' : '', x.planCollection, x.collected, x.planPayout, x.paidOut, x.payee, x.planHeld, x.actualHeld]) },
      };
    }
  } else if (report === 'statement') {
    filters = (
      <>
        <label>Member
          <Select
            variant="field"
            label="Member"
            icon={User}
            placeholder="Choose a contact…"
            layout="list"
            searchable
            options={contacts.map((c) => ({ value: c.id!, label: c.name, hint: c.phone }))}
            value={contactId === '' ? null : contactId}
            onChange={setContactId}
          />
        </label>
        <label>As of<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
      </>
    );
    const contact = contacts.find((c) => c.id === contactId);
    if (contact) {
      const s = memberStatement(all, contact.id!, asOf);
      const csvRows: CsvValue[][] = [];
      for (const g of s.groups) {
        for (const m of g.ledger.months) {
          const outs = g.payouts.filter((p) => p.month === m.month);
          if (!m.isDue && m.paid === 0 && outs.length === 0) continue;
          csvRows.push([g.group, g.ticketNo, m.month, m.dueDate, m.due, m.paid, m.balance, STATUS_LABEL[m.status], outs.reduce((a, p) => a + p.netPaid, 0) || '']);
        }
      }
      out = {
        title: 'Member statement',
        subtitle: `${contact.name}${contact.phone ? ` · ${contact.phone}` : ''} · as of ${fmtDate(asOf)}`,
        body: s.groups.length === 0 ? <div className="muted">{contact.name} is not a member of any group.</div> : (
          <>
            {s.groups.map((g) => (
              <div key={g.memberId} className="statement-group">
                <h3>{g.group} · ticket {g.ticketNo}</h3>
                <table>
                  <thead><tr><th>Month</th><th>Due date</th><th className="num">Due</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th><th className="num">Payout received</th></tr></thead>
                  <tbody>
                    {g.ledger.months.filter((m) => m.isDue || m.paid > 0 || g.payouts.some((p) => p.month === m.month)).map((m) => {
                      const outs = g.payouts.filter((p) => p.month === m.month);
                      return (
                        <tr key={m.month}>
                          <td>{m.month}</td>
                          <td>{fmtDate(m.dueDate)}</td>
                          <td className="num">{inr(m.due)}</td>
                          <td className="num">{inr(m.paid)}</td>
                          <td className="num">{m.balance ? <strong>{inr(m.balance)}</strong> : inr(0)}</td>
                          <td><StatusPill status={m.status} /></td>
                          <td className="num">{outs.length ? inr(outs.reduce((a, p) => a + p.netPaid, 0)) : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {g.payments.length > 0 && (
                  <div className="muted small statement-receipts">
                    Receipts: {g.payments.map((p) => `${p.receiptNo} (${fmtDate(p.paidOn)}, ${inr(p.amount + p.lateFee)}${p.mode === 'adjustment' ? ', from payout' : ''}${counts.payments.get(p.id!) ? `, 📎${counts.payments.get(p.id!)}` : ''})`).join(' · ')}
                  </div>
                )}
                {g.payments.filter((p) => counts.payments.get(p.id!)).map((p) => <AttachmentList key={`p${p.id}`} paymentId={p.id} title={`Files with receipt ${p.receiptNo}`} />)}
                {g.payouts.filter((p) => counts.payouts.get(p.id!)).map((p) => <AttachmentList key={`o${p.id}`} payoutId={p.id} title={`Files with payout ${p.voucherNo}`} />)}
              </div>
            ))}
          </>
        ),
        totals: [['Due so far', inr(s.dueSoFar)], ['Paid', inr(s.paid)], ['Outstanding', inr(s.outstanding)], ['Payouts received', inr(s.received)]],
        csv: { file: `statement-${contact.name}-${asOf}.csv`, headers: ['Group', 'Ticket', 'Month', 'Due date', 'Due', 'Paid', 'Balance', 'Status', 'Payout received'], rows: csvRows },
      };
    }
  } else if (report === 'payouts') {
    filters = (
      <>
        {groupSelect()}
        <label>Status
          <Select
            variant="field"
            label="Status"
            options={[
              { value: '', label: 'All' },
              { value: 'Paid', label: 'Paid', icon: CircleCheck },
              { value: 'Not paid', label: 'Not paid yet', icon: Clock },
            ]}
            value={payoutStatus}
            onChange={(v) => setPayoutStatus(v as typeof payoutStatus)}
          />
        </label>
      </>
    );
    const r = payoutsRegister(d);
    const rows = r.rows.filter((x) => !payoutStatus || x.status === payoutStatus);
    const cols: Column<RegisterRow>[] = [
      { key: 'group', label: 'Group', sortValue: (x) => x.group, render: (x) => x.group },
      { key: 'month', label: 'Month', sortValue: (x) => x.month, render: (x) => <>{x.month}<div className="muted small">{x.label}</div></> },
      { key: 'payee', label: 'Winner', sortValue: (x) => x.payee, render: (x) => <>{x.payee}{x.ticketNo !== null && <div className="muted small">ticket {x.ticketNo}</div>}</> },
      { key: 'gross', label: 'Gross', className: 'num', sortValue: (x) => x.gross || x.plan, render: (x) => (x.status === 'Paid' ? inr(x.gross) : <span className="muted">{inr(x.plan)} planned</span>) },
      { key: 'ded', label: 'Deductions', className: 'num', sortValue: (x) => x.deductions, render: (x) => (x.status === 'Paid' ? inr(x.deductions) : '') },
      { key: 'net', label: 'Net paid', className: 'num', sortValue: (x) => x.net, render: (x) => (x.status === 'Paid' ? <strong>{inr(x.net)}</strong> : '') },
      { key: 'date', label: 'Paid on', sortValue: (x) => x.paidOn, render: (x) => (x.status === 'Paid' ? <>{fmtDate(x.paidOn)}<div className="muted small">{x.voucherNo}</div></> : <span className="pill pill-neutral">Not paid</span>) },
      { key: 'note', label: 'Promissory note', sortValue: (x) => x.promissory, render: (x) => x.promissory },
    ];
    const paid = rows.filter((x) => x.status === 'Paid');
    out = {
      title: 'Payouts register',
      subtitle: groupLabel,
      body: <DataTable rows={rows} columns={cols} rowKey={(x) => `${x.groupId}-${x.month}-${x.voucherNo}`} storageKey="report-payouts" noun={['payout', 'payouts']} emptyText="No winners chosen yet." />,
      totals: [['Paid', String(paid.length)], ['Gross', inr(paid.reduce((a, x) => a + x.gross, 0))], ['Deductions', inr(paid.reduce((a, x) => a + x.deductions, 0))], ['Net paid', inr(paid.reduce((a, x) => a + x.net, 0))]],
      csv: { file: 'payouts-register.csv', headers: ['Group', 'Month', 'Calendar month', 'Winner', 'Ticket', 'Planned', 'Gross', 'Deductions', 'Net paid', 'Paid on', 'Voucher', 'Mode', 'Promissory note', 'Guarantor', 'Status'], rows: rows.map((x) => [x.group, x.month, x.label, x.payee, x.ticketNo ?? '', x.plan, x.gross || '', x.deductions || '', x.net || '', x.paidOn, x.voucherNo, x.mode ? modeLabel(x.mode) : '', x.promissory, x.guarantor, x.status]) },
    };
  }

  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Reports</h1>
          <div className="muted">Today, {fmtDate(today)}</div>
        </div>
        <HistoryButton module="collections,payouts" title="Collections and payouts" />
      </div>
      <div className="stats">
        <Stat label="Collected this month" value={inr(dash.collectedThisMonth)} note={monthDates(today.slice(0, 8) + '01', 1).label} />
        <Stat label="Pending dues" value={inr(dash.pendingDues)} note="Unpaid after the 10th" />
        <Stat label="Payouts due this month" value={inr(dash.payoutsDueAmount)} note={`${dash.payoutsDueCount} ${dash.payoutsDueCount === 1 ? 'group' : 'groups'} not paid yet`} />
        <Stat label="Active groups" value={String(dash.activeGroups)} note={`${all.length} in total`} />
      </div>

      <div className="report-tabs" role="tablist">
        {REPORTS.map((r) => (
          <button key={r.key} role="tab" aria-selected={report === r.key} className={`report-tab ${report === r.key ? 'active' : ''}`} onClick={() => setReport(r.key)}>{r.label}</button>
        ))}
      </div>

      <div className="card filter-bar">
        {filters}
        <div className="filter-actions">
          <button className="btn btn-utility" disabled={!out} onClick={() => printElement(printRef.current)}><Printer size={16} aria-hidden /> Print</button>
          <button className="btn btn-secondary" disabled={!out || out.csv.rows.length === 0} onClick={() => out && downloadXlsx(out.csv.file.replace(/.csv$/, '.xlsx'), out.title, out.csv.headers, out.csv.rows)}><Download size={16} aria-hidden /> Export Excel</button>
          <button className="btn btn-secondary" disabled={!out || out.csv.rows.length === 0} onClick={() => out && downloadCsv(out.csv.file, out.csv.headers, out.csv.rows)}><Download size={16} aria-hidden /> Export CSV</button>
        </div>
      </div>

      {all.length === 0 ? (
        <div className="card muted">No chit groups yet.</div>
      ) : !out ? (
        <div className="card muted">Choose a member to see their statement.</div>
      ) : (
        <div ref={printRef} className="report">
          <div className="report-head">
            <div>
              <h2>{out.title}</h2>
              <div className="muted">{out.subtitle}</div>
            </div>
            <div className="report-company"><img className="print-logo" src="./brand/nila-chit-icon.svg" alt="" width={40} height={40} /><span>{company.name || 'Nila Chit'}</span></div>
          </div>
          {out.body}
          <div className="report-totals">
            {out.totals.map(([k, v]) => <div key={k}><span className="muted">{k}</span><strong>{v}</strong></div>)}
          </div>
        </div>
      )}
    </>
  );
}

function Progress({ pct }: { pct: number }) {
  return (
    <span className="progress" title={`${pct}%`}>
      <span className="progress-bar"><span style={{ width: `${Math.min(100, pct)}%` }} /></span>
      {pct}%
    </span>
  );
}
