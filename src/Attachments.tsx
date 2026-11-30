import { Download, ExternalLink, Paperclip, Pencil, Trash2 } from 'lucide-react';
import { askConfirm } from './alerts';
import { api } from './data/api';
import { IconAction, IconActions } from './ui';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ATTACHMENT_ACCEPT, attachmentProblem, formatSize, isImage, isPdf } from './attachmentRules';
import { db, type Attachment } from './db';
import { getAttachmentBlob } from './data/sync';
import Modal from './Modal';

/** Object URL for a blob, revoked when no longer needed. */
function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function Thumb({ blob, type, name }: { blob: Blob | undefined; type: string; name: string }) {
  const url = useObjectUrl(blob);
  return isImage(type) ? (url ? <img className="att-thumb" src={url} alt={name} /> : <span className="att-thumb" />) : <span className="att-thumb att-file">{isPdf(type, name) ? 'PDF' : 'FILE'}</span>;
}

/** The file's content, fetched from the office PC the first time it is shown (then kept on this device). */
function useAttachmentBlob(a: Attachment | null, wanted = true) {
  const [blob, setBlob] = useState<Blob | undefined>(a?.blob);
  useEffect(() => {
    if (!a || !wanted) return;
    if (a.blob) {
      setBlob(a.blob);
      return;
    }
    let alive = true;
    getAttachmentBlob(a.id!).then((b) => alive && setBlob(b));
    return () => {
      alive = false;
    };
  }, [a?.id, a?.blob, wanted]);
  return blob;
}

/** Thumbnail of a saved file: only photos fetch their content. */
function SavedThumb({ item }: { item: Attachment }) {
  const blob = useAttachmentBlob(item, isImage(item.type));
  return <Thumb blob={blob} type={item.type} name={item.name} />;
}

/** Choose files before saving: drag and drop or browse, with thumbnails and remove. */
export function AttachmentPicker({ files, onChange, label = 'Attach files' }: { files: File[]; onChange: (files: File[]) => void; label?: string }) {
  const [problems, setProblems] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function add(list: FileList | File[]) {
    const ok: File[] = [];
    const bad: string[] = [];
    for (const f of Array.from(list)) {
      const p = attachmentProblem(f);
      if (p) bad.push(p);
      else if (!files.some((x) => x.name === f.name && x.size === f.size)) ok.push(f);
    }
    setProblems(bad);
    if (ok.length) onChange([...files, ...ok]);
  }

  return (
    <div className="att-picker span-2">
      <div className="att-label">{label} <span className="muted small">Photos or PDF, up to 5 MB each</span></div>
      <div
        className={`att-drop ${over ? 'over' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <span className="att-drop-line"><Paperclip size={18} aria-hidden /> Drop files here or <u>browse</u></span>
        <span className="muted small">UPI screenshot, cheque photo, signed note…</span>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        hidden
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = '';
        }}
      />
      {problems.map((p) => <div key={p} className="error">{p}</div>)}
      {files.length > 0 && (
        <ul className="att-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`}>
              <Thumb blob={f} type={f.type} name={f.name} />
              <span className="att-name">{f.name}<span className="muted small">{formatSize(f.size)}</span></span>
              <button type="button" className="modal-close" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Files already saved with a payment or payout: open or download them. */
export function AttachmentList({ paymentId, payoutId, title = 'Attachments' }: { paymentId?: number; payoutId?: number; title?: string }) {
  const items = useLiveQuery(
    () => (paymentId !== undefined ? db.attachments.where('paymentId').equals(paymentId).toArray() : payoutId !== undefined ? db.attachments.where('payoutId').equals(payoutId).toArray() : Promise.resolve([] as Attachment[])),
    [paymentId, payoutId],
  );
  const [open, setOpen] = useState<Attachment | null>(null);
  const [renaming, setRenaming] = useState<Attachment | null>(null);
  if (!items || items.length === 0) return null;
  return (
    <div className="att-saved">
      <div className="att-label"><Paperclip size={15} aria-hidden /> {title} ({items.length})</div>
      <ul className="att-list">
        {items.map((a) => (
          <li key={a.id}>
            <button type="button" className="att-open" onClick={() => setOpen(a)} title={`Open ${a.name}`}>
              <SavedThumb item={a} />
            </button>
            <span className="att-name">{a.name}<span className="muted small">{formatSize(a.size)}</span></span>
            <IconActions>
              <IconAction icon={ExternalLink} label={`Open ${a.name}`} onClick={() => setOpen(a)} />
              <IconAction icon={Download} label={`Download ${a.name}`} onClick={() => download(a)} />
              <IconAction icon={Pencil} label={`Rename ${a.name}`} onClick={() => setRenaming(a)} />
              <IconAction icon={Trash2} tone="danger" label={`Remove ${a.name}`} onClick={() => removeFile(a)} />
            </IconActions>
          </li>
        ))}
      </ul>
      {open && <AttachmentViewer item={open} onClose={() => setOpen(null)} />}
      {renaming && <RenameFileDialog item={renaming} onClose={() => setRenaming(null)} />}
    </div>
  );
}

const extOf = (name: string) => name.match(/\.[A-Za-z0-9]{1,6}$/)?.[0] ?? '';

/** Rename an attached file. The extension is kept so the file still opens. */
function RenameFileDialog({ item, onClose }: { item: Attachment; onClose: () => void }) {
  const ext = extOf(item.name);
  const start = ext ? item.name.slice(0, -ext.length) : item.name;
  const [name, setName] = useState(start);
  const [busy, setBusy] = useState(false);
  const clean = name.trim();
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !clean || clean === start) return;
    setBusy(true);
    try {
      await api.renameAttachment(item.id!, clean + ext);
      onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Rename file" onRequestClose={onClose}>
      <form onSubmit={save}>
        <label className="span-2">File name
          <span className="att-rename">
            <input value={name} autoFocus maxLength={120} required onChange={(e) => setName(e.target.value)} />
            {ext && <span className="muted">{ext}</span>}
          </span>
        </label>
        <div className="modal-actions">
          <span className="modal-total" />
          <button type="button" className="btn btn-utility" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !clean || clean === start}>Save name</button>
        </div>
      </form>
    </Modal>
  );
}

/** Removes one attached file after asking (it is written in the History log). */
async function removeFile(a: Attachment) {
  if (!(await askConfirm({ title: 'Remove this file?', message: <>Remove <strong>{a.name}</strong>? The receipt or payout itself stays.</>, note: 'This cannot be undone.', confirmLabel: 'Remove file', tone: 'danger' }))) return;
  await api.deleteAttachment(a.id!);
}

async function download(a: Attachment) {
  const blob = a.blob ?? (await getAttachmentBlob(a.id!));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = a.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AttachmentViewer({ item, onClose }: { item: Attachment; onClose: () => void }) {
  const url = useObjectUrl(useAttachmentBlob(item));
  return (
    <Modal title={item.name} onRequestClose={onClose} wide>
      <div className="att-view">
        {!url ? <p className="muted">Loading…</p> : isImage(item.type) ? <img src={url} alt={item.name} /> : isPdf(item.type, item.name) ? <iframe src={url} title={item.name} /> : <p className="muted">This file cannot be shown here. Use Download.</p>}
      </div>
      <div className="modal-actions">
        <span className="muted modal-total">{formatSize(item.size)}</span>
        <button type="button" className="btn btn-utility" onClick={onClose}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => download(item)}>Download</button>
      </div>
    </Modal>
  );
}

/** Live count of attachments per payment and per payout, for 📎 markers in tables. */
export function useAttachmentCounts() {
  return useLiveQuery(async () => {
    const payments = new Map<number, number>();
    const payouts = new Map<number, number>();
    await db.attachments.each((a) => {
      if (a.paymentId !== undefined) payments.set(a.paymentId, (payments.get(a.paymentId) ?? 0) + 1);
      if (a.payoutId !== undefined) payouts.set(a.payoutId, (payouts.get(a.payoutId) ?? 0) + 1);
    });
    return { payments, payouts };
  }, []) ?? { payments: new Map<number, number>(), payouts: new Map<number, number>() };
}
