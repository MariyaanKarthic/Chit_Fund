import { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { db } from './db';
import { sendOutbox, useOutbox } from './data/outbox';
import { getConnection, start, useConnection } from './data/sync';

type Phase = 'idle' | 'syncing' | 'done' | 'error';

/**
 * Sync now, from any page: reconnects to the office PC if needed, reloads the latest data and sends
 * receipts waiting on this device. Shows a count of waiting receipts, spins while working, a green tick
 * when done, and a warning dot when the office PC cannot be reached.
 */
export default function SyncButton({ variant }: { variant: 'bar' | 'side' }) {
  const conn = useConnection();
  const waiting = useOutbox().length;
  const [phase, setPhase] = useState<Phase>('idle');

  async function sync() {
    if (phase === 'syncing') return;
    setPhase('syncing');
    try {
      await start(); // reconnect if needed, and load the latest data from the office PC
      if (getConnection() !== 'online') throw new Error('offline');
      await sendOutbox();
      const stuck = await db.outbox.count();
      setPhase(stuck ? 'error' : 'done');
      if (!stuck) setTimeout(() => setPhase((p) => (p === 'done' ? 'idle' : p)), 2000);
    } catch {
      setPhase('error');
    }
  }

  const offline = conn === 'offline';
  const warn = offline || phase === 'error';
  const label =
    phase === 'syncing'
      ? 'Syncing…'
      : phase === 'done'
        ? 'Up to date'
        : offline
          ? 'Office PC not reachable · tap to retry'
          : waiting
            ? `${waiting} receipt${waiting === 1 ? '' : 's'} waiting · sync now`
            : 'Sync now';

  return (
    <button
      type="button"
      className={`sync-btn sync-${variant} sync-${phase}${warn ? ' sync-warn' : ''}${waiting ? ' sync-has' : ''}`}
      onClick={sync}
      aria-label={label}
      title={label}
      disabled={phase === 'syncing'}
    >
      <span className="sync-icon">
        {phase === 'done' ? <Check size={20} strokeWidth={2.25} aria-hidden /> : <RefreshCw size={20} strokeWidth={1.9} aria-hidden />}
        {waiting > 0 && phase !== 'done' && <span className="sync-badge">{waiting}</span>}
        {waiting === 0 && warn && phase !== 'syncing' && <span className="sync-dot" aria-hidden />}
      </span>
      {variant === 'side' && <span className="sync-text nav-label">{phase === 'syncing' ? 'Syncing…' : phase === 'done' ? 'Up to date' : offline ? 'Not connected' : waiting ? `${waiting} pending` : 'Sync'}</span>}
    </button>
  );
}
