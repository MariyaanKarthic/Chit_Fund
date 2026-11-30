import { useEffect, useState } from 'react';
import { KeyRound, LogOut, Wifi } from 'lucide-react';
import { api } from './data/api';

const inDesktopApp = () => /Electron/i.test(navigator.userAgent);

/** Where the shared data lives, how other devices connect, and the admin password. */
export default function AccountPanel() {
  const [info, setInfo] = useState<{ urls: string[]; local: string; dbPath: string } | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.info().then(setInfo).catch(() => undefined);
  }, []);

  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < 8) return setMsg({ ok: false, text: 'Use at least 8 characters.' });
    if (next !== again) return setMsg({ ok: false, text: 'The two new passwords are different.' });
    setBusy(true);
    setMsg(null);
    try {
      await api.changePassword(current, next);
      setMsg({ ok: true, text: 'Password changed. Other browsers that were logged in must log in again.' });
      setCurrent('');
      setNext('');
      setAgain('');
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 760, marginTop: 24 }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Wifi size={22} aria-hidden /> Office PC and login</h2>
      {info && (
        <>
          <p style={{ marginTop: 0 }}>Open Nila Chit on other computers or phones on the office Wi-Fi at:</p>
          <ul className="addr-list">
            {info.urls.map((u) => <li key={u}><code>{u}</code></li>)}
            <li className="muted">On this PC: <code>{info.local}</code></li>
          </ul>
          <p className="muted small">Data file on the office PC: <code>{info.dbPath}</code>. The office PC must be on, with Nila Chit running, for other devices to connect. If another device cannot connect, allow Nila Chit (Electron) or Node.js through Windows Firewall for private networks.</p>
        </>
      )}

      <form onSubmit={change} className="modal-grid" style={{ marginTop: 16 }}>
        <label className="span-2">Current password<input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label>New password<input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} /></label>
        <label>Type it again<input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required /></label>
        <div className="span-2 toolbar-actions">
          <button type="submit" className="btn btn-secondary" disabled={busy || !current || next.length < 8 || next !== again}><KeyRound size={16} aria-hidden /> Change password</button>
          {!inDesktopApp() && <button type="button" className="btn btn-utility" onClick={() => api.logout()}><LogOut size={16} aria-hidden /> Log out</button>}
        </div>
      </form>
      {msg && <div className={msg.ok ? 'import-summary' : 'error'} role="status">{msg.text}</div>}
    </div>
  );
}
