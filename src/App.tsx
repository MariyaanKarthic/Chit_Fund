import { useEffect, useRef, useState } from 'react';
import { askConfirm, showAlert } from './alerts';
import { Calendar, CalendarDays, Camera, Crown, Eye, FileText, HandCoins, History as HistoryIcon, IndianRupee, LayoutDashboard, Trophy, Upload, UserPlus, ChartColumn, CirclePlus, Layers, Menu, PanelLeftClose, Receipt, PanelLeftOpen, Pencil, Settings, Trash2, Users, Wallet, X, type LucideIcon } from 'lucide-react';
import Dashboard, { payoutTarget } from './Dashboard';
import OutboxBanner from './OutboxBanner';
import SyncButton from './SyncButton';
import MemberReceipts from './MemberReceipts';
import { HistoryButton, HistoryPage } from './History';
import { chitMonthOn } from './engine/collections';
import Avatar from './Avatar';
import ImageCropperModal from './ImageCropper';
import MemberView from './MemberView';
import { useLiveQuery } from 'dexie-react-hooks';
import { byManualOrder, db, type ChitGroup, type Contact, type Member } from './db';
import AddMembersDialog from './AddMembersDialog';
import ImportContacts from './ImportContacts';
import BackupPanel from './BackupPanel';
import SignaturePanel from './SignaturePanel';
import CountryCodeSelect from './CountryCodeSelect';
import { DEFAULT_COUNTRY_CODE, splitWhatsAppNumber } from './countryCodes';
import AccountPanel from './AccountPanel';
import { api } from './data/api';
import { useConnection } from './data/sync';
import { ConnectionBanner, LoginScreen, Notices, SetupScreen, StartingScreen } from './Auth';
import { Select, ToggleChip } from './Dropdown';
import { CHIT_TYPE_OPTIONS, MEMBER_STATUS_OPTIONS } from './options';
import ContactDialog, { formField } from './ContactDialog';
import DataTable, { type Column } from './DataTable';
import Modal from './Modal';
import CollectionsPage, { currentMonth } from './Collections';
import PayoutsSection from './Payouts';
import ReportsPage, { type ReportKey } from './Reports';
import { useCompany, useGroupsData, type FullGroupData } from './data';
import BillingAlertsBanner from './BillingAlertsBanner';
import { memberLedger, todayIso } from './engine/collections';
import { fmtDate, IconAction, IconActions, Stat, Switch } from './ui';
import { buildSchedule, inr, type ChitSettings, type ChitType, type SettlementStage } from './engine/schedule';

type View =
  | { page: 'dashboard' }
  | { page: 'history' }
  | { page: 'groups' }
  | { page: 'new' }
  | { page: 'group'; id: number }
  | { page: 'member'; memberId: number; groupId: number }
  | { page: 'contacts'; add?: boolean }
  | { page: 'collections'; groupId?: number; month?: number }
  | { page: 'receipts'; groupId: number; memberId: number; month?: number }
  | { page: 'reports'; report?: ReportKey; contactId?: number }
  | { page: 'settings' };

type NavKey = 'dashboard' | 'groups' | 'new' | 'contacts' | 'collections' | 'reports' | 'history' | 'settings';
const NAV: { key: NavKey; label: string; icon: LucideIcon }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'groups', label: 'Chit groups', icon: Layers },
  { key: 'new', label: 'New group', icon: CirclePlus },
  { key: 'contacts', label: 'Contacts', icon: Users },
  { key: 'collections', label: 'Collections', icon: Wallet },
  { key: 'reports', label: 'Reports', icon: ChartColumn },
  { key: 'history', label: 'History log', icon: HistoryIcon },
  { key: 'settings', label: 'Settings', icon: Settings },
];

/** Phone-width screen (same breakpoint as the CSS): the menu becomes a slide-in drawer. */
const MOBILE_QUERY = '(max-width: 743px)';
function useIsMobile() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}

/** Collapsed or not, remembered on this computer. Narrow windows start collapsed. */
function useSidebarCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('sidebar-collapsed');
      if (saved !== null) return saved === '1';
    } catch {
      /* storage unavailable */
    }
    return window.innerWidth < 1024;
  });
  const set = (v: boolean) => {
    setCollapsed(v);
    try {
      localStorage.setItem('sidebar-collapsed', v ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  return [collapsed, set];
}

/** Login gate: first-time setup, log in, then the app (with the "not connected" banner when needed). */
export default function App() {
  const conn = useConnection();
  if (conn === 'starting') return <StartingScreen />;
  if (conn === 'setup') return <SetupScreen />;
  if (conn === 'login')
    return (
      <>
        <OutboxBanner />
        <LoginScreen />
      </>
    );
  return (
    <>
      <ConnectionBanner state={conn} />
      <OutboxBanner />
      <Notices />
      <Workspace />
    </>
  );
}

function Workspace() {
  const [view, setView] = useState<View>({ page: 'dashboard' });
  const [desktopCollapsed, setCollapsed] = useSidebarCollapsed();
  const mobile = useIsMobile();
  const [menuOpen, setMenuOpenState] = useState(false);
  const setMenuOpen = (v: boolean) => {
    setMenuOpenState(v);
    document.body.style.overflow = v ? 'hidden' : '';
  };
  // Phones: the menu is a drawer, always shown full width; the desktop collapse setting does not apply.
  const collapsed = !mobile && desktopCollapsed;
  const activeNav: NavKey = view.page === 'group' || view.page === 'member' ? 'groups' : view.page === 'receipts' ? 'collections' : view.page;
  const Toggle = mobile ? X : collapsed ? PanelLeftOpen : PanelLeftClose;
  const activeLabel = NAV.find((n) => n.key === activeNav)?.label ?? '';
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  useEffect(() => {
    if (!mobile && menuOpen) setMenuOpen(false);
  }, [mobile]);
  return (
    <div className={`layout ${collapsed ? 'collapsed' : ''}`}>
      <header className="mobile-bar">
        <button type="button" className="mobile-menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="main-menu">
          <Menu size={22} strokeWidth={1.75} aria-hidden />
        </button>
        <img className="mobile-bar-logo" src="./brand/nila-chit-icon.svg" alt="Nila Chit" width={28} height={28} />
        <span className="mobile-bar-title">{activeLabel}</span>
        <SyncButton variant="bar" />
      </header>
      <div className={`drawer-backdrop ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden />
      <aside id="main-menu" className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Main menu">
        <div className="sidebar-top">
          <div className="brand" title="Nila Chit">
            {collapsed ? (
              <img className="brand-icon" src="./brand/nila-chit-icon.svg" alt="Nila Chit" width={32} height={32} />
            ) : (
              <img className="brand-logo" src="./brand/nila-chit-horizontal.svg" alt="Nila Chit" height={40} />
            )}
          </div>
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => (mobile ? setMenuOpen(false) : setCollapsed(!collapsed))}
            aria-label={mobile ? 'Close menu' : collapsed ? 'Expand menu' : 'Collapse menu'}
            aria-expanded={mobile ? menuOpen : !collapsed}
            title={mobile ? 'Close menu' : collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            <Toggle size={20} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
        <nav className="nav">
          {NAV.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className={`nav-item ${activeNav === key ? 'active' : ''}`}
              aria-current={activeNav === key ? 'page' : undefined}
              aria-label={collapsed ? label : undefined}
              title={collapsed ? label : undefined}
              onClick={() => {
                setView({ page: key } as View);
                setMenuOpen(false);
                window.scrollTo(0, 0);
              }}
            >
              <Icon size={20} strokeWidth={1.75} aria-hidden />
              <span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>
        {!mobile && (
          <div className="sidebar-foot">
            <SyncButton variant="side" />
          </div>
        )}
      </aside>
      <main className="main">
        {view.page === 'dashboard' && (
          <Dashboard
            nav={{
              openGroup: (id) => setView({ page: 'group', id }),
              collections: (groupId) => setView({ page: 'collections', groupId }),
              reports: (report) => setView({ page: 'reports', report }),
              addContact: () => setView({ page: 'contacts', add: true }),
              newGroup: () => setView({ page: 'new' }),
              history: () => setView({ page: 'history' }),
            }}
          />
        )}
        {view.page === 'history' && <HistoryPage />}
        {view.page === 'groups' && <GroupList onOpen={(id) => setView({ page: 'group', id })} onNew={() => setView({ page: 'new' })} />}
        {view.page === 'new' && <NewGroup onCreated={(id) => setView({ page: 'group', id })} />}
        {view.page === 'group' && (
          <GroupDetail
            id={view.id}
            onBack={() => setView({ page: 'groups' })}
            onCollections={(groupId) => setView({ page: 'collections', groupId })}
            onStatement={(contactId) => setView({ page: 'reports', report: 'statement', contactId })}
            onViewMember={(memberId) => setView({ page: 'member', memberId, groupId: view.id })}
          />
        )}
        {view.page === 'member' && (
          <MemberView
            memberId={view.memberId}
            groupId={view.groupId}
            onBack={() => setView({ page: 'group', id: view.groupId })}
            onCollections={(groupId) => setView({ page: 'collections', groupId })}
          />
        )}
        {view.page === 'contacts' && <ContactsPage key={view.add ? 'add' : 'list'} startAdding={view.add} />}
        {view.page === 'collections' && (
          <CollectionsPage
            key={`${view.groupId ?? 'all'}-${view.month ?? ''}`}
            initialGroupId={view.groupId}
            initialMonth={view.month}
            onOpenReceipts={(groupId, memberId, month) => setView({ page: 'receipts', groupId, memberId, month })}
          />
        )}
        {view.page === 'receipts' && (
          <MemberReceipts
            key={`${view.groupId}-${view.memberId}`}
            groupId={view.groupId}
            memberId={view.memberId}
            month={view.month}
            onBack={(month) => setView({ page: 'collections', groupId: view.groupId, month: month ?? view.month })}
          />
        )}
        {view.page === 'reports' && <ReportsPage key={`${view.report}-${view.contactId}`} initialReport={view.report} initialContactId={view.contactId} />}
        {view.page === 'settings' && <SettingsPage />}
      </main>
      {mobile && <BottomNav view={view} go={(v) => { setView(v); window.scrollTo(0, 0); }} />}
    </div>
  );
}

/** Phones: the Dashboard's quick actions as a bar fixed at the bottom of every page. */
function BottomNav({ view, go }: { view: View; go: (v: View) => void }) {
  const all = useGroupsData();
  const items: { key: string; label: string; icon: LucideIcon; primary?: boolean; active: boolean; onClick: () => void }[] = [
    { key: 'receipt', label: 'Receipt', icon: Wallet, primary: true, active: view.page === 'collections' || view.page === 'receipts', onClick: () => go({ page: 'collections' }) },
    {
      key: 'payout',
      label: 'Payout',
      icon: Receipt,
      active: view.page === 'group',
      onClick: () => {
        const id = all ? payoutTarget(all, todayIso()) : undefined;
        if (id === undefined) return go({ page: 'new' });
        lastGroupTab.set(id, 'payouts'); // open the group on its Payouts tab
        go({ page: 'group', id });
      },
    },
    { key: 'contact', label: 'Contact', icon: UserPlus, active: view.page === 'contacts', onClick: () => go({ page: 'contacts', add: true }) },
    { key: 'group', label: 'Group', icon: CirclePlus, active: view.page === 'new', onClick: () => go({ page: 'new' }) },
    { key: 'report', label: 'Report', icon: ChartColumn, active: view.page === 'reports', onClick: () => go({ page: 'reports' }) },
  ];
  return (
    <nav className="bottom-nav" aria-label="Quick actions">
      {items.map(({ key, label, icon: Icon, primary, active, onClick }) => (
        <button key={key} type="button" className={`bottom-nav-item${primary ? ' primary' : ''}${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}>
          <span className="bottom-nav-icon"><Icon size={22} strokeWidth={1.75} aria-hidden /></span>
          <span className="bottom-nav-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}

function GroupList({ onOpen, onNew }: { onOpen: (id: number) => void; onNew: () => void }) {
  const groups = useLiveQuery(() => db.groups.orderBy('createdAt').reverse().toArray(), []);
  const memberRows = useLiveQuery(() => db.members.toArray(), []) ?? [];
  const today = todayIso();
  const monthOf = (g: ChitGroup) => chitMonthOn(g.startDate, g.settings.months, today);
  const running = (groups ?? []).filter((g) => monthOf(g) >= 1 && monthOf(g) <= g.settings.months).length;
  const upcoming = (groups ?? []).filter((g) => monthOf(g) < 1).length;
  const finished = (groups ?? []).filter((g) => monthOf(g) > g.settings.months).length;
  const seats = (groups ?? []).reduce((a, g) => a + g.settings.members, 0);
  const filled = memberRows.filter((m) => (groups ?? []).some((g) => g.id === m.groupId)).length;
  const value = (groups ?? []).reduce((a, g) => a + g.chitValue, 0);
  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Chit groups</h1>
          <div className="muted">All chit groups on the office PC.</div>
        </div>
        <div className="toolbar-actions">
          <HistoryButton module="groups,members" title="Chit groups" />
          <button className="btn btn-primary" onClick={onNew}>New group</button>
        </div>
      </div>
      {groups && groups.length > 0 && (
        <div className="stats">
          <Stat label="Groups" value={String(groups.length)} note={`${running} running · ${upcoming} starting later · ${finished} finished`} />
          <Stat label="Total chit value" value={inr(value)} />
          <Stat label="Seats filled" value={`${filled} of ${seats}`} note={seats ? `${Math.round((filled / seats) * 100)}% full` : undefined} />
          <Stat label="Open seats" value={String(Math.max(0, seats - filled))} />
        </div>
      )}
      {groups?.length === 0 && <div className="card muted">No chit groups yet. Create your first group to see its monthly schedule.</div>}
      <div className="cards">
        {groups?.map((g) => (
          <button key={g.id} className="card group-card" onClick={() => onOpen(g.id!)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>{g.name}</h2>
              <TypePill type={g.settings.type} />
            </div>
            <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <IndianRupee size={14} aria-hidden />
                {g.chitValue.toLocaleString('en-IN')}
              </span>
              <span>·</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Users size={14} aria-hidden />
                {g.settings.members} members
              </span>
              <span>·</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Calendar size={14} aria-hidden />
                {g.settings.months} months
              </span>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

export function TypePill({ type }: { type: ChitType }) {
  return <span className={`pill pill-${type}`}>{type === 'bid' ? 'Bid amount chit' : 'Fixed amount chit'}</span>;
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

function NewGroup({ onCreated }: { onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<ChitType>('bid');
  const [chitValue, setChitValue] = useState('200000');
  const [members, setMembers] = useState('20');
  const [months, setMonths] = useState('20');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [organiserOn, setOrganiserOn] = useState(false);
  const [organiserMonth, setOrganiserMonth] = useState('1');
  const [startPayment, setStartPayment] = useState('6400');
  const [paymentStep, setPaymentStep] = useState('200');
  const [fixedPayment, setFixedPayment] = useState('13500');
  const [penaltyPerMonth, setPenaltyPerMonth] = useState('0');
  const [stages, setStages] = useState<SettlementStage[]>([
    { fromMonth: 1, toMonth: 10, amount: 300000, step: 0 },
    { fromMonth: 11, toMonth: 25, amount: 320000, step: 5000 },
  ]);

  const settings: ChitSettings = {
    type,
    members: num(members),
    months: num(months),
    organiserMonth: organiserOn ? num(organiserMonth) : null,
    ...(type === 'bid'
      ? { startPayment: num(startPayment), paymentStep: num(paymentStep), organiserPayment: num(chitValue) / num(members) }
      : { fixedPayment: num(fixedPayment), stages, penaltyPerMonth: Math.max(0, num(penaltyPerMonth) || 0) }),
  };

  let preview: ReturnType<typeof buildSchedule> | null = null;
  let error = '';
  try {
    preview = buildSchedule(settings);
  } catch (e) {
    error = (e as Error).message;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!preview || !name.trim()) return;
    const saved = await api.put('groups', { name: name.trim(), chitValue: num(chitValue), startDate, settings, lateFeePerWeek: 0, createdAt: Date.now() });
    onCreated(saved.id);
  }

  const setStage = (i: number, key: keyof SettlementStage, v: string) =>
    setStages(stages.map((s, j) => (j === i ? { ...s, [key]: num(v) } : s)));

  return (
    <form onSubmit={save}>
      <h1>New chit group</h1>
      <p className="muted">Every value can be edited. The schedule below updates as you type.</p>
      <div className="row">
        <label>Group name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Nila 2L-20" required /></label>
        <label>Chit type
          <Select variant="field" label="Chit type" options={CHIT_TYPE_OPTIONS} value={type} onChange={setType} />
        </label>
        <label>Chit value (₹)<input inputMode="numeric" value={chitValue} onChange={(e) => setChitValue(e.target.value)} /></label>
        <label>Start date<input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
      </div>
      <div className="row">
        <label>Members<input inputMode="numeric" value={members} onChange={(e) => setMembers(e.target.value)} /></label>
        <label>Months<input inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></label>
      </div>
      <OrganiserMonthField
        on={organiserOn}
        month={organiserMonth}
        months={Number.isFinite(num(months)) && num(months) > 0 ? num(months) : 0}
        onToggle={setOrganiserOn}
        onMonth={setOrganiserMonth}
      />
      {type === 'bid' ? (
        <div className="row">
          <label>First month payment (₹)<input inputMode="numeric" value={startPayment} onChange={(e) => setStartPayment(e.target.value)} /></label>
          <label>Increase each month (₹)<input inputMode="numeric" value={paymentStep} onChange={(e) => setPaymentStep(e.target.value)} /></label>
        </div>
      ) : (
        <>
          <div className="row">
            <label>Monthly payment (₹)<input inputMode="numeric" value={fixedPayment} onChange={(e) => setFixedPayment(e.target.value)} /></label>
            <label>Prized member surcharge (₹ per month)<input inputMode="numeric" value={penaltyPerMonth} onChange={(e) => setPenaltyPerMonth(e.target.value)} /></label>
          </div>
          <p className="field-note" style={{ marginTop: -4 }}>Prized member surcharge: once a member takes the payout (becomes a prized member), they pay this extra amount every month after that month, to the last month. 0 = none.</p>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Settlement stages</div>
          {stages.map((s, i) => (
            <div className="stage" key={i}>
              <label>From month<input inputMode="numeric" value={s.fromMonth} onChange={(e) => setStage(i, 'fromMonth', e.target.value)} /></label>
              <label>To month<input inputMode="numeric" value={s.toMonth} onChange={(e) => setStage(i, 'toMonth', e.target.value)} /></label>
              <label>Settlement (₹)<input inputMode="numeric" value={s.amount} onChange={(e) => setStage(i, 'amount', e.target.value)} /></label>
              <label>Increase each month (₹)<input inputMode="numeric" value={s.step} onChange={(e) => setStage(i, 'step', e.target.value)} /></label>
              <button type="button" className="btn btn-utility" onClick={() => setStages(stages.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-utility"
            onClick={() => {
              const last = stages[stages.length - 1];
              const from = last ? last.toMonth + 1 : 1;
              setStages([...stages, { fromMonth: from, toMonth: num(months), amount: last?.amount ?? 0, step: 0 }]);
            }}
          >
            Add stage
          </button>
        </>
      )}
      {error && <div className="error">{error}</div>}
      <div style={{ margin: '24px 0' }}>
        <button className="btn btn-primary" type="submit" disabled={!preview || !name.trim()}>Create group</button>
      </div>
      {preview && <ScheduleView summary={preview} />}
    </form>
  );
}

type GroupTab = 'members' | 'payouts' | 'schedule';
const GROUP_TABS: { key: GroupTab; label: string; icon: LucideIcon }[] = [
  { key: 'members', label: 'Members', icon: Users },
  { key: 'payouts', label: 'Payouts', icon: HandCoins },
  { key: 'schedule', label: 'Schedule', icon: CalendarDays },
];

/** The tab last open on each group page, kept while the app is open (back to Members after a restart). */
const lastGroupTab = new Map<number, GroupTab>();

/** Members / Payouts / Schedule switch on the group page, so only one section shows at a time. */
function GroupTabs({ tab, onChange, counts }: { tab: GroupTab; onChange: (t: GroupTab) => void; counts: Record<GroupTab, string> }) {
  const move = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!n) return;
    e.preventDefault();
    const next = GROUP_TABS[(i + n + GROUP_TABS.length) % GROUP_TABS.length].key;
    onChange(next);
    document.getElementById(`group-tab-${next}`)?.focus();
  };
  return (
    <div className="group-tabs" role="tablist" aria-label="Group sections">
      {GROUP_TABS.map(({ key, label, icon: Icon }, i) => (
        <button
          key={key}
          id={`group-tab-${key}`}
          type="button"
          role="tab"
          aria-selected={tab === key}
          aria-controls={`group-panel-${key}`}
          tabIndex={tab === key ? 0 : -1}
          className={`group-tab ${tab === key ? 'active' : ''}`}
          onClick={() => onChange(key)}
          onKeyDown={(e) => move(e, i)}
        >
          <Icon size={17} strokeWidth={1.9} aria-hidden />
          <span>{label}</span>
          <span className="group-tab-count">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}

function GroupDetail({ id, onBack, onCollections, onStatement, onViewMember }: { id: number; onBack?: () => void; onCollections: (groupId: number) => void; onStatement: (contactId: number) => void; onViewMember: (memberId: number) => void }) {
  const group = useLiveQuery(() => db.groups.get(id), [id]) as ChitGroup | undefined;
  const members = useLiveQuery(() => db.members.where('groupId').equals(id).toArray().then((ms) => ms.sort(byManualOrder)), [id]);
  const data = useGroupsData(id)?.[0];
  const [editing, setEditing] = useState(false);
  const [tab, setTabState] = useState<GroupTab>(() => lastGroupTab.get(id) ?? 'members');
  const setTab = (t: GroupTab) => {
    setTabState(t);
    lastGroupTab.set(id, t);
  };
  if (!group || !members) return null;
  const summary = buildSchedule(group.settings);
  const winners = new Map(members.filter((m) => m.wonMonth !== null).map((m) => [m.wonMonth!, m]));
  const today = todayIso();
  const balances = new Map(
    data ? members.map((m) => [m.id!, memberLedger(data.rows, group.startDate, data.payments.filter((p) => p.memberId === m.id), today, { wonMonth: m.wonMonth, penaltyPerMonth: group.settings.penaltyPerMonth }).outstanding]) : [],
  );
  const owed = [...balances.values()].reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="toolbar">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0 }}>{group.name}</h1>
            <TypePill type={group.settings.type} />
          </div>
          <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <IndianRupee size={15} aria-hidden />
              {group.chitValue.toLocaleString('en-IN')}
            </span>
            <span>·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Users size={15} aria-hidden />
              {group.settings.members} members
            </span>
            <span>·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Calendar size={15} aria-hidden />
              {group.settings.months} months · starts {fmtDate(group.startDate)}
            </span>
            {data && (
              <>
                <span>·</span>
                <span>now in month {currentMonth(data, today)}</span>
              </>
            )}
            {owed > 0 && (
              <>
                <span>·</span>
                <strong>{inr(owed)} unpaid</strong>
              </>
            )}
          </div>
        </div>
        <div className="toolbar-actions">
          <HistoryButton module="groups,members,collections,payouts" title="Groups, members, collections and payouts" />
          <button className="btn btn-secondary" onClick={() => setEditing(true)}>Edit group</button>
          <button className="btn btn-primary" onClick={() => onCollections(group.id!)}>Collections</button>
        </div>
      </div>
      <GroupTabs
        tab={tab}
        onChange={setTab}
        counts={{
          members: `${members.length}/${group.settings.members}`,
          payouts: `${data?.payouts.length ?? 0}/${group.settings.months}`,
          schedule: `${group.settings.months}`,
        }}
      />
      <div role="tabpanel" id={`group-panel-${tab}`} aria-labelledby={`group-tab-${tab}`} className="group-panel">
        {tab === 'members' && <MembersSection group={group} members={members} balances={balances} onStatement={onStatement} onViewMember={onViewMember} />}
        {tab === 'payouts' && (data ? <PayoutsSection data={data} /> : <div className="card muted">Payouts appear once the group's schedule is valid.</div>)}
        {tab === 'schedule' && <ScheduleView summary={summary} winners={winners} penaltyPerMonth={group.settings.penaltyPerMonth ?? 0} />}
      </div>
      {editing && <EditGroupDialog group={group} members={members} data={data} onClose={() => setEditing(false)} onDeleted={() => { setEditing(false); onBack?.(); }} />}
    </>
  );
}

const NO_ORGANISER = 'none';

/** "Organiser settlement month" switch; when on, the month the organiser takes the collection. */
function OrganiserMonthField({ on, month, months, onToggle, onMonth, disabledMonths = [], hints = {} }: { on: boolean; month: string; months: number; onToggle: (on: boolean) => void; onMonth: (m: string) => void; disabledMonths?: number[]; hints?: Record<string, string> }) {
  const options = Array.from({ length: Math.max(0, months) }, (_, i) => i + 1).map((m) => ({ value: String(m), label: `Month ${m}`, hint: hints[String(m)], disabled: disabledMonths.includes(m) }));
  return (
    <div className={`org-field ${on ? 'on' : ''}`}>
      <div className="org-field-row">
        <Switch checked={on} onChange={onToggle} label="Organiser settlement month" />
        <span className="muted small">{on ? 'The organiser takes the full collection in this month.' : 'Off: every month goes to a member.'}</span>
      </div>
      {on && (
        <label className="org-field-month">Settlement month
          <Select variant="field" label="Organiser settlement month" layout="list" options={options} value={month} onChange={(v: string) => onMonth(v)} />
        </label>
      )}
    </div>
  );
}

/** Name, start date, organiser settlement month and prized surcharge. */
function EditGroupDialog({ group, members, data, onClose, onDeleted }: { group: ChitGroup; members: Member[]; data?: FullGroupData; onClose: () => void; onDeleted?: () => void }) {
  async function deleteGroup() {
    const receipts = data?.payments.length ?? 0;
    const payouts = data?.payouts.length ?? 0;
    if (receipts + payouts > 0) {
      await showAlert({ title: `${group.name} can't be deleted`, message: `It has ${receipts} receipt(s) and ${payouts} payout(s) recorded. They are kept as money records; cancel them first if the group was made by mistake.` });
      return;
    }
    if (!(await askConfirm({ title: `Delete ${group.name}?`, message: <>The group and its <strong>{members.length}</strong> member{members.length === 1 ? '' : 's'} are removed. The people stay in Contacts.</>, note: 'This cannot be undone.', confirmLabel: 'Delete group', tone: 'danger' }))) return;
    await api.deleteGroup(group.id!);
    onDeleted?.();
  }
  const initialOrg = group.settings.organiserMonth === null ? NO_ORGANISER : String(group.settings.organiserMonth);
  const initial = { name: group.name, startDate: group.startDate, organiser: initialOrg, penalty: String(group.settings.penaltyPerMonth ?? 0) };
  const [f, setF] = useState(initial);
  const dirty = f.name !== initial.name || f.startDate !== initial.startDate || f.organiser !== initial.organiser || f.penalty !== initial.penalty;
  const penaltyValue = Math.max(0, Number(f.penalty) || 0);
  const penaltyChanged = penaltyValue !== (group.settings.penaltyPerMonth ?? 0);

  // Organiser month: "none" lets a member win that month like any other.
  const newOrgMonth = f.organiser === NO_ORGANISER ? null : Number(f.organiser);
  const orgChanged = f.organiser !== initialOrg;
  const oldOrg = group.settings.organiserMonth;
  const payoutFor = (month: number | null) => (month === null ? undefined : data?.payouts.find((p) => p.month === month));
  const before = buildSchedule(group.settings);
  // Keep amounts (default): every month keeps its payment and payout; only who takes the month changes.
  const [keepAmounts, setKeepAmounts] = useState(true);
  const newSettings: ChitSettings = keepAmounts
    ? { ...group.settings, organiserMonth: newOrgMonth, overrides: Object.fromEntries(before.rows.map((r) => [r.month, { payment: r.paymentPerMember, payout: r.payout }])) }
    : { ...group.settings, organiserMonth: newOrgMonth };
  let after: ReturnType<typeof buildSchedule> | null = null;
  try {
    after = buildSchedule(newSettings);
  } catch {
    after = null;
  }
  const changedRows = orgChanged && after ? after.rows.filter((r, i) => r.paymentPerMember !== before.rows[i].paymentPerMember || r.payout !== before.rows[i].payout) : [];
  const paidInChanged = orgChanged && data ? data.payments.filter((p) => changedRows.some((r) => r.month === p.month)).length : 0;
  const blockers: string[] = [];
  if (orgChanged) {
    const oldPaid = payoutFor(oldOrg);
    if (oldPaid) blockers.push(`The organiser's payout for month ${oldOrg} is already recorded (${oldPaid.voucherNo}).`);
    if (newOrgMonth !== null) {
      const winner = members.find((m) => m.wonMonth === newOrgMonth);
      if (winner) blockers.push(`${winner.name} already won month ${newOrgMonth}.`);
      if (payoutFor(newOrgMonth)) blockers.push(`A payout for month ${newOrgMonth} is already recorded.`);
    }
    if (!after) blockers.push('The schedule could not be worked out with this organiser month.');
  }

  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard changes?', message: 'The changes you made to this group will be lost.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || !f.startDate || blockers.length > 0) return;
    if (
      orgChanged &&
      !(await askConfirm({
        title: newOrgMonth === null ? 'Remove the organiser month?' : `Make month ${newOrgMonth} the organiser month?`,
        message:
          (newOrgMonth === null ? `Month ${oldOrg} becomes a normal month that a member can win. ` : '') +
          (changedRows.length === 0 ? 'Every month keeps its payment and payout.' : `The amounts are worked out again, so ${changedRows.length} ${changedRows.length === 1 ? 'month changes' : 'months change'}.`),
        note: paidInChanged > 0 ? `${paidInChanged} receipt(s) already recorded in those months stay as they are; balances follow the new amounts.` : undefined,
        confirmLabel: 'Change schedule',
      }))
    )
      return;
    await api.update('groups', group.id!, {
      name: f.name.trim(),
      startDate: f.startDate,
      ...(orgChanged || penaltyChanged ? { settings: { ...(orgChanged ? newSettings : group.settings), penaltyPerMonth: penaltyValue } } : {}),
    });
    onClose();
  }
  const orgOptions: { value: string; label: string; hint?: string; disabled?: boolean }[] = [
    { value: NO_ORGANISER, label: 'No organiser month', hint: 'every month goes to a member' },
    ...before.rows.map((r) => {
      const winner = members.find((m) => m.wonMonth === r.month);
      return { value: String(r.month), label: `Month ${r.month}`, hint: winner ? `won by ${winner.name}` : undefined, disabled: !!winner && String(r.month) !== initialOrg };
    }),
  ];
  // When the switch is turned on: the group's own organiser month, else the first month nobody has won.
  const firstFreeMonth = initialOrg !== NO_ORGANISER ? initialOrg : orgOptions.find((o) => o.value !== NO_ORGANISER && !o.disabled)?.value ?? '1';
  return (
    <Modal title="Edit group" onRequestClose={requestClose}>
      <form onSubmit={save}>
        <div className="modal-grid">
          <label className="span-2">Group name<input value={f.name} required onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Start date<input type="date" value={f.startDate} required onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
          {group.settings.type === 'fixed' && (
            <label className="span-2">Prized member surcharge (₹ per month)
              <input inputMode="numeric" value={f.penalty} onChange={(e) => setF({ ...f, penalty: e.target.value })} />
              <span className="field-note" style={{ padding: 0 }}>Extra amount a prized member (one who has taken the payout) pays every month after that month, to the last month. 0 = none.</span>
            </label>
          )}
          <div className="span-2">
            <OrganiserMonthField
              on={f.organiser !== NO_ORGANISER}
              month={f.organiser === NO_ORGANISER ? firstFreeMonth : f.organiser}
              months={group.settings.months}
              disabledMonths={orgOptions.filter((o) => o.disabled).map((o) => Number(o.value))}
              hints={Object.fromEntries(orgOptions.filter((o) => o.hint && o.value !== NO_ORGANISER).map((o) => [o.value, o.hint!]))}
              onToggle={(on) => setF({ ...f, organiser: on ? firstFreeMonth : NO_ORGANISER })}
              onMonth={(m) => setF({ ...f, organiser: m })}
            />
          </div>
        </div>
        {f.startDate !== initial.startDate && <div className="warn">Changing the start date moves every month's due date. Payments already recorded stay on their months.</div>}
        {orgChanged && blockers.length > 0 && <div className="error">{blockers.map((b) => <div key={b}>{b}</div>)}</div>}
        {orgChanged && blockers.length === 0 && after && (
          <div className="org-preview">
            <div className="org-preview-head">
              <strong>{newOrgMonth === null ? `Month ${oldOrg} goes to a member` : `Organiser takes month ${newOrgMonth}`}</strong>
              {changedRows.length > 0 && <span className="muted small">Each member pays in total {inr(before.totalPaidPerMember)} → <strong>{inr(after.totalPaidPerMember)}</strong></span>}
            </div>
            <div className="org-choice" role="radiogroup" aria-label="Amounts">
              <label><input type="radio" name="org-amounts" checked={keepAmounts} onChange={() => setKeepAmounts(true)} /> Keep every month's amounts as they are <span className="muted small">(recommended: only who takes the month changes)</span></label>
              <label><input type="radio" name="org-amounts" checked={!keepAmounts} onChange={() => setKeepAmounts(false)} /> Work the amounts out again from the bid settings</label>
            </div>
            {changedRows.length === 0 && <div className="muted small">No amounts change. Choose the winner of month {oldOrg ?? newOrgMonth} in the Members table after saving.</div>}
            {changedRows.length > 0 && (
            <table className="org-preview-table">
              <thead><tr><th>Month</th><th className="num">Each pays</th><th className="num">Payout</th></tr></thead>
              <tbody>
                {changedRows.slice(0, 6).map((r) => {
                  const b = before.rows[r.month - 1];
                  return (
                    <tr key={r.month}>
                      <td>{r.month}{r.isOrganiserMonth ? ' · organiser' : ''}</td>
                      <td className="num">{inr(b.paymentPerMember)} → <strong>{inr(r.paymentPerMember)}</strong></td>
                      <td className="num">{inr(b.payout)} → <strong>{inr(r.payout)}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            )}
            {changedRows.length > 6 && <div className="muted small">and {changedRows.length - 6} more months change. See the Schedule tab after saving.</div>}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-utility btn-danger-ghost edit-pay-cancel" onClick={deleteGroup}><Trash2 size={15} aria-hidden /> Delete group</button>
          <span className="modal-total" />
          <button type="button" className="btn btn-utility" onClick={requestClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!f.name.trim() || blockers.length > 0}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

/** Company details printed on receipts, vouchers and reports. */
function SettingsPage() {
  const company = useCompany();
  const [f, setF] = useState<{ name: string; address: string; phone: string; whatsappNumber: string; whatsappCountryCode: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // An older full number like 919080162671 (saved before the country code picker) is shown as +91 and the rest.
  const savedCode = company.whatsappCountryCode || DEFAULT_COUNTRY_CODE;
  const savedWa = (() => {
    const n = (company.whatsappNumber ?? '').trim();
    const digits = n.replace(/\D/g, '');
    if (!company.whatsappCountryCode && digits.startsWith(savedCode) && digits.length > 10) return { code: savedCode, national: digits.slice(savedCode.length) };
    return splitWhatsAppNumber(n, savedCode);
  })();
  const form = f ?? { name: company.name, address: company.address, phone: company.phone, whatsappNumber: savedWa.national, whatsappCountryCode: savedWa.code };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    await api.put('settings', { ...company, key: 'company', name: form.name.trim(), address: form.address.trim(), phone: form.phone.trim(), whatsappNumber: form.whatsappNumber.trim().replace(/^0+/, ''), whatsappCountryCode: form.whatsappCountryCode });
    setF(null);
    setSaved(true);
  }
  const set = (k: 'name' | 'address' | 'phone' | 'whatsappNumber' | 'whatsappCountryCode', v: string) => {
    setF({ ...form, [k]: v });
    setSaved(false);
  };
  return (
    <>
      <div className="toolbar" style={{ marginBottom: 8 }}>
        <h1 style={{ margin: 0 }}>Settings</h1>
        <HistoryButton module="settings,login,backup" title="Settings, logins and backups" />
      </div>
      <BillingAlertsBanner />
      <p className="muted">Your company details. They are printed on receipts, payout vouchers and reports.</p>
      <form className="card" onSubmit={save} style={{ maxWidth: 640 }}>
        <div className="modal-grid">
          <label className="span-2">Company name<input value={form.name} placeholder="e.g. Nila Chits" onChange={(e) => set('name', e.target.value)} /></label>
          <label className="span-2">Address<input value={form.address} onChange={(e) => set('address', e.target.value)} /></label>
          <label>Phone<input value={form.phone} onChange={(e) => set('phone', e.target.value)} /></label>
          <div className="span-2 wa-field">
            <span className="wa-field-label">Company WhatsApp number</span>
            <div className="wa-field-row">
              <CountryCodeSelect value={form.whatsappCountryCode} onChange={(v) => set('whatsappCountryCode', v)} />
              <input value={form.whatsappNumber} inputMode="tel" aria-label="Company WhatsApp number (without country code)" placeholder="e.g. 90801 62671" onChange={(e) => set('whatsappNumber', e.target.value)} />
            </div>
          </div>
          <div className="field-note span-2">Used for "WhatsApp Admin" and when sharing a receipt for a member who has no phone number. The country code is also used for member phone numbers typed without one. Leave the number empty to choose the chat in WhatsApp each time.</div>
        </div>
        <div className="modal-actions">
          {saved && <span className="muted modal-total">Saved.</span>}
          <button type="submit" className="btn btn-primary" disabled={f === null}>Save</button>
        </div>
      </form>
      <SignaturePanel />
      <AccountPanel />
      <BackupPanel />
    </>
  );
}

type MemberForm = { name: string; phone: string; email: string; address: string; nominee: string };

/** Edit a member's details for this group only (the contact itself is unchanged). */
export function MemberDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const initial: MemberForm = { name: member.name, phone: member.phone, email: member.email ?? '', address: member.address, nominee: member.nominee ?? '' };
  const [form, setForm] = useState<MemberForm>(initial);
  const [status, setStatus] = useState<'active' | 'stopped'>(member.status ?? 'active');
  const [photo, setPhoto] = useState<string | null>(member.photo ?? null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const dirty = (Object.keys(initial) as (keyof MemberForm)[]).some((k) => form[k] !== initial[k]) || status !== (member.status ?? 'active') || photo !== (member.photo ?? null);
  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard changes?', message: 'The changes you made to this member will be lost.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(reader.result as string);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    await api.update('members', member.id!, {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      address: form.address.trim(),
      nominee: form.nominee.trim() || undefined,
      status,
      photo: photo || undefined,
    });
    onClose();
  }

  return (
    <>
      <Modal title={`Edit member · ticket ${member.ticketNo}`} onRequestClose={requestClose}>
        <form onSubmit={save}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20, padding: '12px 16px', background: 'var(--surface-soft)', borderRadius: 'var(--r-md)' }}>
            <div style={{ position: 'relative', cursor: 'pointer' }} onClick={() => fileInputRef.current?.click()} title="Change avatar photo">
              <Avatar name={form.name || member.name} photo={photo} size={64} isOrganiser={member.name.toLowerCase().includes('organiser')} />
              <div
                style={{
                  position: 'absolute',
                  bottom: -2,
                  right: -2,
                  background: 'var(--ink)',
                  color: '#fff',
                  borderRadius: '50%',
                  width: 24,
                  height: 24,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: 'var(--shadow)',
                  border: '2px solid var(--canvas)',
                }}
              >
                <Camera size={13} />
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>Avatar photo</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-utility btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={14} aria-hidden /> Upload photo
                </button>
                {photo && (
                  <button
                    type="button"
                    className="btn btn-utility btn-sm btn-danger-ghost"
                    onClick={() => setPhoto(null)}
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="muted small" style={{ marginTop: 4 }}>
                Supports all image formats · 1:1 crop adjustment
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </div>

          <div className="modal-grid">
            <label className="span-2">Name{formField(form, setForm, 'name', 'Name (Tamil or English)', { required: true })}</label>
            <label>Phone{formField(form, setForm, 'phone', 'Phone')}</label>
            <label>Email{formField(form, setForm, 'email', 'Email', { type: 'email' })}</label>
            <label className="span-2">Address{formField(form, setForm, 'address', 'Address')}</label>
            <label>Nominee{formField(form, setForm, 'nominee', 'Optional')}</label>
            <label>Status
              <Select variant="field" label="Status" options={MEMBER_STATUS_OPTIONS} value={status} onChange={setStatus} />
            </label>
          </div>
          {status === 'stopped' && <div className="warn">A member who stops paying gets their payout only at the end of the chit. You will be warned if a payout is recorded earlier.</div>}
          <p className="muted small" style={{ margin: '12px 0 0' }}>These changes apply to this group only. To change the person everywhere, edit them in Contacts.</p>
          <div className="modal-actions">
            <button type="button" className="btn btn-utility" onClick={requestClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!form.name.trim()}>Save</button>
          </div>
        </form>
      </Modal>
      {cropSrc && (
        <ImageCropperModal
          imageSrc={cropSrc}
          onApply={(dataUrl) => {
            setPhoto(dataUrl);
            setCropSrc(null);
          }}
          onClose={() => setCropSrc(null)}
        />
      )}
    </>
  );
}

type WonFilter = 'all' | 'won' | 'not-won';

function MembersSection({ group, members, balances, onStatement, onViewMember }: { group: ChitGroup; members: Member[]; balances?: Map<number, number>; onStatement?: (contactId: number) => void; onViewMember?: (memberId: number) => void }) {
  const total = group.settings.members;
  const full = members.length >= total;
  const contacts = useLiveQuery(() => db.contacts.orderBy('name').toArray(), []) ?? [];
  const [adding, setAdding] = useState(false); // "Add members" popup
  const [editing, setEditing] = useState<Member | null>(null);
  const [wonFilter, setWonFilter] = useState<WonFilter>('all');
  const months = Array.from({ length: group.settings.months }, (_, i) => i + 1);
  const organiserMonth = group.settings.organiserMonth;
  // Shown only while the group has free seats.
  const addButton = full ? null : (
    <button type="button" className="btn btn-primary btn-sm btn-icon" onClick={() => setAdding(true)}>
      <UserPlus size={15} aria-hidden /> Add members <span className="btn-count">{total - members.length} free</span>
    </button>
  );

  /** Members with payments or payouts recorded cannot be removed (their receipts would lose their owner). */
  async function moneyRecorded(ids: number[]) {
    const [pays, outs] = await Promise.all([db.payments.where('memberId').anyOf(ids).toArray(), db.payouts.where('memberId').anyOf(ids).toArray()]);
    return new Set([...pays.map((x) => x.memberId), ...outs.map((x) => x.memberId as number)]);
  }

  async function remove(m: Member) {
    if ((await moneyRecorded([m.id!])).size > 0) {
      await showAlert({
        title: `${m.name} can't be removed`,
        message: 'Payments or a payout are recorded for this member in this group. Removing them would leave those receipts without an owner.',
      });
      return;
    }
    if (!(await askConfirm({ title: 'Remove member?', message: <>Remove <strong>{m.name}</strong> (ticket {m.ticketNo}) from this group? The contact stays in Contacts.</>, confirmLabel: 'Remove', tone: 'danger' }))) return;
    await api.deleteMembers([m.id!]);
  }

  async function removeMany(list: Member[], clear: () => void) {
    const blocked = await moneyRecorded(list.map((m) => m.id!));
    const ok = list.filter((m) => !blocked.has(m.id!));
    const kept = list.filter((m) => blocked.has(m.id!));
    if (ok.length === 0) {
      await showAlert({ title: "These members can't be removed", message: 'Payments or payouts are recorded for every member you ticked.', list: kept.map((m) => m.name) });
      return;
    }
    const note = kept.length ? `${kept.length} will be kept because payments are recorded for them: ${kept.map((m) => m.name).join(', ')}.` : undefined;
    if (!(await askConfirm({ title: `Remove ${ok.length} ${ok.length === 1 ? 'member' : 'members'}?`, message: 'They will be removed from this group. The contacts stay in Contacts.', list: ok.map((m) => m.name), note, confirmLabel: 'Remove', tone: 'danger' }))) return;
    await api.deleteMembers(ok.map((m) => m.id!));
    clear();
  }

  const setWonMonth = (m: Member, v: string) => api.update('members', m.id!, { wonMonth: v === '' ? null : Number(v) });

  const columns: Column<Member>[] = [
    { key: 'ticket', label: 'Ticket no', width: 90, render: (m) => m.ticketNo, sortValue: (m) => m.ticketNo },
    {
      key: 'name',
      label: 'Name',
      sortValue: (m) => m.name,
      searchText: (m) => `${m.name} ${m.nominee ?? ''}`,
      render: (m) => (
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: onViewMember ? 'pointer' : undefined }}
          onClick={() => onViewMember?.(m.id!)}
          title={onViewMember ? `View ${m.name}` : undefined}
        >
          <Avatar name={m.name} photo={m.photo} isOrganiser={m.ticketNo === group.settings.organiserMonth} />
          <div>
            <div style={{ fontWeight: 500, lineHeight: 1.25, color: onViewMember ? '#e11d48' : 'inherit' }}>{m.name}</div>
            {m.nominee && <div className="muted small">Nominee: {m.nominee}</div>}
            {(() => {
              const same = m.contactId === undefined ? [] : members.filter((o) => o.contactId === m.contactId).sort((a, b) => a.ticketNo - b.ticketNo);
              return same.length > 1 ? <div className="chit-badge">Chit {same.findIndex((o) => o.id === m.id) + 1} of {same.length} · tickets {same.map((o) => o.ticketNo).join(", ")}</div> : null;
            })()}
          </div>
        </div>
      ),
    },
    { key: 'phone', label: 'Phone', width: 140, render: (m) => m.phone, sortValue: (m) => m.phone },
    { key: 'email', label: 'Email', width: 180, render: (m) => m.email, sortValue: (m) => m.email },
    { key: 'address', label: 'Address', width: 200, render: (m) => m.address, sortValue: (m) => m.address },
    {
      key: 'balance',
      label: 'Balance',
      className: 'num',
      width: 110,
      sortValue: (m) => balances?.get(m.id!) ?? 0,
      render: (m) => {
        const b = balances?.get(m.id!) ?? 0;
        return b > 0 ? <strong className="owed">{inr(b)}</strong> : <span className="muted">{inr(0)}</span>;
      },
    },
    {
      key: 'won',
      label: 'Won in month',
      width: 150,
      sortValue: (m) => m.wonMonth,
      searchText: () => '',
      render: (m) => (
        <Select
          label={`Month ${m.name} won`}
          placeholder="Not yet"
          icon={m.wonMonth ? Trophy : CalendarDays}
          searchable={false}
          layout="chips"
          options={[
            { value: '', label: 'Not yet' },
            ...months.map((mo) => {
              if (mo === organiserMonth) return { value: String(mo), label: `${mo}`, icon: Crown, disabled: true, title: 'Organiser month' };
              const takenBy = members.find((o) => o.id !== m.id && o.wonMonth === mo);
              return { value: String(mo), label: `${mo}`, disabled: !!takenBy, title: takenBy ? `Won by ${takenBy.name}` : undefined };
            }),
          ]}
          value={m.wonMonth ? String(m.wonMonth) : null}
          onChange={(v) => setWonMonth(m, v)}
        />
      ),
    },
  ];

  return (
    <div className="card members">
      {members.length === 0 ? (
        <>
          <div className="section-head" style={{ marginBottom: 12 }}>
            <h2>Members</h2>
            {addButton}
          </div>
          <div className="muted" style={{ marginBottom: 12 }}>No members yet. Use Add members to choose them from your contacts.</div>
        </>
      ) : (
        <DataTable
          title={<h2 style={{ margin: 0, marginRight: 12, whiteSpace: 'nowrap' }}>Members</h2>}
          toolbarActions={addButton}
          rows={members}
          columns={columns}
          rowKey={(m) => m.id!}
          storageKey="members"
          noun={['member', 'members']}
          hideCount
          searchPlaceholder="Search members"
          extraFilter={{
            active: wonFilter !== 'all',
            clear: () => setWonFilter('all'),
            test: (m) => wonFilter === 'all' || (wonFilter === 'won') === (m.wonMonth !== null),
            controls: (
              <Select
                label="Won"
                placeholder="Won / not won"
                icon={Trophy}
                options={[
                  { value: 'won', label: 'Won', icon: Trophy },
                  { value: 'not-won', label: 'Not yet won', icon: CalendarDays },
                ]}
                value={wonFilter === 'all' ? null : wonFilter}
                clearValue="all"
                onChange={(v) => setWonFilter(v as WonFilter)}
                results={{
                  count: ([v]) => members.filter((m) => !v || v === 'all' || (v === 'won') === (m.wonMonth !== null)).length,
                  noun: ['member', 'members'],
                }}
              />
            ),
          }}
          onReorder={(ids) => api.saveRowOrder('members', ids as number[])}
          exportName={`members-${group.name}`}
          bulkActions={(sel, clear) => (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => removeMany(sel, clear)}><Trash2 size={15} aria-hidden /> Remove selected</button>
          )}
          actions={(m) => (
            <IconActions>
              {onViewMember && <IconAction icon={Eye} label={`View ${m.name}`} onClick={() => onViewMember(m.id!)} />}
              {onStatement && m.contactId !== undefined && <IconAction icon={FileText} label={`Statement for ${m.name}`} onClick={() => onStatement(m.contactId!)} />}
              <IconAction icon={Pencil} label={`Edit ${m.name}`} onClick={() => setEditing(m)} />
              <IconAction icon={Trash2} label={`Remove ${m.name}`} tone="danger" onClick={() => remove(m)} />
            </IconActions>
          )}
        />
      )}
      {full && <div className="muted" style={{ marginTop: 12 }}>This group is full ({total} members).</div>}
      {adding && <AddMembersDialog group={group} members={members} contacts={contacts} onClose={() => setAdding(false)} />}
      {editing && <MemberDialog member={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const NO_GROUP = 'none';

function ContactsPage({ startAdding = false }: { startAdding?: boolean }) {
  const contacts = useLiveQuery(async () => (await db.contacts.toArray()).sort(byManualOrder), []);
  const allMembers = useLiveQuery(() => db.members.toArray(), []) ?? [];
  const groups = useLiveQuery(() => db.groups.orderBy('name').toArray(), []) ?? [];
  const [importing, setImporting] = useState(false);
  const [dialog, setDialog] = useState<{ contact?: Contact } | null>(startAdding ? {} : null); // Add (no contact) or Edit
  const [groupFilter, setGroupFilter] = useState(''); // '' all, NO_GROUP, or a group id

  const today = todayIso();
  const groupName = new Map(groups.map((g) => [g.id!, g.name]));
  const groupIdsOf = (contactId: number) => new Set(allMembers.filter((m) => m.contactId === contactId).map((m) => m.groupId));
  const groupsOf = (contactId: number) => [...groupIdsOf(contactId)].map((id) => groupName.get(id) ?? `Group ${id}`);

  async function remove(c: Contact) {
    const inGroups = groupsOf(c.id!);
    if (inGroups.length > 0) {
      await showAlert({ title: `${c.name} can't be removed`, message: 'This contact is a member of the groups below. Remove them from those groups first.', list: inGroups });
      return;
    }
    if (!(await askConfirm({ title: 'Remove contact?', message: <>Remove <strong>{c.name}</strong> from Contacts?</>, confirmLabel: 'Remove', tone: 'danger' }))) return;
    await api.deleteContacts([c.id!]);
  }

  async function removeContacts(list: Contact[], clear: () => void) {
    const kept = list.filter((c) => groupsOf(c.id!).length > 0);
    const ok = list.filter((c) => groupsOf(c.id!).length === 0);
    if (ok.length === 0) {
      await showAlert({ title: "These contacts can't be removed", message: 'Every contact you ticked is a member of a group. Remove them from their groups first.', list: kept.map((c) => `${c.name} (${groupsOf(c.id!).join(', ')})`) });
      return;
    }
    const note = kept.length ? `${kept.length} will be kept because they are in a group: ${kept.map((c) => `${c.name} (${groupsOf(c.id!).join(', ')})`).join('; ')}.` : undefined;
    if (!(await askConfirm({ title: `Remove ${ok.length} ${ok.length === 1 ? 'contact' : 'contacts'}?`, list: ok.map((c) => c.name), note, confirmLabel: 'Remove', tone: 'danger' }))) return;
    await api.deleteContacts(ok.map((c) => c.id!));
    clear();
  }

  if (!contacts) return null;

  const columns: Column<Contact>[] = [
    {
      key: 'name',
      label: 'Name',
      sortValue: (c) => c.name,
      searchText: (c) => `${c.name} ${c.nominee ?? ''} ${c.idProof ?? ''}`,
      render: (c) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Avatar name={c.name} photo={c.photo} />
          <div>
            <div style={{ fontWeight: 500, lineHeight: 1.25 }}>{c.name}</div>
            {c.nominee && <div className="muted small">Nominee: {c.nominee}</div>}
            {c.idProof && <div className="muted small">ID: {c.idProof}</div>}
          </div>
        </div>
      ),
    },
    { key: 'phone', label: 'Phone', width: 140, render: (c) => c.phone, sortValue: (c) => c.phone },
    { key: 'email', label: 'Email', width: 180, render: (c) => c.email, sortValue: (c) => c.email },
    { key: 'address', label: 'Address', width: 200, render: (c) => c.address, sortValue: (c) => c.address },
    {
      key: 'groups',
      label: 'Groups',
      width: 160,
      sortValue: (c) => groupsOf(c.id!).join(', '),
      render: (c) => groupsOf(c.id!).join(', ') || <span className="muted">—</span>,
    },
  ];

  return (
    <>
      <div className="toolbar">
        <div>
          <h1>Contacts</h1>
          <div className="muted">Everyone you can add as a member of a chit group.</div>
        </div>
        <div className="toolbar-actions">
          <HistoryButton module="contacts" title="Contacts" />
          {!importing && <button className="btn btn-secondary" onClick={() => setImporting(true)}>Import contacts</button>}
          <button className="btn btn-primary" onClick={() => setDialog({})}>Add contact</button>
        </div>
      </div>
      {contacts && contacts.length > 0 && (() => {
        const inAny = new Set(allMembers.map((m) => m.contactId));
        const inGroups = contacts.filter((c) => inAny.has(c.id)).length;
        const monthStart = new Date(today.slice(0, 8) + '01T00:00:00').getTime();
        const added = contacts.filter((c) => (c.createdAt ?? 0) >= monthStart).length;
        return (
          <div className="stats">
            <Stat label="Contacts" value={String(contacts.length)} />
            <Stat label="In a chit group" value={String(inGroups)} note={`${Math.round((inGroups / contacts.length) * 100)}% of contacts`} />
            <Stat label="Not in any group" value={String(contacts.length - inGroups)} />
            <Stat label="Added this month" value={String(added)} />
          </div>
        );
      })()}
      {importing && <ImportContacts onClose={() => setImporting(false)} />}
      <DataTable
        rows={contacts}
        columns={columns}
        rowKey={(c) => c.id!}
        storageKey="contacts"
        noun={['contact', 'contacts']}
        searchPlaceholder="Search name, phone or email"
        emptyText="No contacts yet. Use Add contact or Import contacts to add your first one."
        extraFilter={{
          active: groupFilter !== '',
          clear: () => setGroupFilter(''),
          test: (c) => {
            if (groupFilter === '') return true;
            const ids = groupIdsOf(c.id!);
            return groupFilter === NO_GROUP ? ids.size === 0 : ids.has(Number(groupFilter));
          },
          controls: (
            <Select
              label="Group"
              placeholder="All groups"
              icon={Layers}
              layout={groups.length > 10 ? 'list' : 'chips'}
              options={[{ value: NO_GROUP, label: 'Not in any group' }, ...groups.map((g) => ({ value: String(g.id), label: g.name, icon: Layers }))]}
              value={groupFilter || null}
              clearValue=""
              onChange={setGroupFilter}
              results={{
                count: ([v]) =>
                  contacts.filter((c) => {
                    if (!v) return true;
                    const ids = groupIdsOf(c.id!);
                    return v === NO_GROUP ? ids.size === 0 : ids.has(Number(v));
                  }).length,
                noun: ['contact', 'contacts'],
              }}
            />
          ),
        }}
        onReorder={(ids) => api.saveRowOrder('contacts', ids as number[])}
        exportName="contacts"
        bulkActions={(sel, clear) => (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => removeContacts(sel, clear)}><Trash2 size={15} aria-hidden /> Remove selected</button>
        )}
        actions={(c) => (
          <>
            <IconActions>
              <IconAction icon={Pencil} label={`Edit ${c.name}`} onClick={() => setDialog({ contact: c })} />
              <IconAction icon={Trash2} label={`Remove ${c.name}`} tone="danger" onClick={() => remove(c)} />
            </IconActions>
          </>
        )}
      />
      {dialog && <ContactDialog contact={dialog.contact} onClose={() => setDialog(null)} />}
    </>
  );
}

type ScheduleRow = ReturnType<typeof buildSchedule>['rows'][number];

function ScheduleView({ summary, winners, penaltyPerMonth = 0 }: { summary: ReturnType<typeof buildSchedule>; winners?: Map<number, Member>; penaltyPerMonth?: number }) {
  // Prized surcharges expected in a month: one for each member who took the payout in an earlier month.
  const winnerMonths = [...(winners?.keys() ?? [])];
  const surchargeIn = (month: number) => (penaltyPerMonth > 0 ? winnerMonths.filter((w) => w < month).length * penaltyPerMonth : 0);
  const surchargeTotal = summary.rows.reduce((a, r) => a + surchargeIn(r.month), 0);
  // Organiser's surplus each month: collection minus payout, plus the prized surcharges; and the running total.
  const surplusIn = (r: ScheduleRow) => r.collection - r.payout + surchargeIn(r.month);
  const runningSurplus = new Map<number, number>();
  summary.rows.reduce((acc, r) => {
    const next = acc + surplusIn(r);
    runningSurplus.set(r.month, next);
    return next;
  }, 0);
  const surplusTotal = summary.organiserMargin + surchargeTotal;
  const [showOrganiser, setShowOrganiser] = useState(true);
  const winnerName = (r: ScheduleRow) => (r.isOrganiserMonth ? 'Organiser' : winners?.get(r.month)?.name ?? '');

  const columns: Column<ScheduleRow>[] = [
    { key: 'month', label: 'Month', sortValue: (r) => r.month, searchText: (r) => `${r.month}${r.isOrganiserMonth ? ' organiser' : ''}`, render: (r) => `${r.month}${r.isOrganiserMonth ? ' · organiser' : ''}` },
    { key: 'pays', label: 'Each member pays', className: 'num', sortValue: (r) => r.paymentPerMember, render: (r) => inr(r.paymentPerMember) },
    { key: 'collection', label: 'Collection', className: 'num', sortValue: (r) => r.collection, render: (r) => inr(r.collection) },
    { key: 'payout', label: 'Payout', className: 'num', sortValue: (r) => r.payout, render: (r) => inr(r.payout) },
    ...(penaltyPerMonth > 0
      ? [{ key: 'surcharge', label: 'Prized surcharge', className: 'num', sortValue: (r: ScheduleRow) => surchargeIn(r.month), render: (r: ScheduleRow) => (surchargeIn(r.month) ? <span title={`${surchargeIn(r.month) / penaltyPerMonth} × ${inr(penaltyPerMonth)}`}>+ {inr(surchargeIn(r.month))}</span> : <span className="muted">—</span>) }]
      : []),
    {
      key: 'surplus',
      label: 'Organiser surplus',
      className: 'num',
      sortValue: (r) => surplusIn(r),
      exportValue: (r) => surplusIn(r),
      render: (r) => {
        const s = surplusIn(r);
        return <span className={s > 0 ? 'surplus-pos' : s < 0 ? 'owed' : 'muted'}>{s > 0 ? '+ ' : ''}{inr(s)}</span>;
      },
    },
    { key: 'held', label: 'Money held', className: 'num', sortValue: (r) => runningSurplus.get(r.month) ?? r.balance, exportValue: (r) => runningSurplus.get(r.month) ?? r.balance, render: (r) => inr(runningSurplus.get(r.month) ?? r.balance) },
  ];
  if (winners) {
    columns.push({
      key: 'winner',
      label: 'Winner',
      sortValue: winnerName,
      render: (r) => {
        const w = winners.get(r.month);
        return r.isOrganiserMonth ? 'Organiser' : w ? `${w.name} (ticket ${w.ticketNo})` : <span className="muted">—</span>;
      },
    });
  }

  return (
    <>
      <div className="stats">
        <Stat label="Each member pays in total" value={inr(summary.totalPaidPerMember)} />
        <Stat label="Total collected" value={inr(summary.totalCollected)} />
        <Stat label="Total paid out" value={inr(summary.totalPaidOut)} />
        {penaltyPerMonth > 0 && <Stat label="Prized surcharge (winners so far)" value={inr(surchargeTotal)} note={`${inr(penaltyPerMonth)} a month from each prized member after their payout month`} />}
        <Stat label="Organiser surplus (total)" value={inr(surplusTotal)} note={penaltyPerMonth > 0 ? `${inr(summary.organiserMargin)} margin + ${inr(surchargeTotal)} prized surcharge` : 'Collected minus paid out, over the whole chit'} />
      </div>
      {summary.shortfallMonth !== null && (
        <div className="error">Warning: in month {summary.shortfallMonth} the payouts are more than the money collected so far.</div>
      )}
      <DataTable
        rows={summary.rows}
        columns={columns}
        rowKey={(r) => r.month}
        storageKey={winners ? 'schedule' : 'schedule-preview'}
        noun={['month', 'months']}
        searchPlaceholder="Search months or winners"
        rowClassName={(r) => (r.isOrganiserMonth ? 'organiser' : '')}
        extraFilter={
          summary.rows.some((r) => r.isOrganiserMonth)
            ? {
                active: !showOrganiser,
                clear: () => setShowOrganiser(true),
                test: (r) => showOrganiser || !r.isOrganiserMonth,
                controls: (
                  <ToggleChip on={showOrganiser} onChange={setShowOrganiser} label="Organiser month" icon={Crown} />
                ),
              }
            : undefined
        }
      />
    </>
  );
}


