import Dexie, { type EntityTable } from 'dexie';
import type { PayMode } from './engine/collections';
import type { ChitSettings } from './engine/schedule';

// Local database on this computer. Works offline; online sync comes later.
export interface ChitGroup {
  id?: number;
  name: string;
  chitValue: number;
  startDate: string; // YYYY-MM-DD
  settings: ChitSettings;
  lateFeePerWeek?: number; // ₹ per week a payment is late after the 10th (0 = none)
  createdAt: number;
}

// A person in the company's address book. Pick one when adding a member to a group.
export interface Contact {
  id?: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  nominee?: string;
  idProof?: string; // e.g. Aadhaar last 4 digits
  photo?: string; // 1:1 image data URL or avatar
  createdAt: number;
  sortOrder?: number; // manual row order set by drag and drop
}

// A member holds one ticket in one group.
export interface Member {
  id?: number;
  groupId: number;
  ticketNo: number; // 1..N, unique within the group
  name: string;
  phone: string;
  address: string;
  nominee?: string;
  email?: string;
  contactId?: number; // the contact this member was picked from, if any
  wonMonth: number | null; // month they took the chit; null until then
  status?: 'active' | 'stopped'; // stopped paying: their payout waits until the chit ends
  photo?: string; // 1:1 image data URL or avatar
  createdAt: number;
  sortOrder?: number; // manual row order set by drag and drop
}

/** Money received from a member towards one month. */
export interface Payment {
  id?: number;
  groupId: number;
  memberId: number;
  month: number;
  amount: number; // towards the month's due
  lateFee: number; // on top of the due
  paidOn: string; // YYYY-MM-DD
  mode: PayMode;
  reference: string;
  receiptNo: string; // R-000001, sequential, never reused
  note: string;
  payoutId?: number; // set when this was deducted from a payout
  createdAt: number;
  editedAt?: number; // last time the admin edited it
  /** Set on receipts entered on a phone while offline: lets the office PC ignore the same receipt sent twice. */
  clientRef?: string;
  /** Only on this phone: entered offline, not yet saved on the office PC (receiptNo is PENDING-n). */
  pending?: boolean;
}

/**
 * A receipt entered on this phone while the office PC could not be reached. Kept only on this device
 * until it is sent; the office PC then gives it its real receipt number.
 */
export interface OutboxEntry {
  id?: number;
  tempNo: string; // PENDING-1
  /** One receipt, or this month + an advance for the next month (saved together). */
  payments: Omit<Payment, 'id' | 'receiptNo'>[];
  /** Files attached to the first receipt. */
  files: { name: string; type: string; blob: Blob }[];
  /** waiting: sent automatically · review: looks like a double entry, the admin decides · failed: the office PC refused it */
  status: 'waiting' | 'review' | 'failed';
  problem?: string;
  createdAt: number;
}

/** Money paid out for a month: to the winning member, or to the organiser in the organiser month. */
export interface Payout {
  id?: number;
  groupId: number;
  memberId: number | null; // null = organiser
  month: number;
  gross: number;
  deductions: number; // unpaid dues taken out of the payout
  netPaid: number;
  paidOn: string;
  mode: PayMode;
  reference: string;
  promissoryNoteSigned: boolean;
  guarantor: string;
  note: string;
  voucherNo: string; // P-000001
  createdAt: number;
  /** Each deduction line: this chit's unpaid dues, another chit's instalment, or any other reason (borrowed money…). */
  deductionItems?: { kind: 'dues' | 'instalment' | 'other'; reason: string; amount: number; memberId?: number; groupId?: number; month?: number }[];
}

/** A file kept with a payment (UPI screenshot, cheque photo) or a payout (signed promissory note scan). */
export interface Attachment {
  id?: number;
  paymentId?: number;
  payoutId?: number;
  name: string;
  type: string;
  size: number;
  /** File content, kept on this device once it has been opened (fetched from the office PC on demand). */
  blob?: Blob;
  createdAt: number;
}

export interface CompanySettings {
  key: 'company';
  name: string;
  address: string;
  phone: string;
  /** Company / admin WhatsApp number used for "WhatsApp Admin" and when a member has no phone. Empty = none. */
  whatsappNumber?: string;
  /** Country calling code for the WhatsApp number and the default for member phones, e.g. "91". */
  whatsappCountryCode?: string;
  /** Receiver's signature printed on receipts (PNG data URL, transparent background). Empty = none. */
  receiverSignature?: string;
  /** Optional name printed under the receiver's signature. */
  receiverName?: string;
}

export const db = new Dexie('chit-fund') as Dexie & {
  groups: EntityTable<ChitGroup, 'id'>;
  members: EntityTable<Member, 'id'>;
  contacts: EntityTable<Contact, 'id'>;
  payments: EntityTable<Payment, 'id'>;
  payouts: EntityTable<Payout, 'id'>;
  counters: EntityTable<{ name: string; value: number }, 'name'>;
  settings: EntityTable<CompanySettings, 'key'>;
  attachments: EntityTable<Attachment, 'id'>;
  outbox: EntityTable<OutboxEntry, 'id'>;
};

db.version(1).stores({
  groups: '++id, name, createdAt',
});

db.version(2).stores({
  groups: '++id, name, createdAt',
  members: '++id, groupId, name, phone, ticketNo',
});

db.version(3).stores({
  groups: '++id, name, createdAt',
  members: '++id, groupId, contactId, name, phone, ticketNo',
  contacts: '++id, name, phone, email',
});

// Version 4: manual row order for the Contacts and Members tables.
db.version(4)
  .stores({
    groups: '++id, name, createdAt',
    members: '++id, groupId, contactId, name, phone, ticketNo, sortOrder',
    contacts: '++id, name, phone, email, sortOrder',
  })
  .upgrade(async (tx) => {
    const byName = new Intl.Collator(['ta', 'en'], { numeric: true, sensitivity: 'base' });
    const contacts = await tx.table<Contact>('contacts').toArray();
    contacts.sort((a, b) => byName.compare(a.name, b.name));
    for (const [i, c] of contacts.entries()) await tx.table('contacts').update(c.id!, { sortOrder: i });
    const members = await tx.table<Member>('members').toArray();
    members.sort((a, b) => a.groupId - b.groupId || a.ticketNo - b.ticketNo);
    for (const [i, m] of members.entries()) await tx.table('members').update(m.id!, { sortOrder: i });
  });

// Version 5: collections and payouts.
db.version(5).stores({
  groups: '++id, name, createdAt',
  members: '++id, groupId, contactId, name, phone, ticketNo, sortOrder',
  contacts: '++id, name, phone, email, sortOrder',
  payments: '++id, groupId, memberId, month, paidOn, receiptNo, payoutId, [groupId+month]',
  payouts: '++id, groupId, memberId, month, paidOn, [groupId+month]',
  counters: 'name',
  settings: 'key',
});

// Version 6: files attached to payments and payouts.
db.version(6).stores({
  groups: '++id, name, createdAt',
  members: '++id, groupId, contactId, name, phone, ticketNo, sortOrder',
  contacts: '++id, name, phone, email, sortOrder',
  payments: '++id, groupId, memberId, month, paidOn, receiptNo, payoutId, [groupId+month]',
  payouts: '++id, groupId, memberId, month, paidOn, [groupId+month]',
  counters: 'name',
  settings: 'key',
  attachments: '++id, paymentId, payoutId, createdAt',
});

// Version 7: receipts entered on a phone while the office PC could not be reached.
db.version(7).stores({
  groups: '++id, name, createdAt',
  members: '++id, groupId, contactId, name, phone, ticketNo, sortOrder',
  contacts: '++id, name, phone, email, sortOrder',
  payments: '++id, groupId, memberId, month, paidOn, receiptNo, payoutId, [groupId+month]',
  payouts: '++id, groupId, memberId, month, paidOn, [groupId+month]',
  counters: 'name',
  settings: 'key',
  attachments: '++id, paymentId, payoutId, createdAt',
  outbox: '++id, createdAt',
});

/** Order for new rows: after everything already there. */
export const nextSortOrder = () => Date.now();

/** Saves a new manual order: the given ids get sortOrder 0, 1, 2, … */
export async function saveRowOrder(table: 'contacts' | 'members', ids: number[]) {
  await db.transaction('rw', db.table(table), async () => {
    for (const [i, id] of ids.entries()) await db.table(table).update(id, { sortOrder: i });
  });
}

/** Rows in manual order (rows without one go last, by creation time). */
export const byManualOrder = <R extends { sortOrder?: number; createdAt: number }>(a: R, b: R) =>
  (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) || a.createdAt - b.createdAt;

/** Lowest ticket number from 1 that no member of the group holds yet. */
export function nextTicketNo(members: Pick<Member, 'ticketNo'>[]): number {
  const taken = new Set(members.map((m) => m.ticketNo));
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}
