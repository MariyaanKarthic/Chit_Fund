import { useState } from 'react';
import { ChevronDown, ChevronUp, CloudUpload, Trash2 } from 'lucide-react';
import { askConfirm } from './alerts';
import { db } from './db';
import { useLiveQuery } from 'dexie-react-hooks';
import { removeFromOutbox, sendOutbox, useOutbox } from './data/outbox';
import { useConnection } from './data/sync';
import { inr } from './engine/schedule';
import { fmtDate, IconAction } from './ui';

/** Receipts entered on this phone while the office PC could not be reached, waiting to be sent. */
export default function OutboxBanner() {
  const entries = useOutbox();
  const conn = useConnection();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = useLiveQuery(async () => {
    const [members, groups] = await Promise.all([db.members.toArray(), db.groups.toArray()]);
    return { member: new Map(members.map((m) => [m.id!, m.name])), group: new Map(groups.map((g) => [g.id!, g.name])) };
  }, []);
  if (entries.length === 0) return null;

  const online = conn === 'online';
  const held = entries.filter((e) => e.status !== 'waiting').length;
  const total = entries.reduce((a, e) => a + e.payments.reduce((b, p) => b + p.amount, 0), 0);

  async function send(id?: number) {
    setBusy(true);
    try {
      await sendOutbox(id);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number, tempNo: string) {
    const ok = await askConfirm({
      title: `Remove ${tempNo}?`,
      message: 'This receipt was never saved on the office PC. Removing it deletes it from this phone.',
      note: 'Only do this if the payment was entered by mistake or is already recorded.',
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (ok) await removeFromOutbox(id);
  }

  return (
    <div className={`outbox ${held ? 'outbox-held' : ''}`} role="status">
      <div className="outbox-head">
        <CloudUpload size={18} aria-hidden />
        <span className="outbox-text">
          <strong>{entries.length} receipt{entries.length === 1 ? '' : 's'} waiting on this phone</strong> ({inr(total)})
          {online ? (held ? ` · ${held} need${held === 1 ? 's' : ''} your check` : ' · sending…') : ' · sent by itself when the office PC is reachable'}
        </span>
        <button type="button" className="btn btn-utility outbox-btn" onClick={() => send()} disabled={!online || busy}>Send now</button>
        <button type="button" className="outbox-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Hide waiting receipts' : 'Show waiting receipts'}>
          {open ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
        </button>
      </div>
      {open && (
        <ul className="outbox-list">
          {entries.map((e) => {
            const p = e.payments[0];
            const amount = e.payments.reduce((a, x) => a + x.amount, 0);
            return (
              <li key={e.id}>
                <div className="outbox-item">
                  <strong>{e.tempNo}</strong>
                  <span>{names?.member.get(p.memberId) ?? 'Member'} · {names?.group.get(p.groupId) ?? 'Group'} · month {p.month}{e.payments.length > 1 ? ` (+ advance month ${e.payments[1].month})` : ''}</span>
                  <span className="muted small">{inr(amount)} · paid {fmtDate(p.paidOn)}{e.files.length ? ` · 📎 ${e.files.length}` : ''}</span>
                  {e.status === 'waiting' ? <span className="pill pill-neutral">Waiting</span> : <span className={`pill ${e.status === 'failed' ? 'pill-err' : 'pill-dup'}`}>{e.status === 'failed' ? 'Not saved' : 'Check'}</span>}
                  {e.problem && e.status !== 'waiting' && <span className="outbox-problem">{e.problem}</span>}
                </div>
                <div className="outbox-actions">
                  {e.status !== 'waiting' && (
                    <button type="button" className="btn btn-utility outbox-btn" disabled={!online || busy} onClick={() => send(e.id)}>Send anyway</button>
                  )}
                  <IconAction icon={Trash2} tone="danger" label={`Remove ${e.tempNo}`} onClick={() => remove(e.id!, e.tempNo)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
