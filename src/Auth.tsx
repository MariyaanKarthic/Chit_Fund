import { useState, useSyncExternalStore } from 'react';
import { KeyRound, LogIn, ServerCrash, ShieldCheck, X } from 'lucide-react';
import { api, dismiss, getNotices, subscribeNotices } from './data/api';
import type { ConnectionState } from './data/sync';

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <img src="./brand/nila-chit-horizontal.svg" alt="Nila Chit" className="auth-logo" />
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** First start: choose the admin password (only possible on the office PC itself). */
export function SetupScreen() {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = again !== '' && pw !== again;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return setError('Use at least 8 characters.');
    if (pw !== again) return setError('The two passwords are different.');
    setBusy(true);
    setError('');
    try {
      await api.setup(pw);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Set the admin password">
      <p className="muted">Nila Chit keeps your data on this office PC. Choose a password for opening Nila Chit in a browser on this PC or on the office Wi-Fi. The desktop app on this PC logs in by itself.</p>
      <form onSubmit={submit} className="auth-form">
        <label>New password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required minLength={8} /></label>
        <label>Type it again<input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required /></label>
        {mismatch && <div className="field-note">The two passwords are different.</div>}
        {error && <div className="error">{error}</div>}
        <button type="submit" className="btn btn-primary" disabled={busy || pw.length < 8 || pw !== again}><ShieldCheck size={18} aria-hidden /> Save password and start</button>
      </form>
      <p className="muted small">Write it down somewhere safe. Use at least 8 characters.</p>
    </AuthCard>
  );
}

/** Browsers on this PC or the office Wi-Fi log in with the admin password. */
export function LoginScreen() {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(pw);
    } catch (err) {
      setError((err as Error).message);
      setPw('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Log in">
      <p className="muted">Enter the admin password set on the office PC.</p>
      <form onSubmit={submit} className="auth-form">
        <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required /></label>
        {error && <div className="error">{error}</div>}
        <button type="submit" className="btn btn-primary" disabled={busy || !pw}><LogIn size={18} aria-hidden /> Log in</button>
      </form>
    </AuthCard>
  );
}

export function StartingScreen() {
  return (
    <div className="auth-page">
      <div className="auth-card auth-starting">
        <img src="./brand/nila-chit-icon.svg" alt="" width={56} height={56} />
        <p className="muted">Connecting to the office PC…</p>
      </div>
    </div>
  );
}

/** Shown while the office PC cannot be reached: the last data is shown; receipts can still be entered (kept on this phone). */
export function ConnectionBanner({ state }: { state: ConnectionState }) {
  if (state !== 'offline') return null;
  return (
    <div className="conn-banner" role="alert">
      <ServerCrash size={18} aria-hidden />
      <span><strong>Not connected to the office PC.</strong> You are seeing the last data received. You can still record receipts: they are kept on this phone and sent by themselves when the connection is back. Other changes need the connection.</span>
    </div>
  );
}

/** Error messages from saves (e.g. "Not connected… Nothing was saved"). */
export function Notices() {
  const notices = useSyncExternalStore(subscribeNotices, getNotices);
  if (!notices.length) return null;
  return (
    <div className="notices" role="status" aria-live="polite">
      {notices.map((n) => (
        <div key={n.id} className="notice">
          <KeyRound size={16} aria-hidden className="notice-icon" />
          <span>{n.text}</span>
          <button type="button" aria-label="Close message" onClick={() => dismiss(n.id)}><X size={16} aria-hidden /></button>
        </div>
      ))}
    </div>
  );
}
