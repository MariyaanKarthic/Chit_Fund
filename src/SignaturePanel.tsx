import { useRef, useState } from 'react';
import { PenLine, Trash2, Upload } from 'lucide-react';
import { useCompany } from './data';
import { api } from './data/api';
import { askConfirm } from './alerts';
import { prepareSignature } from './signature';

/** Settings → Receiver's signature, printed at the bottom right of every receipt. */
export default function SignaturePanel() {
  const company = useCompany();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameValue = name ?? company.receiverName ?? '';

  const save = (changes: { receiverSignature?: string; receiverName?: string }) => api.put('settings', { ...company, key: 'company', ...changes });

  async function upload(file?: File) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      await save({ receiverSignature: await prepareSignature(file) });
    } catch (e) {
      setError((e as Error).message || 'This image could not be read. Use a JPG or PNG photo of the signature.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove() {
    if (!(await askConfirm({ title: 'Remove the signature?', message: 'Receipts will show an empty line for the receiver to sign by hand.', confirmLabel: 'Remove', tone: 'danger' }))) return;
    await save({ receiverSignature: '' });
  }

  return (
    <div className="card sign-panel" style={{ maxWidth: 640, marginTop: 24 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
        <PenLine size={18} aria-hidden /> Receiver's signature
      </h2>
      <p className="muted" style={{ margin: '0 0 16px', fontSize: 14 }}>Printed at the bottom right of every receipt. Members do not sign receipts.</p>

      <div className="sign-preview">
        {company.receiverSignature ? <img src={company.receiverSignature} alt="Receiver's signature" /> : <span className="muted">No signature yet</span>}
      </div>

      <div className="sign-actions">
        <button type="button" className="btn btn-utility" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload size={15} aria-hidden /> {company.receiverSignature ? 'Replace signature' : 'Upload signature'}
        </button>
        {company.receiverSignature && (
          <button type="button" className="btn btn-utility btn-danger-ghost" onClick={remove} disabled={busy}>
            <Trash2 size={15} aria-hidden /> Remove
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      <div className="field-note" style={{ paddingBottom: 0, marginTop: 8 }}>Use a clear photo or scan of the signature on white paper. The paper is removed automatically.</div>
      {error && <div className="field-error">{error}</div>}

      <form
        className="sign-name"
        onSubmit={async (e) => {
          e.preventDefault();
          await save({ receiverName: nameValue.trim() });
          setName(null);
        }}
      >
        <label>Name under the signature (optional)<input value={nameValue} placeholder="e.g. Manager" onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" className="btn btn-utility" disabled={name === null || nameValue.trim() === (company.receiverName ?? '')}>Save name</button>
      </form>
    </div>
  );
}
