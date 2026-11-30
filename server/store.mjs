// Nila Chit data store on the office PC: one SQLite file (Node's built-in node:sqlite).
// Rows are kept as JSON documents per table, mirroring the app's tables, plus:
//  - a change log so every open screen can be told what changed (live updates),
//  - attachment files as BLOBs,
//  - users and sessions for the admin login.
// Everything here is synchronous (node:sqlite), so each operation batch runs as one atomic transaction.

import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { describeOp } from './audit.mjs';

export const TABLES = ['settings', 'counters', 'groups', 'contacts', 'members', 'payments', 'payouts', 'attachments'];
/** Tables whose rows are keyed by a text field instead of a numeric id. */
const KEY_FIELD = { settings: 'key', counters: 'name' };
const keyOf = (table, row) => String(row[KEY_FIELD[table] ?? 'id']);

/**
 * Money records and number counters change only through their own operations (addPayment, updatePayment,
 * movePayments, deletePayment, addPayout, restore …), which check the rules and save everything together.
 */
const PROTECTED_TABLES = new Set(['payments', 'payouts', 'counters', 'attachments']);
const GENERIC_OPS = new Set(['put', 'bulkPut', 'update', 'delete', 'bulkDelete']);

const SESSION_DAYS = 30;
const MIN_PASSWORD = 8;

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const pad6 = (n) => String(n).padStart(6, '0');

export function openStore(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, key));
    CREATE TABLE IF NOT EXISTS blobs (id INTEGER PRIMARY KEY, type TEXT NOT NULL DEFAULT '', data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS seqs (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, key TEXT NOT NULL, op TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, module TEXT NOT NULL, description TEXT NOT NULL, detail TEXT, performed_at INTEGER NOT NULL, performed_by TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (performed_at);
    CREATE INDEX IF NOT EXISTS audit_log_module ON audit_log (module, performed_at);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '');
  `);

  const q = {
    get: db.prepare('SELECT data FROM docs WHERE tbl = ? AND key = ?'),
    all: db.prepare('SELECT data FROM docs WHERE tbl = ?'),
    put: db.prepare('INSERT INTO docs (tbl, key, data) VALUES (?, ?, ?) ON CONFLICT (tbl, key) DO UPDATE SET data = excluded.data'),
    del: db.prepare('DELETE FROM docs WHERE tbl = ? AND key = ?'),
    clear: db.prepare('DELETE FROM docs WHERE tbl = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM docs'),
    seqGet: db.prepare('SELECT value FROM seqs WHERE name = ?'),
    seqSet: db.prepare('INSERT INTO seqs (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value'),
    log: db.prepare('INSERT INTO changes (tbl, key, op, at) VALUES (?, ?, ?, ?)'),
    lastSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM changes'),
    since: db.prepare('SELECT seq, tbl, key, op FROM changes WHERE seq > ? ORDER BY seq'),
    blobPut: db.prepare('INSERT INTO blobs (id, type, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET type = excluded.type, data = excluded.data'),
    blobGet: db.prepare('SELECT type, data FROM blobs WHERE id = ?'),
    blobDel: db.prepare('DELETE FROM blobs WHERE id = ?'),
    blobClear: db.prepare('DELETE FROM blobs'),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
    userByName: db.prepare('SELECT * FROM users WHERE name = ?'),
    userAdd: db.prepare('INSERT INTO users (name, salt, hash, created_at) VALUES (?, ?, ?, ?)'),
    userSetHash: db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?'),
    sessionAdd: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, label) VALUES (?, ?, ?, ?, ?)'),
    sessionGet: db.prepare('SELECT s.*, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE token_hash = ?'),
    sessionDel: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    sessionDelUser: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?'),
    sessionPurge: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    auditAdd: db.prepare('INSERT INTO audit_log (action, module, description, detail, performed_at, performed_by) VALUES (?, ?, ?, ?, ?, ?)'),
  };

  const listeners = new Set();
  let pending = []; // changes made inside the current batch, sent out after commit
  let auditPending = 0; // history entries added in the current batch

  // ---------- low-level document helpers (call inside a transaction) ----------

  const parse = (r) => (r ? JSON.parse(r.data) : undefined);
  const getRow = (table, key) => parse(q.get.get(table, String(key)));
  const allRows = (table) => q.all.all(table).map(parse);

  function nextId(table) {
    const cur = q.seqGet.get(`id:${table}`)?.value;
    let value = cur;
    if (value === undefined) {
      // first id for this table: continue after the highest existing id (e.g. after a restore)
      value = allRows(table).reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    }
    value += 1;
    q.seqSet.run(`id:${table}`, value);
    return value;
  }

  function bumpIdFloor(table, id) {
    if (typeof id !== 'number') return;
    const cur = q.seqGet.get(`id:${table}`)?.value ?? 0;
    if (id > cur) q.seqSet.run(`id:${table}`, id);
  }

  function writeRow(table, row) {
    if (!TABLES.includes(table)) throw new ApiError(400, `Unknown table ${table}`);
    const copy = { ...row };
    if (!KEY_FIELD[table]) {
      if (copy.id === undefined || copy.id === null) copy.id = nextId(table);
      else bumpIdFloor(table, Number(copy.id));
    } else if (!copy[KEY_FIELD[table]]) throw new ApiError(400, `${table} rows need a ${KEY_FIELD[table]}`);
    delete copy.blob; // files live in the blobs table
    const key = keyOf(table, copy);
    q.put.run(table, key, JSON.stringify(copy));
    q.log.run(table, key, 'put', Date.now());
    pending.push({ table, op: 'put', key, row: copy });
    return copy;
  }

  function deleteRow(table, key) {
    if (!TABLES.includes(table)) throw new ApiError(400, `Unknown table ${table}`);
    const k = String(key);
    if (!q.get.get(table, k)) return false;
    q.del.run(table, k);
    if (table === 'attachments') q.blobDel.run(Number(k));
    q.log.run(table, k, 'delete', Date.now());
    pending.push({ table, op: 'delete', key: k });
    return true;
  }

  function counterNext(name) {
    const row = getRow('counters', name) ?? { name, value: 0 };
    const next = { name, value: (Number(row.value) || 0) + 1 };
    writeRow('counters', next);
    return next.value;
  }

  // ---------- transactions ----------

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    const before = pending;
    pending = [];
    const auditBefore = auditPending;
    auditPending = 0;
    try {
      const result = fn();
      db.exec('COMMIT');
      const changes = pending;
      const audit = auditPending;
      pending = before;
      auditPending = auditBefore;
      if (changes.length || audit) {
        const seq = q.lastSeq.get().seq;
        for (const l of listeners) l({ seq, changes, ...(audit ? { audit } : {}) });
      }
      return { result, changes };
    } catch (e) {
      db.exec('ROLLBACK');
      pending = before;
      auditPending = auditBefore;
      throw e;
    }
  }

  // ---------- operations the app can ask for (one batch = one transaction) ----------

  const requireRow = (table, key, what) => {
    const r = getRow(table, key);
    if (!r) throw new ApiError(404, `${what} not found`);
    return r;
  };

  const OPS = {
    put: ({ table, row }) => writeRow(table, row),
    bulkPut: ({ table, rows }) => rows.map((r) => writeRow(table, r)),
    update: ({ table, id, changes }) => {
      // Cleared fields arrive as null (JSON has no undefined) and are stored as null.
      const cur = requireRow(table, id, `${table} ${id}`);
      return writeRow(table, { ...cur, ...changes, ...(KEY_FIELD[table] ? {} : { id: cur.id }) });
    },
    delete: ({ table, id }) => deleteRow(table, id),
    bulkDelete: ({ table, ids }) => ids.map((id) => deleteRow(table, id)),

    /** New payment with the next receipt number (R-000001, never reused). */
    addPayment: ({ payment }) => {
      // A receipt entered on a phone while the office PC could not be reached may be sent more than once
      // (e.g. the answer was lost on the way back): the same clientRef returns the receipt already saved.
      const clientRef = typeof payment.clientRef === 'string' && payment.clientRef ? payment.clientRef.slice(0, 80) : undefined;
      if (clientRef) {
        const saved = allRows('payments').find((p) => p.clientRef === clientRef);
        if (saved) return saved;
      }
      requireRow('members', payment.memberId, 'Member');
      const receiptNo = `R-${pad6(counterNext('receipt'))}`;
      return writeRow('payments', { ...payment, id: undefined, receiptNo, createdAt: payment.createdAt ?? Date.now() });
    },

    /**
     * Edit a collected payment. Only the money details change: the receipt number, member and month
     * stay as they are. Receipts made from a payout deduction are changed through that payout.
     */
    updatePayment: ({ id, changes = {} }) => {
      const cur = requireRow('payments', id, 'Payment');
      if (cur.payoutId !== undefined && cur.payoutId !== null) throw new ApiError(409, `${cur.receiptNo} was deducted from a payout and cannot be edited here.`);
      const next = { ...cur };
      for (const k of ['amount', 'lateFee', 'paidOn', 'mode', 'reference', 'note']) if (k in changes) next[k] = changes[k];
      next.amount = Number(next.amount);
      next.lateFee = Number(next.lateFee ?? 0);
      if (!Number.isFinite(next.amount) || next.amount <= 0) throw new ApiError(400, 'The amount must be more than zero.');
      if (!Number.isFinite(next.lateFee) || next.lateFee < 0) throw new ApiError(400, 'The late fee cannot be negative.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(next.paidOn))) throw new ApiError(400, 'Enter the date the payment was made.');
      next.reference = String(next.reference ?? '');
      next.note = String(next.note ?? '');
      next.editedAt = Date.now();
      return writeRow('payments', next);
    },

    /**
     * Move receipts to other months of the same chit (e.g. extra money becomes an advance for the next month).
     * All moves happen together. Receipts made from a payout deduction stay with their payout.
     */
    movePayments: ({ moves = [] }) => {
      if (!Array.isArray(moves) || moves.length === 0) throw new ApiError(400, 'Nothing to move.');
      return moves.map(({ id, month }) => {
        const cur = requireRow('payments', id, 'Payment');
        if (cur.payoutId !== undefined && cur.payoutId !== null) throw new ApiError(409, `${cur.receiptNo} was deducted from a payout and cannot be moved.`);
        const months = Number(getRow('groups', cur.groupId)?.settings?.months) || 0;
        const to = Number(month);
        if (!Number.isInteger(to) || to < 1 || to > months) throw new ApiError(400, `Month ${month} is not part of this chit (1 to ${months}).`);
        return writeRow('payments', { ...cur, month: to, editedAt: Date.now() });
      });
    },

    /** Cancel a receipt: the payment and its attached files are removed; the receipt number is never reused. */
    deletePayment: ({ id }) => {
      const cur = requireRow('payments', id, 'Payment');
      if (cur.payoutId !== undefined && cur.payoutId !== null) throw new ApiError(409, `${cur.receiptNo} was deducted from a payout and cannot be cancelled here.`);
      for (const a of allRows('attachments').filter((a) => a.paymentId === cur.id)) deleteRow('attachments', a.id);
      deleteRow('payments', cur.id);
      return { id: cur.id, receiptNo: cur.receiptNo };
    },

    /** New member: next free ticket number, refuses a full group or the same contact twice. */
    addMember: ({ member }) => {
      const group = requireRow('groups', member.groupId, 'Group');
      const current = allRows('members').filter((m) => m.groupId === member.groupId);
      if (current.length >= group.settings.members) throw new ApiError(409, `This group is full (${group.settings.members} members).`);
      // One person may hold several chits (tickets) in the same group: each chit is its own member row.
      const taken = new Set(current.map((m) => m.ticketNo));
      let ticketNo = 1;
      while (taken.has(ticketNo)) ticketNo++;
      return writeRow('members', { ...member, id: undefined, ticketNo, createdAt: member.createdAt ?? Date.now() });
    },

    /**
     * Payout with the next voucher number. Deductions taken out of it:
     *  - deductions: this chit's unpaid months, turned into receipts (oldest first);
     *  - items: extra lines. kind 'instalment' pays a month of one of the same person's chits (any group) as a
     *    receipt; kind 'other' is any other reason (borrowed money, …) and is only written on the payout.
     * The payout's total deduction and net paid are worked out here from those lines.
     */
    addPayout: ({ payout, deductions = [], items = [] }) => {
      const payee = payout.memberId !== null && payout.memberId !== undefined ? requireRow('members', payout.memberId, 'Member') : null;
      const existing = allRows('payouts').find((p) => p.groupId === payout.groupId && p.month === payout.month);
      if (existing) throw new ApiError(409, `A payout for month ${payout.month} is already recorded (${existing.voucherNo}).`);
      const money = (v) => Math.round(Number(v) * 100) / 100;
      const dues = (Array.isArray(deductions) ? deductions : []).map((d) => ({ month: Number(d.month), amount: money(d.amount) })).filter((d) => d.amount > 0);
      if (!payee && (dues.length || (Array.isArray(items) && items.length))) throw new ApiError(400, 'Deductions can only be taken from a member\'s payout.');
      const lines = (Array.isArray(items) ? items : []).map((it) => {
        const amount = money(it?.amount);
        if (!(amount > 0)) throw new ApiError(400, 'Enter an amount for each deduction.');
        if (it.kind === 'instalment') {
          const m = requireRow('members', it.memberId, 'Chit');
          if (m.id !== payee.id && (m.contactId === undefined || m.contactId === null || m.contactId !== payee.contactId)) throw new ApiError(400, `${m.name} is not the same person as ${payee.name}; only their own chits can be deducted.`);
          const g = requireRow('groups', m.groupId, 'Group');
          const month = Number(it.month);
          if (!Number.isInteger(month) || month < 1 || month > g.settings.months) throw new ApiError(400, `Choose a month from 1 to ${g.settings.months} for ${g.name}.`);
          return { kind: 'instalment', memberId: m.id, groupId: g.id, month, amount, reason: `Instalment · ${g.name} · ticket ${m.ticketNo} · month ${month}` };
        }
        const reason = String(it?.reason ?? '').trim().slice(0, 120);
        if (!reason) throw new ApiError(400, 'Enter a reason for each deduction.');
        return { kind: 'other', amount, reason };
      });
      const total = money(dues.reduce((a, d) => a + d.amount, 0) + lines.reduce((a, d) => a + d.amount, 0));
      const gross = money(payout.gross);
      if (total > gross) throw new ApiError(400, `The deductions (₹${total}) are more than the payout (₹${gross}).`);
      const duesTotal = money(dues.reduce((a, d) => a + d.amount, 0));
      const deductionItems = [
        ...(duesTotal > 0 ? [{ kind: 'dues', reason: dues.length === 1 ? `Unpaid dues · this chit · month ${dues[0].month}` : `Unpaid dues · this chit · months ${dues[0].month}–${dues[dues.length - 1].month}`, amount: duesTotal }] : []),
        ...lines,
      ];
      const voucherNo = `P-${pad6(counterNext('voucher'))}`;
      const saved = writeRow('payouts', { ...payout, id: undefined, gross, deductions: total, netPaid: money(gross - total), deductionItems, voucherNo, createdAt: payout.createdAt ?? Date.now() });
      const receipt = (memberId, groupId, month, amount) =>
        writeRow('payments', {
          groupId,
          memberId,
          month,
          amount,
          lateFee: 0,
          paidOn: payout.paidOn,
          mode: 'adjustment',
          reference: voucherNo,
          receiptNo: `R-${pad6(counterNext('receipt'))}`,
          note: groupId === payout.groupId && memberId === payout.memberId ? `Deducted from the month ${payout.month} payout` : `Deducted from ${payee.name}'s month ${payout.month} payout (${voucherNo})`,
          payoutId: saved.id,
          createdAt: Date.now(),
        });
      const receipts = [
        ...dues.map((d) => receipt(payout.memberId, payout.groupId, d.month, d.amount)),
        ...lines.filter((l) => l.kind === 'instalment').map((l) => receipt(l.memberId, l.groupId, l.month, l.amount)),
      ];
      return { payout: saved, receipts };
    },

    /** Edit a payout's details. The amounts, member, month and voucher number stay as they are. */
    updatePayout: ({ id, changes = {} }) => {
      const cur = requireRow('payouts', id, 'Payout');
      const next = { ...cur };
      for (const k of ['paidOn', 'mode', 'reference', 'note', 'guarantor', 'promissoryNoteSigned']) if (k in changes) next[k] = changes[k];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(next.paidOn))) throw new ApiError(400, 'Enter the date the payout was made.');
      next.reference = String(next.reference ?? '');
      next.note = String(next.note ?? '');
      next.guarantor = String(next.guarantor ?? '');
      next.promissoryNoteSigned = !!next.promissoryNoteSigned;
      next.editedAt = Date.now();
      return writeRow('payouts', next);
    },

    /** Cancel a payout: its deduction receipts and attached files go with it. The voucher number is never reused. */
    deletePayout: ({ id }) => {
      const cur = requireRow('payouts', id, 'Payout');
      const receipts = allRows('payments').filter((p) => p.payoutId === cur.id);
      const ids = new Set(receipts.map((p) => p.id));
      for (const a of allRows('attachments').filter((a) => a.payoutId === cur.id || ids.has(a.paymentId))) deleteRow('attachments', a.id);
      for (const p of receipts) deleteRow('payments', p.id);
      deleteRow('payouts', cur.id);
      return { id: cur.id, voucherNo: cur.voucherNo, receipts: receipts.map((p) => p.receiptNo) };
    },

    /** Rename an attached file (its extension is kept so it still opens). */
    renameAttachment: ({ id, name }) => {
      const cur = requireRow('attachments', id, 'File');
      const ext = (String(cur.name).match(/\.[A-Za-z0-9]{1,6}$/) ?? [''])[0];
      let base = String(name ?? '').replace(/[\x5c/:*?"<>|\u0000-\u001f]/g, '').trim();
      if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length).trim();
      if (!base) throw new ApiError(400, 'Enter a file name.');
      if (base.length > 120) throw new ApiError(400, 'The file name is too long (120 letters at most).');
      return writeRow('attachments', { ...cur, name: base + ext, editedAt: Date.now() });
    },

    /** Remove one attached file (row and stored file). */
    deleteAttachment: ({ id }) => {
      const cur = requireRow('attachments', id, 'File');
      deleteRow('attachments', cur.id);
      return { id: cur.id, name: cur.name };
    },

    /** Delete a whole group. Refused once any receipt or payout is recorded in it (money records are kept). */
    deleteGroup: ({ id }) => {
      const g = requireRow('groups', id, 'Group');
      const pays = allRows('payments').filter((p) => p.groupId === g.id).length;
      const outs = allRows('payouts').filter((p) => p.groupId === g.id).length;
      if (pays || outs) throw new ApiError(409, `${g.name} has ${pays} receipt(s) and ${outs} payout(s) recorded, so it cannot be deleted. Cancel those first.`);
      const members = allRows('members').filter((m) => m.groupId === g.id);
      for (const m of members) deleteRow('members', m.id);
      deleteRow('groups', g.id);
      return { id: g.id, name: g.name, members: members.length };
    },

    /** Edit a contact and copy name/phone/email onto their member rows. */
    updateContact: ({ id, changes }) => {
      const cur = requireRow('contacts', id, 'Contact');
      const saved = writeRow('contacts', { ...cur, ...changes });
      for (const m of allRows('members').filter((m) => m.contactId === Number(id))) {
        writeRow('members', { ...m, name: saved.name, phone: saved.phone, email: saved.email, photo: saved.photo });
      }
      return saved;
    },

    /** Manual row order: the given ids get sortOrder 0, 1, 2, … */
    saveRowOrder: ({ table, ids }) => {
      if (table !== 'contacts' && table !== 'members') throw new ApiError(400, 'Only contacts and members can be reordered');
      ids.forEach((id, i) => {
        const cur = getRow(table, id);
        if (cur && cur.sortOrder !== i) writeRow(table, { ...cur, sortOrder: i });
      });
      return true;
    },

    /** Removing a member with money recorded is refused (their receipts would lose their owner). */
    deleteMembers: ({ ids }) => {
      const blocked = new Set([...allRows('payments'), ...allRows('payouts')].map((p) => p.memberId));
      const refused = ids.filter((id) => blocked.has(Number(id)));
      if (refused.length) throw new ApiError(409, 'Members with payments or payouts recorded cannot be removed.');
      return ids.map((id) => deleteRow('members', id));
    },

    /** Removing a contact who is in a group is refused. */
    deleteContacts: ({ ids }) => {
      const inGroups = new Set(allRows('members').map((m) => m.contactId));
      if (ids.some((id) => inGroups.has(Number(id)))) throw new ApiError(409, 'Contacts who are members of a group cannot be removed.');
      return ids.map((id) => deleteRow('contacts', id));
    },

    /** Replace everything with a backup (blobs as {__blob: base64, type}). */
    restore: ({ tables }) => {
      // Receipt and voucher numbers already given out must never be given out again,
      // so the counters may only stay or go up, whatever the backup says.
      const keepCounters = Object.fromEntries(allRows('counters').map((c) => [c.name, Number(c.value) || 0]));
      for (const t of TABLES) {
        for (const r of allRows(t)) deleteRow(t, keyOf(t, r));
        q.clear.run(t);
      }
      q.blobClear.run();
      for (const t of TABLES) db.prepare('DELETE FROM seqs WHERE name = ?').run(`id:${t}`);
      for (const t of TABLES) {
        for (const r of tables[t] ?? []) {
          const row = { ...r };
          const file = row.blob;
          delete row.blob;
          const saved = writeRow(t, row);
          if (t === 'attachments' && file && typeof file === 'object' && typeof file.__blob === 'string') {
            q.blobPut.run(saved.id, file.type ?? saved.type ?? '', Buffer.from(file.__blob, 'base64'));
          }
        }
      }
      const highest = (rows, field) => rows.reduce((m, r) => Math.max(m, Number(String(r?.[field] ?? '').replace(/\D/g, '')) || 0), 0);
      const floor = { receipt: highest(allRows('payments'), 'receiptNo'), voucher: highest(allRows('payouts'), 'voucherNo') };
      for (const name of new Set([...Object.keys(keepCounters), 'receipt', 'voucher'])) {
        const restored = Number(getRow('counters', name)?.value) || 0;
        const value = Math.max(restored, keepCounters[name] ?? 0, floor[name] ?? 0);
        if (value !== restored) writeRow('counters', { name, value });
      }
      return Object.fromEntries(TABLES.map((t) => [t, (tables[t] ?? []).length]));
    },
  };

  /** Rows as they were before an operation, for the history log. */
  function rowsBefore(o) {
    const t = o.table;
    switch (o.op) {
      case 'addPayment': {
        const ref = o.payment?.clientRef;
        return { row: ref ? allRows('payments').find((p) => p.clientRef === ref) : undefined };
      }
      case 'updatePayment':
      case 'deletePayment': {
        const row = getRow('payments', o.id);
        return { row, files: row ? allRows('attachments').filter((a) => a.paymentId === row.id).map((a) => a.name) : [] };
      }
      case 'updateContact':
        return { row: getRow('contacts', o.id) };
      case 'updatePayout':
      case 'deletePayout':
        return { row: getRow('payouts', o.id) };
      case 'deleteAttachment':
      case 'renameAttachment':
        return { row: getRow('attachments', o.id) };
      case 'movePayments':
        return { rows: (o.moves ?? []).map((m) => getRow('payments', m?.id)).filter(Boolean) };
      case 'deleteMembers':
        return { rows: (o.ids ?? []).map((id) => getRow('members', id)).filter(Boolean) };
      case 'deleteContacts':
        return { rows: (o.ids ?? []).map((id) => getRow('contacts', id)).filter(Boolean) };
      case 'put': {
        const k = o.row && TABLES.includes(t) ? o.row[KEY_FIELD[t] ?? 'id'] : undefined;
        return { row: k === undefined || k === null ? undefined : getRow(t, k) };
      }
      case 'update':
      case 'delete':
        return TABLES.includes(t) ? { row: getRow(t, o.id) } : {};
      case 'bulkDelete':
        return TABLES.includes(t) ? { rows: (o.ids ?? []).map((id) => getRow(t, id)).filter(Boolean) } : {};
      case 'bulkPut':
        return TABLES.includes(t) ? { rows: (o.rows ?? []).map((r) => { const k = r?.[KEY_FIELD[t] ?? 'id']; return k === undefined || k === null ? undefined : getRow(t, k); }) } : {};
      default:
        return {};
    }
  }

  /** Adds one history entry. A problem here never stops the change itself. */
  function addAudit(entry, by = 'admin') {
    try {
      q.auditAdd.run(String(entry.action), String(entry.module), String(entry.description).slice(0, 500), entry.detail === undefined ? null : JSON.stringify(entry.detail), Date.now(), String(by).slice(0, 120));
      auditPending++;
    } catch (e) {
      console.error('History log entry not saved:', e);
    }
  }

  /** Runs operations in one transaction. `by` (who made the change) goes into the history log. */
  function runOps(ops, by = 'admin') {
    if (!Array.isArray(ops) || ops.length === 0) throw new ApiError(400, 'No operations');
    return transaction(() =>
      ops.map((o) => {
        const fn = OPS[o?.op];
        if (!fn) throw new ApiError(400, `Unknown operation ${o?.op}`);
        if (GENERIC_OPS.has(o.op) && PROTECTED_TABLES.has(o.table)) {
          throw new ApiError(403, `${o.table} can only be changed through receipts, payouts and their own steps.`);
        }
        let before = {};
        try {
          before = rowsBefore(o);
        } catch {
          /* history only */
        }
        const result = fn(o);
        try {
          const entry = describeOp({ getRow, op: o, before, result });
          if (entry) addAudit(entry, by);
        } catch (e) {
          console.error('History log entry not made:', e);
        }
        return result;
      }),
    );
  }

  /** A history entry for something that is not a data change (log in, password changed). */
  function logEvent(entry, by = 'admin') {
    const { changes } = transaction(() => addAudit(entry, by));
    return changes;
  }

  /** History entries, newest first. Filters: module (one or a comma list), from/to (YYYY-MM-DD), q (text), before (id), limit. */
  function auditList({ module, from, to, q: text, before, limit = 200 } = {}) {
    const where = [];
    const args = [];
    const mods = String(module ?? '').split(',').map((m) => m.trim()).filter(Boolean);
    if (mods.length) {
      where.push(`module IN (${mods.map(() => '?').join(',')})`);
      args.push(...mods);
    }
    const day = (d, end) => {
      const t = new Date(`${d}T00:00:00`).getTime();
      return Number.isFinite(t) ? t + (end ? 86400000 : 0) : undefined;
    };
    if (from && day(from) !== undefined) { where.push('performed_at >= ?'); args.push(day(from)); }
    if (to && day(to, true) !== undefined) { where.push('performed_at < ?'); args.push(day(to, true)); }
    if (text) { where.push('description LIKE ?'); args.push(`%${String(text).replace(/[%_]/g, '')}%`); }
    if (before) { where.push('id < ?'); args.push(Number(before)); }
    const n = Math.min(1000, Math.max(1, Number(limit) || 200));
    const rows = db.prepare(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${n}`).all(...args);
    return rows.map((r) => ({ id: r.id, action: r.action, module: r.module, description: r.description, detail: r.detail ? JSON.parse(r.detail) : null, performedAt: r.performed_at, performedBy: r.performed_by }));
  }

  // ---------- attachments ----------

  function addAttachment(meta, bytes, by = 'admin') {
    return transaction(() => {
      if (meta.paymentId !== undefined) requireRow('payments', meta.paymentId, 'Payment');
      if (meta.payoutId !== undefined) requireRow('payouts', meta.payoutId, 'Payout');
      const row = writeRow('attachments', { paymentId: meta.paymentId, payoutId: meta.payoutId, name: String(meta.name).slice(0, 200), type: meta.type ?? '', size: bytes.length, createdAt: Date.now() });
      q.blobPut.run(row.id, row.type, bytes);
      const owner = meta.paymentId !== undefined ? getRow('payments', meta.paymentId)?.receiptNo : getRow('payouts', meta.payoutId)?.voucherNo;
      addAudit({ module: meta.paymentId !== undefined ? 'collections' : 'payouts', action: 'file.attached', description: `File ${row.name} attached to ${owner ?? 'a record'}`, detail: { attachmentId: row.id, name: row.name, size: row.size } }, by);
      // send the change again now that the file is stored, so screens fetch it
      return row;
    });
  }

  const getBlob = (id) => {
    const r = q.blobGet.get(Number(id));
    return r ? { type: r.type, data: Buffer.from(r.data) } : undefined;
  };

  // ---------- reading ----------

  function snapshot() {
    return {
      seq: q.lastSeq.get().seq,
      tables: Object.fromEntries(TABLES.map((t) => [t, allRows(t)])),
    };
  }

  /** Changes after `seq`, with current rows (for screens that missed some live updates). */
  function changesSince(seq) {
    const rows = q.since.all(Number(seq) || 0);
    const latest = new Map();
    for (const r of rows) latest.set(`${r.tbl}\u0000${r.key}`, r);
    const changes = [...latest.values()].map((r) => {
      const row = getRow(r.tbl, r.key);
      return row ? { table: r.tbl, op: 'put', key: r.key, row } : { table: r.tbl, op: 'delete', key: r.key };
    });
    return { seq: q.lastSeq.get().seq, changes };
  }

  /** Whole database as a backup object (same format as the app's Backup). */
  function backup() {
    const tables = Object.fromEntries(TABLES.map((t) => [t, allRows(t)]));
    tables.attachments = tables.attachments.map((a) => {
      const b = getBlob(a.id);
      return b ? { ...a, blob: { __blob: b.data.toString('base64'), type: b.type } } : a;
    });
    return { format: 'chit-fund-backup', version: 1, exportedAt: new Date().toISOString(), databaseVersion: 6, counts: Object.fromEntries(TABLES.map((t) => [t, tables[t].length])), tables };
  }

  const isEmpty = () => q.count.get().n === 0;

  // ---------- login ----------

  const hashPassword = (password, salt) => scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

  const hasAdmin = () => q.userCount.get().n > 0;

  function setupAdmin(password) {
    if (hasAdmin()) throw new ApiError(409, 'The admin password is already set.');
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new ApiError(400, `Use at least ${MIN_PASSWORD} characters.`);
    const salt = randomBytes(16).toString('hex');
    q.userAdd.run('admin', salt, hashPassword(password, salt), Date.now());
    return q.userByName.get('admin');
  }

  function checkPassword(password, name = 'admin') {
    const u = q.userByName.get(name);
    if (!u || typeof password !== 'string') return undefined;
    const a = Buffer.from(hashPassword(password, u.salt), 'hex');
    const b = Buffer.from(u.hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b) ? u : undefined;
  }

  function changePassword(userId, current, next) {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!u || !checkPassword(current, u.name)) throw new ApiError(403, 'The current password is not right.');
    if (typeof next !== 'string' || next.length < MIN_PASSWORD) throw new ApiError(400, `Use at least ${MIN_PASSWORD} characters.`);
    const salt = randomBytes(16).toString('hex');
    q.userSetHash.run(salt, hashPassword(next, salt), u.id);
  }

  function createSession(userId, label = '') {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    q.sessionPurge.run(now);
    q.sessionAdd.run(tokenHash(token), userId, now, now + SESSION_DAYS * 86400000, String(label).slice(0, 100));
    return { token, maxAge: SESSION_DAYS * 86400 };
  }

  function sessionUser(token) {
    if (!token) return undefined;
    const s = q.sessionGet.get(tokenHash(token));
    if (!s || s.expires_at < Date.now()) return undefined;
    return { id: s.user_id, name: s.name, label: s.label };
  }

  const endSession = (token) => token && q.sessionDel.run(tokenHash(token));
  const endOtherSessions = (userId, keepToken) => q.sessionDelUser.run(userId, tokenHash(keepToken ?? ''));

  const adminUser = () => q.userByName.get('admin');

  return {
    /** Writes a complete, consistent copy of the database (attached files included) to `file`. */
    copyTo: (file) => db.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`),
    /** Latest change number, without reading the data (used by each new live-update connection). */
    lastSeq: () => q.lastSeq.get().seq,
    runOps,
    logEvent,
    auditList,
    addAttachment,
    getBlob,
    snapshot,
    changesSince,
    backup,
    isEmpty,
    hasAdmin,
    setupAdmin,
    checkPassword,
    changePassword,
    createSession,
    sessionUser,
    endSession,
    endOtherSessions,
    adminUser,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    close: () => db.close(),
  };
}
