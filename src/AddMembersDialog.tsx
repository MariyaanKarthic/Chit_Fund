import { useState } from 'react';
import { Check, Minus, Plus, Search, UserPlus } from 'lucide-react';
import Modal from './Modal';
import Avatar from './Avatar';
import ContactDialog from './ContactDialog';
import { api } from './data/api';
import { nextSortOrder, type ChitGroup, type Contact, type Member } from './db';

/**
 * "Add members" popup: tick one or more contacts, set how many chits each takes, and add them together.
 * One person may hold several chits in a group; each chit is its own ticket (pays and wins on its own).
 * The total of chits can't go over the free seats. "New contact" creates one and ticks it.
 */
export default function AddMembersDialog({ group, members, contacts, onClose }: { group: ChitGroup; members: Member[]; contacts: Contact[]; onClose: () => void }) {
  const seatsLeft = Math.max(0, group.settings.members - members.length);
  const held = (contactId: number) => members.filter((m) => m.contactId === contactId).length;
  const [query, setQuery] = useState('');
  const [chits, setChits] = useState<Map<number, number>>(new Map()); // contact id -> no. of chits (in tick order)
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const total = [...chits.values()].reduce((a, b) => a + b, 0);
  const left = seatsLeft - total;
  const q = query.trim().toLowerCase();
  const shown = contacts.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q) || (c.email ?? '').toLowerCase().includes(q));

  const toggle = (id: number) =>
    setChits((m) => {
      const next = new Map(m);
      if (next.has(id)) next.delete(id);
      else if (left > 0) next.set(id, 1);
      return next;
    });
  const setCount = (id: number, n: number) =>
    setChits((m) => {
      const cur = m.get(id) ?? 0;
      const max = cur + (seatsLeft - [...m.values()].reduce((a, b) => a + b, 0));
      const next = new Map(m);
      next.set(id, Math.max(1, Math.min(max, Math.floor(n) || 1)));
      return next;
    });

  async function save() {
    if (busy || total === 0) return;
    setBusy(true);
    try {
      // One step on the office PC: every chit gets its own next free ticket, all together or none.
      const byId = new Map(contacts.map((c) => [c.id!, c]));
      const rows = [...chits.entries()].flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)!));
      await api.addMembers(
        rows.map((c, i) => ({
          groupId: group.id!,
          contactId: c.id!,
          name: c.name.trim(),
          phone: (c.phone ?? '').trim(),
          email: (c.email ?? '').trim(),
          address: (c.address ?? '').trim(),
          nominee: c.nominee?.trim() || undefined,
          photo: c.photo,
          wonMonth: null,
          createdAt: Date.now() + i,
          sortOrder: nextSortOrder() + i,
        })),
      );
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const label = total === 0 ? 'Add members' : `Add ${total} ${total === 1 ? 'chit' : 'chits'}${chits.size > 1 || total > 1 ? ` (${chits.size} ${chits.size === 1 ? 'person' : 'people'})` : ''}`;

  return (
    <Modal title={`Add members · ${group.name}`} onRequestClose={onClose} wide>
      <div className="addm-head">
        <span className="addm-seats">
          <strong>{left}</strong> of {seatsLeft} free {seatsLeft === 1 ? 'seat' : 'seats'} left
        </span>
        <button type="button" className="btn btn-utility btn-sm btn-icon" onClick={() => setCreating(true)} disabled={left <= 0}>
          <UserPlus size={15} aria-hidden /> New contact
        </button>
      </div>
      <label className="addm-search">
        <Search size={16} aria-hidden />
        <input type="search" value={query} placeholder="Search contacts by name, phone or email" aria-label="Search contacts" data-autofocus onChange={(e) => setQuery(e.target.value)} />
      </label>

      <ul className="addm-list" role="listbox" aria-multiselectable="true" aria-label="Contacts">
        {shown.slice(0, 200).map((c) => {
          const n = chits.get(c.id!);
          const on = n !== undefined;
          const disabled = !on && left <= 0;
          const already = held(c.id!);
          return (
            <li key={c.id} className={`addm-row ${on ? 'on' : ''}`}>
              <button type="button" role="option" aria-selected={on} className={`addm-item ${on ? 'on' : ''}`} disabled={disabled} onClick={() => toggle(c.id!)} title={disabled ? 'No free seats left' : undefined}>
                <span className="addm-check" aria-hidden>{on && <Check size={14} strokeWidth={3} />}</span>
                <Avatar name={c.name} photo={c.photo} size={32} />
                <span className="addm-name">
                  <strong>{c.name}</strong>
                  <span className="muted small">
                    {[c.phone, c.email].filter(Boolean).join(' · ') || 'No phone'}
                    {already > 0 && <span className="addm-held"> · already has {already} {already === 1 ? 'chit' : 'chits'} here</span>}
                  </span>
                </span>
              </button>
              {on && (
                <div className="addm-count" aria-label={`No. of chits for ${c.name}`}>
                  <span className="muted small">No. of chits</span>
                  <button type="button" className="addm-step" aria-label="One less chit" disabled={n! <= 1} onClick={() => setCount(c.id!, n! - 1)}><Minus size={14} aria-hidden /></button>
                  <input inputMode="numeric" value={n} aria-label={`No. of chits for ${c.name}`} onChange={(e) => setCount(c.id!, Number(e.target.value))} />
                  <button type="button" className="addm-step" aria-label="One more chit" disabled={left <= 0} onClick={() => setCount(c.id!, n! + 1)}><Plus size={14} aria-hidden /></button>
                </div>
              )}
            </li>
          );
        })}
        {shown.length === 0 && <li className="muted addm-empty">No contacts match “{query}”.</li>}
        {shown.length > 200 && <li className="muted addm-empty">Showing the first 200. Type to narrow the list.</li>}
      </ul>

      <div className="modal-actions">
        <span className="muted modal-total">{total ? 'Each chit gets its own ticket, paid and won separately.' : 'Tick one or more contacts'}</span>
        <button type="button" className="btn btn-utility" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy || total === 0} onClick={save}>
          {busy ? 'Adding…' : label}
        </button>
      </div>

      {creating && (
        <ContactDialog
          saveLabel="Save and tick"
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            setChits((m) => (m.has(id) || [...m.values()].reduce((a, b) => a + b, 0) >= seatsLeft ? m : new Map(m).set(id, 1)));
          }}
        />
      )}
    </Modal>
  );
}
