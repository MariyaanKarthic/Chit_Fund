import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, ChartColumn, CirclePlus, LayoutDashboard, Receipt, UserPlus, Wallet } from 'lucide-react';
import { db } from './db';
import { useGroupsData, type FullGroupData } from './data';
import { calendarMonth, chitMonthOn, memberDue, memberLedger, monthDates, monthStatus, sumBy, todayIso } from './engine/collections';
import { inr } from './engine/schedule';
import { HistoryFeed, useHistory } from './History';
import type { ReportKey } from './Reports';
import { penaltyRule } from './reports/reports';
import { Stat, StatusPill } from './ui';
import BillingAlertsBanner from './BillingAlertsBanner';

export interface DashboardNav {
  openGroup: (id: number) => void;
  collections: (groupId?: number) => void;
  reports: (report?: ReportKey) => void;
  addContact: () => void;
  newGroup: () => void;
  history: () => void;
}

const ym = (d: string) => d.slice(0, 7);
const monthName = (y: number, m: number, style: 'short' | 'long' = 'short') => new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: style, ...(style === 'long' ? { year: 'numeric' } : {}) });

/** What each running group looks like this month. */
function groupNow(d: FullGroupData, today: string) {
  const month = chitMonthOn(d.group.startDate, d.group.months, today);
  const running = month >= 1 && month <= d.group.months;
  const row = running ? d.rows[month - 1] : undefined;
  const due = row ? sumBy(d.members, (m) => memberDue(row, penaltyRule(d, m))) : 0;
  const collected = row ? sumBy(d.payments.filter((p) => p.month === month), (p) => p.amount) : 0;
  const payout = running ? d.payouts.find((p) => p.month === month) : undefined;
  return { month, running, row, due, collected, payout, dates: running ? monthDates(d.group.startDate, month) : undefined };
}

/** Group to open for "New payout": the first running group whose payout for this month is not recorded yet. */
export function payoutTarget(all: FullGroupData[], today: string): number | undefined {
  const due = all.find((d) => {
    const g = groupNow(d, today);
    return g.running && !g.payout;
  });
  return due?.group.id ?? all[0]?.group.id;
}

/** The opening page: the whole business at a glance. */
export default function Dashboard({ nav }: { nav: DashboardNav }) {
  const all = useGroupsData();
  const contactCount = useLiveQuery(() => db.contacts.count(), []) ?? 0;
  const activity = useHistory({ limit: 20 });
  const today = todayIso();

  if (!all) return null;

  const thisMonth = ym(today);
  const year = today.slice(0, 4);
  const now = all.map((d) => ({ d, ...groupNow(d, today) }));
  const running = now.filter((g) => g.running);
  const memberCount = sumBy(all, (d) => d.members.length);
  const realPayments = all.flatMap((d) => d.payments.filter((p) => p.mode !== 'adjustment'));
  const collectedThisMonth = sumBy(realPayments.filter((p) => ym(p.paidOn) === thisMonth), (p) => p.amount + p.lateFee);
  const paidOutThisMonth = sumBy(all.flatMap((d) => d.payouts.filter((p) => ym(p.paidOn) === thisMonth)), (p) => p.netPaid);
  const payoutsThisMonth = all.flatMap((d) => d.payouts.filter((p) => ym(p.paidOn) === thisMonth)).length;

  // Dues for the current month of each running group, and margin earned so far this year (plan).
  type Due = { d: FullGroupData; memberId: number; name: string; ticketNo: number; month: number; balance: number; status: ReturnType<typeof monthStatus> };
  const dues: Due[] = [];
  let margin = 0;
  for (const g of running) {
    for (const m of g.d.members) {
      const paid = sumBy(g.d.payments.filter((p) => p.memberId === m.id && p.month === g.month), (p) => p.amount);
      const due = memberDue(g.row!, penaltyRule(g.d, m));
      const balance = Math.max(0, due - paid);
      if (balance > 0) dues.push({ d: g.d, memberId: m.id, name: m.name, ticketNo: m.ticketNo, month: g.month, balance, status: monthStatus(due, paid, g.dates!.due, today) });
    }
    for (const r of g.d.rows.slice(0, g.month)) {
      const cm = calendarMonth(g.d.group.startDate, r.month);
      if (String(cm.year) === year) margin += r.collection - r.payout;
    }
  }
  dues.sort((a, b) => a.d.group.name.localeCompare(b.d.group.name) || a.ticketNo - b.ticketNo);
  const pendingThisMonth = sumBy(dues, (x) => x.balance);
  const lateCount = dues.filter((x) => x.status === 'late').length;
  const outstandingAll = sumBy(all, (d) => sumBy(d.members, (m) => memberLedger(d.rows, d.group.startDate, d.payments.filter((p) => p.memberId === m.id), today, penaltyRule(d, m)).outstanding));

  // Collected per calendar month, last 6 months.
  const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const trend = Array.from({ length: 6 }, (_, i) => {
    const dt = new Date(ty, tm - 1 - (5 - i), 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return { key, label: monthName(dt.getFullYear(), dt.getMonth() + 1), long: monthName(dt.getFullYear(), dt.getMonth() + 1, 'long'), value: sumBy(realPayments.filter((p) => ym(p.paidOn) === key), (p) => p.amount + p.lateFee) };
  });

  const payoutDue = running.find((g) => !g.payout);

  return (
    <>
      <div className="toolbar">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}><LayoutDashboard size={26} aria-hidden /> Dashboard</h1>
          <div className="muted">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
      </div>

      <BillingAlertsBanner />

      <div className="quick-actions" role="group" aria-label="Quick actions">
        <button type="button" className="qa-pill qa-primary" onClick={() => nav.collections()}><Wallet size={16} aria-hidden /> New receipt</button>
        <button type="button" className="qa-pill" onClick={() => (payoutDue ? nav.openGroup(payoutDue.d.group.id) : all[0] ? nav.openGroup(all[0].group.id) : nav.newGroup())}><Receipt size={16} aria-hidden /> New payout</button>
        <button type="button" className="qa-pill" onClick={nav.addContact}><UserPlus size={16} aria-hidden /> Add contact</button>
        <button type="button" className="qa-pill" onClick={nav.newGroup}><CirclePlus size={16} aria-hidden /> New group</button>
        <button type="button" className="qa-pill" onClick={() => nav.reports()}><ChartColumn size={16} aria-hidden /> Run report</button>
      </div>

      <div className="stats dash-stats">
        <Stat label="Active chit groups" value={String(running.length)} note={`${all.length} in total`} />
        <Stat label="Members" value={String(memberCount)} note={`${contactCount} contacts`} />
        <Stat label="Collected this month" value={inr(collectedThisMonth)} note={monthName(ty, tm, 'long')} />
        <Stat label="Pending dues this month" value={inr(pendingThisMonth)} note={`${dues.length} ${dues.length === 1 ? 'member' : 'members'}${lateCount ? ` · ${lateCount} late` : ''}`} />
        <Stat label="Paid out this month" value={inr(paidOutThisMonth)} note={`${payoutsThisMonth} ${payoutsThisMonth === 1 ? 'payout' : 'payouts'}`} />
        <Stat label={`Organiser margin ${year}`} value={inr(margin)} note="By the schedule, months so far" />
      </div>

      {all.length === 0 ? (
        <div className="card dash-empty">
          <h2>Welcome to Nila Chit</h2>
          <p className="muted">Start by adding your contacts and creating your first chit group. The dashboard fills in as you record payments.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={nav.newGroup}>New group</button>
            <button type="button" className="btn btn-utility" onClick={nav.addContact}>Add contact</button>
          </div>
        </div>
      ) : (
        <>
          <div className="dash-grid">
            <section className="card dash-card" aria-labelledby="dash-groups">
              <div className="dash-card-head">
                <h2 id="dash-groups">Groups this month</h2>
                <span className="muted small">{inr(outstandingAll)} unpaid in all</span>
              </div>
              <ul className="dash-groups">
                {now.map((g) => {
                  const pct = g.due ? Math.min(100, Math.round((g.collected / g.due) * 100)) : 0;
                  return (
                    <li key={g.d.group.id}>
                      <button type="button" className="dash-group" onClick={() => nav.openGroup(g.d.group.id)}>
                        <div className="dash-group-top">
                          <strong>{g.d.group.name}</strong>
                          <span className="muted small">
                            {g.running ? `Month ${g.month} of ${g.d.group.months}` : g.month < 1 ? `Starts ${monthDates(g.d.group.startDate, 1).label}` : 'Finished'}
                          </span>
                        </div>
                        {g.running ? (
                          <>
                            <div className="dash-bar" role="img" aria-label={`${pct}% collected`}><span style={{ width: `${pct}%` }} /></div>
                            <div className="dash-group-foot muted small">
                              <span>{inr(g.collected)} of {inr(g.due)} · {pct}%</span>
                              <span>{g.payout ? `Paid out ${g.payout.voucherNo}` : g.row?.isOrganiserMonth ? 'Organiser month' : `Payout ${inr(g.row?.payout ?? 0)} due ${g.dates ? g.dates.payout.slice(8, 10) : ''}th`}</span>
                            </div>
                          </>
                        ) : (
                          <div className="muted small">{g.d.members.length} members</div>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card dash-card" aria-labelledby="dash-trend">
              <div className="dash-card-head">
                <h2 id="dash-trend">Collected, last 6 months</h2>
                <button type="button" className="link small" onClick={() => nav.reports('daybook')}>Day book</button>
              </div>
              <TrendChart data={trend} />
            </section>
          </div>

          <div className="dash-grid">
            <section className="card dash-card" aria-labelledby="dash-activity">
              <div className="dash-card-head">
                <h2 id="dash-activity">Recent activity</h2>
                <button type="button" className="link small dash-link" onClick={nav.history}>History log <ArrowRight size={14} aria-hidden /></button>
              </div>
              {activity.loading ? <div className="muted hist-empty">Loading…</div> : <HistoryFeed entries={activity.entries} compact empty="No activity yet. Changes show here as they are made." />}
            </section>

            <section className="card dash-card" aria-labelledby="dash-dues">
              <div className="dash-card-head">
                <h2 id="dash-dues">Upcoming dues</h2>
                <button type="button" className="link small dash-link" onClick={() => nav.reports('dues')}>See all dues <ArrowRight size={14} aria-hidden /></button>
              </div>
              {dues.length === 0 ? (
                <div className="muted hist-empty">Everyone has paid for this month.</div>
              ) : (
                <table className="dash-dues">
                  <thead><tr><th>Member</th><th>Group</th><th className="num">Due</th><th>Status</th></tr></thead>
                  <tbody>
                    {dues.slice(0, 10).map((x) => (
                      <tr key={`${x.d.group.id}-${x.memberId}`} onClick={() => nav.collections(x.d.group.id)} title="Open Collections to record the payment">
                        <td><strong>{x.name}</strong><div className="muted small">Ticket {x.ticketNo}</div></td>
                        <td>{x.d.group.name}<div className="muted small">Month {x.month}</div></td>
                        <td className="num">{inr(x.balance)}</td>
                        <td><StatusPill status={x.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {dues.length > 10 && <div className="muted small" style={{ marginTop: 8 }}>and {dues.length - 10} more</div>}
            </section>
          </div>
        </>
      )}
    </>
  );
}

/** One series: bars for money collected per month, a tooltip on hover, the values as a table for screen readers. */
function TrendChart({ data }: { data: { key: string; label: string; long: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const nice = niceMax(max);
  const ticks = [0, nice / 2, nice];
  return (
    <div className="trend">
      <div className="trend-plot" onMouseLeave={() => setHover(null)}>
        <div className="trend-grid" aria-hidden>
          {ticks.slice().reverse().map((t) => (
            <div key={t} className="trend-tick"><span>{short(t)}</span></div>
          ))}
        </div>
        <div className="trend-bars">
          {data.map((d, i) => (
            <div key={d.key} className="trend-col" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${d.long}: ${inr(d.value)}`}>
              <div className="trend-bar" style={{ height: `${(d.value / nice) * 100}%` }} data-active={hover === i || undefined} />
              {hover === i && (
                <div className="trend-tip" role="tooltip">
                  <div className="muted small">{d.long}</div>
                  <strong>{inr(d.value)}</strong>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="trend-labels" aria-hidden>
        {data.map((d, i) => <span key={d.key} className={i === data.length - 1 ? 'current' : ''}>{d.label}</span>)}
      </div>
      <table className="sr-only">
        <caption>Money collected per month</caption>
        <tbody>{data.map((d) => <tr key={d.key}><th>{d.long}</th><td>{inr(d.value)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

const niceMax = (v: number) => {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
};
const short = (n: number) => (n >= 10000000 ? `₹${+(n / 10000000).toFixed(1)}Cr` : n >= 100000 ? `₹${+(n / 100000).toFixed(1)}L` : n >= 1000 ? `₹${+(n / 1000).toFixed(1)}K` : `₹${n}`);

