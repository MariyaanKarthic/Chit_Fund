import { useRef, useState } from 'react';
import { askConfirm } from './alerts';
import { Camera, Upload } from 'lucide-react';
import Avatar from './Avatar';
import ImageCropperModal from './ImageCropper';
import { db, nextSortOrder, type Contact } from './db';
import { normalisePhone } from './import/contacts';
import Modal from './Modal';
import { api } from './data/api';

export const formField = <F extends Record<string, string>>(
  f: F,
  set: (f: F) => void,
  key: keyof F & string,
  placeholder: string,
  opts: { required?: boolean; type?: string } = {},
) => (
  <input
    value={f[key]}
    type={opts.type ?? 'text'}
    placeholder={placeholder}
    required={opts.required}
    onChange={(e) => set({ ...f, [key]: e.target.value })}
  />
);

type ContactForm = { name: string; phone: string; email: string; address: string; nominee: string; idProof: string };
const emptyContact: ContactForm = { name: '', phone: '', email: '', address: '', nominee: '', idProof: '' };

const cleanContact = (f: ContactForm) => ({
  name: f.name.trim(),
  phone: f.phone.trim(),
  email: f.email.trim(),
  address: f.address.trim(),
  nominee: f.nominee.trim() || undefined,
  idProof: f.idProof.trim() || undefined,
});

/** Asks before saving a contact whose phone (after +91/spaces are removed) another contact already has. */
export async function confirmIfDuplicatePhone(phone: string, exceptId?: number): Promise<boolean> {
  const p = normalisePhone(phone);
  if (!p) return true;
  const same = await db.contacts.filter((c) => c.id !== exceptId && normalisePhone(c.phone) === p).first();
  return !same || askConfirm({ title: 'Same phone number', message: <><strong>{same.name}</strong> already has phone {same.phone}. Save another contact with the same number?</>, confirmLabel: 'Save anyway' });
}

/**
 * Add contact / Edit contact popup.
 * Editing also updates the name, phone and email on the contact's member rows.
 * onSaved gets the contact id after it is saved (used to add a new contact straight into a group).
 */
export default function ContactDialog({
  contact,
  onClose,
  onSaved,
  saveLabel,
}: {
  contact?: Contact;
  onClose: () => void;
  onSaved?: (id: number) => void | Promise<void>;
  saveLabel?: string;
}) {
  const initial: ContactForm = contact
    ? { name: contact.name, phone: contact.phone, email: contact.email, address: contact.address, nominee: contact.nominee ?? '', idProof: contact.idProof ?? '' }
    : emptyContact;
  const [form, setForm] = useState<ContactForm>(initial);
  const [photo, setPhoto] = useState<string | null>(contact?.photo ?? null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const dirty = (Object.keys(initial) as (keyof ContactForm)[]).some((k) => form[k] !== initial[k]) || photo !== (contact?.photo ?? null);

  const requestClose = async () => {
    if (!dirty || (await askConfirm({ title: 'Discard changes?', message: 'The changes you made to this contact will be lost.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' }))) onClose();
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
    if (busy || !form.name.trim()) return;
    const f = cleanContact(form);
    const phoneChanged = !contact || normalisePhone(f.phone) !== normalisePhone(contact.phone);
    if (phoneChanged && !(await confirmIfDuplicatePhone(f.phone, contact?.id))) return;
    setBusy(true);
    try {
      let id: number;
      if (contact) {
        id = contact.id!;
        await api.updateContact(id, { ...f, photo: photo || undefined }); // also updates their member rows
      } else {
        id = (await api.put('contacts', { ...f, photo: photo || undefined, createdAt: Date.now(), sortOrder: nextSortOrder() })).id;
      }
      await onSaved?.(id);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal title={contact ? 'Edit contact' : 'Add contact'} onRequestClose={requestClose}>
        <form onSubmit={save}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20, padding: '12px 16px', background: 'var(--surface-soft)', borderRadius: 'var(--r-md)' }}>
            <div style={{ position: 'relative', cursor: 'pointer' }} onClick={() => fileInputRef.current?.click()} title="Change avatar photo">
              <Avatar name={form.name || contact?.name || '?'} photo={photo} size={64} />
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
            <label>ID proof{formField(form, setForm, 'idProof', 'e.g. Aadhaar last 4 digits')}</label>
          </div>
          {contact && <p className="muted small" style={{ margin: '12px 0 0' }}>Name, phone, email and photo changes also update this contact in every group.</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-utility" onClick={requestClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !form.name.trim()}>{saveLabel ?? 'Save'}</button>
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
