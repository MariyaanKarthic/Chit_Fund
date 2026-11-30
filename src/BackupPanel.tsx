import { useEffect, useRef, useState } from 'react';
import { askConfirm } from './alerts';
import { DatabaseBackup, Download, Upload } from 'lucide-react';
import { BACKUP_TABLES, describeCounts, makeBackup, readBackup, type BackupFile, type Tables } from './backup';
import { db } from './db';
import { api } from './data/api';
import { todayIso } from './engine/collections';
import { formatSize } from './attachmentRules';

async function currentTables(): Promise<Tables> {
  const out = {} as Tables;
  for (const name of BACKUP_TABLES) out[name] = (await db.table(name).toArray()) as Record<string, unknown>[];
  return out;
}

/** Data location note, plus Backup (download) and Restore (from file). */
export default function BackupPanel() {
  const [busy, setBusy] = useState<'' | 'backup' | 'restore'>('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function backup() {
    setBusy('backup');
    setMessage(null);
    try {
      // The office PC's own copy of everything, including attached files.
      const file = (await api.backup()) as Awaited<ReturnType<typeof makeBackup>>;
      const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chit-fund-backup-${todayIso()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ kind: 'ok', text: `Backup saved: ${describeCounts(file.counts)}.` });
    } catch (e) {
      setMessage({ kind: 'error', text: `Backup failed: ${(e as Error).message}` });
    } finally {
      setBusy('');
    }
  }

  async function restore(f: File) {
    setMessage(null);
    let file: BackupFile;
    let raw: { tables: unknown };
    try {
      const text = await f.text();
      file = readBackup(text);
      raw = JSON.parse(text);
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
      return;
    }
    const now = await currentTables();
    const nowCounts = Object.fromEntries(BACKUP_TABLES.map((t) => [t, now[t].length])) as BackupFile['counts'];
    const when = file.exportedAt ? new Date(file.exportedAt).toLocaleString('en-IN') : 'an unknown date';
    const ok = await askConfirm({
      title: 'Restore this backup?',
      message: <>Backup from {when} has: {describeCounts(file.counts)}.<br /><br />This <strong>replaces everything</strong> on the office PC, for every user: {describeCounts(nowCounts)} will be removed.</>,
      note: 'Tip: take a Backup of the current data first if you might need it.',
      confirmLabel: 'Restore',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy('restore');
    try {
      await api.restore(raw.tables); // replaced on the office PC in one step; every screen updates
      setMessage({ kind: 'ok', text: `Restored: ${describeCounts(file.counts)}.` });
    } catch (e) {
      setMessage({ kind: 'error', text: `Restore failed, nothing was changed: ${(e as Error).message}` });
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="card" style={{ maxWidth: 760, marginTop: 24 }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><DatabaseBackup size={22} aria-hidden /> Your data</h2>
      <p style={{ marginTop: 0 }}>
        All data is kept in <strong>one database on the office PC</strong>. The desktop app and every browser on this PC or the office Wi-Fi
        see the same data, and changes appear on every open screen straight away.
      </p>
      <p className="muted">
        Use <strong>Backup</strong> to download everything (groups, contacts, members, payments, payouts, attached files and settings) as one file
        and keep it somewhere safe, for example on a USB drive. <strong>Restore</strong> replaces everything on the office PC with a backup file.
      </p>
      <div className="toolbar-actions" style={{ marginTop: 16 }}>
        <button type="button" className="btn btn-secondary" disabled={busy !== ''} onClick={backup}>
          <Download size={16} aria-hidden /> {busy === 'backup' ? 'Preparing…' : 'Backup (download)'}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy !== ''} onClick={() => input.current?.click()}>
          <Upload size={16} aria-hidden /> {busy === 'restore' ? 'Restoring…' : 'Restore (from file)'}
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) restore(f);
            e.target.value = '';
          }}
        />
      </div>
      {message && <div className={message.kind === 'ok' ? 'import-summary' : 'error'} role="status">{message.text}</div>}
      <AutoCopies />
    </div>
  );
}

/** The office PC's automatic copies (one a day, and one before every restore). */
function AutoCopies() {
  const [info, setInfo] = useState<{ backupDir: string | null; backups: { name: string; size: number; at: number }[] } | null>(null);
  useEffect(() => {
    api.info().then(setInfo, () => setInfo(null));
  }, []);
  if (!info?.backupDir) return null;
  const latest = info.backups[0];
  return (
    <div className="auto-copies">
      <strong>Automatic copies</strong>
      <span className="muted">
        {latest
          ? ` Latest ${new Date(latest.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} (${formatSize(latest.size)}) · ${info.backups.length} kept on the office PC in ${info.backupDir}.`
          : ` One copy of everything is made each day on the office PC (${info.backupDir}).`}{' '}
        The last 7 daily copies are kept, plus one made just before every restore.
      </span>
    </div>
  );
}
