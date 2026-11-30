import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Ban, CirclePlus, Clock, DatabaseBackup, Download, FilePlus, History as HistoryIcon, KeyRound, Layers, LogIn, LogOut, Pencil, Receipt, Settings, ShieldAlert, Trash2, UserMinus, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import Modal from './Modal';
import { ToggleChip } from './Dropdown';
import { api, type HistoryEntry } from './data/api';
import { getHistoryVersion, subscribeHistory } from './data/sync';
import { downloadCsv } from './reports/csv';
import { IconAction } from './ui';

/** Modules that have history, with a label and icon for chips and badges. */
export const HISTORY_MODULES: { key: string; label: string; icon: LucideIcon }[] = [
  { key: 'collections', label: 'Collections', icon: Wallet },
  { key: 'payouts', label: 'Payouts', icon: Receipt },
  { key: 'members', label: 'Members', icon: Users },
  { key: 'contacts', label: 'Contacts', icon: UserPlus },
  { key: 'groups', label: 'Groups', icon: Layers },
  { key: 'settings', label: 'Settings', icon: Settings },
  { key: 'login', label: 'Login', icon: LogIn },
  { key: 'backup', label: 'Backup', icon: DatabaseBackup },
];
const moduleLabel = (k: string) => HISTORY_MODULES.find((m) => m.key === k)?.label ?? k;

/** Icon and colour for one kind of action. */
function actionLook(action: string): { icon: LucideIcon; tone: 'add' | 'edit' | 'remove' | 'warn' | 'neutral' } {
  if (action === 'login.failed' || action === 'login.locked') return { icon: ShieldAlert, tone: 'warn' };
  if (action === 'login.success') return { icon: LogIn, tone: 'neutral' };
  if (action === 'logout') return { icon: LogOut, tone: 'neutral' };
  if (action.startsWith('password') || action === 'admin.setup') return { icon: KeyRound, tone: 'warn' };
  if (action.startsWith('backup')) return { icon: action.endsWith('restored') ? DatabaseBackup : Download, tone: action.endsWith('restored') ? 'warn' : 'neutral' };
  if (action === 'file.attached') return { icon: FilePlus, tone: 'add' };
  if (action === 'member.added') return { icon: UserPlus, tone: 'add' };
  if (action === 'member.removed') return { icon: UserMinus, tone: 'remove' };
  if (action.endsWith('.cancelled')) return { icon: Ban, tone: 'remove' };
  if (/\.(deleted|removed)$/.test(action)) return { icon: Trash2, tone: 'remove' };
  if (/\.(edited|changed)$/.test(action)) return { icon: Pencil, tone: 'edit' };
  if (action.startsWith('receipt')) return { icon: Receipt, tone: 'add' };
  if (action.startsWith('payout')) return { icon: Wallet, tone: 'add' };
  return { icon: CirclePlus, tone: 'add' };
}

/** "just now", "5 min ago", "yesterday 4:30 pm", "12 Nov 2026, 10:05 am". */
export function relativeTime(ms: number, now = Date.now()): string {
  const s = Math.round((now - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  const d = new Date(ms);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (ms >= startOfToday) return s < 4 * 3600 ? `${Math.round(s / 3600)} hr ago` : `today ${time}`;
  if (ms >= startOfToday - 86400000) return `yesterday ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
}
const fullTime = (ms: number) => new Date(ms).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

type Query = { module?: string; from?: string; to?: string; q?: string; limit?: number };

/** History entries for a query; reloads when anything changes on the office PC. */
export function useHistory(query: Query) {
  const version = useSyncExternalStore(subscribeHistory, getHistoryVersion);
  const key = JSON.stringify(query);
  const [state, setState] = useState<{ key: string; entries: HistoryEntry[]; more: boolean; error: string } | null>(null);
  const [extra, setExtra] = useState<HistoryEntry[]>([]);

  useEffect(() => {
    let alive = true;
    const limit = query.limit ?? 100;
    api.history({ ...query, limit }).then(
      ({ entries }) => alive && setState({ key, entries, more: entries.length >= limit, error: '' }),
      (e: Error) => alive && setState((s) => ({ key, entries: s?.key === key ? s.entries : [], more: false, error: e.message })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
  useEffect(() => setExtra([]), [key]);

  const entries = state?.key === key ? [...state.entries, ...extra.filter((x) => !state.entries.some((e) => e.id === x.id))] : [];
  async function loadMore() {
    const last = entries.at(-1);
    if (!last) return;
    const { entries: next } = await api.history({ ...query, limit: 100, before: last.id });
    setExtra((x) => [...x, ...next]);
    if (next.length < 100) setState((s) => (s ? { ...s, more: false } : s));
  }
  return { entries, loading: state?.key !== key, more: !!state?.more, error: state?.error ?? '', loadMore };
}

const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function EntryDetail({ e }: { e: HistoryEntry }) {
  const changes = e.detail?.changes;
  const rest = e.detail ? Object.fromEntries(Object.entries(e.detail).filter(([k]) => k !== 'changes')) : null;
  return (
    <div className="hist-detail">
      {changes && changes.length > 0 && (
        <table className="hist-changes">
          <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.field}><td>{c.label}</td><td>{show(c.from)}</td><td>{show(c.to)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {rest && Object.keys(rest).length > 0 && <pre className="hist-json">{JSON.stringify(rest, null, 2)}</pre>}
      <div className="muted small">{fullTime(e.performedAt)} · {e.performedBy}</div>
    </div>
  );
}

/** A list of history entries: icon, one line, time, who; "Details" opens the before/after values. */
export function HistoryFeed({ entries, showModule = true, compact = false, empty = 'Nothing has happened here yet.' }: { entries: HistoryEntry[]; showModule?: boolean; compact?: boolean; empty?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (entries.length === 0) return <div className="muted hist-empty">{empty}</div>;
  return (
    <ul className={`hist-feed ${compact ? 'compact' : ''}`}>
      {entries.map((e) => {
        const look = actionLook(e.action);
        const Icon = look.icon;
        const hasDetail = !compact && !!e.detail && Object.keys(e.detail).length > 0;
        return (
          <li key={e.id} className="hist-item">
            <span className={`hist-icon tone-${look.tone}`} aria-hidden><Icon size={compact ? 14 : 16} /></span>
            <div className="hist-body">
              <div className="hist-text">{e.description}</div>
              <div className="hist-meta">
                <time dateTime={new Date(e.performedAt).toISOString()} title={fullTime(e.performedAt)}>{relativeTime(e.performedAt)}</time>
                {showModule && <span className="hist-mod">{moduleLabel(e.module)}</span>}
                {!compact && <span className="hist-by">{e.performedBy}</span>}
                {hasDetail && (
                  <button type="button" className="link small" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                    {open === e.id ? 'Hide details' : 'Details'}
                  </button>
                )}
              </div>
              {open === e.id && <EntryDetail e={e} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** "History" button for a module page: opens that module's history in a popup. */
export function HistoryButton({ module, title, small = false }: { module: string; title: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className={`history-btn${small ? ' small' : ''}`}><IconAction icon={Clock} label={`History · ${title}`} onClick={() => setOpen(true)} /></span>
      {open && <HistoryModal module={module} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryModal({ module, title, onClose }: { module: string; title: string; onClose: () => void }) {
  const h = useHistory({ module, limit: 100 });
  return (
    <Modal title={`History · ${title}`} onRequestClose={onClose} wide>
      {h.error && <div className="field-error">{h.error}</div>}
      {h.loading ? <div className="muted hist-empty">Loading…</div> : <HistoryFeed entries={h.entries} showModule={module.includes(',')} empty={`No changes in ${title} yet. New changes show here as they happen.`} />}
      {h.more && <div className="hist-more"><button type="button" className="btn btn-utility" onClick={h.loadMore}>Show older</button></div>}
      <div className="modal-actions"><button type="button" className="btn btn-utility" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/** Full history page: every module, with module chips, a date range and search. */
export function HistoryPage() {
  const [mods, setMods] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const query = useMemo(() => ({ module: mods.join(','), from, to, q, limit: 100 }), [mods, from, to, q]);
  const h = useHistory(query);
  const filtered = mods.length > 0 || from || to || q;

  function exportCsv() {
    downloadCsv(`history-${new Date().toISOString().slice(0, 10)}.csv`, ['When', 'Module', 'What happened', 'By'], h.entries.map((e) => [fullTime(e.performedAt), moduleLabel(e.module), e.description, e.performedBy]));
  }

  return (
    <>
      <div className="toolbar">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}><HistoryIcon size={26} aria-hidden /> History log</h1>
          <div className="muted">Every change made in Nila Chit, on any computer or phone, with who made it and when.</div>
        </div>
        <button type="button" className="btn btn-utility btn-icon" onClick={exportCsv} disabled={h.entries.length === 0}><Download size={15} aria-hidden /> Export</button>
      </div>

      <div className="hist-filters">
        <div className="hist-chips" role="group" aria-label="Modules">
          {HISTORY_MODULES.map((m) => (
            <ToggleChip key={m.key} label={m.label} icon={m.icon} on={mods.includes(m.key)} onChange={(on) => setMods(on ? [...mods, m.key] : mods.filter((x) => x !== m.key))} />
          ))}
        </div>
        <div className="hist-range">
          <input type="search" value={text} placeholder="Search, e.g. R-000012 or a name" aria-label="Search history" onChange={(e) => setText(e.target.value)} />
          <label>From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          {filtered && <button type="button" className="link" onClick={() => { setMods([]); setFrom(''); setTo(''); setText(''); }}>Clear filters</button>}
        </div>
      </div>

      <div className="card hist-card">
        {h.error && <div className="field-error">{h.error}</div>}
        {h.loading ? <div className="muted hist-empty">Loading…</div> : <HistoryFeed entries={h.entries} empty={filtered ? 'Nothing matches these filters.' : 'Nothing has happened yet. Changes show here as they are made.'} />}
        {h.more && <div className="hist-more"><button type="button" className="btn btn-utility" onClick={h.loadMore}>Show older</button></div>}
      </div>
    </>
  );
}
