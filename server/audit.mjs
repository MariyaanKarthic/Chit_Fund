// History log: a short plain-English line for every change made through the app.
// describeOp() is called inside the same transaction as the change, with the rows as they were before.

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Which module a table belongs to (used for the module filters). */
export const MODULE_OF = { groups: 'groups', members: 'members', contacts: 'contacts', payments: 'collections', payouts: 'payouts', settings: 'settings', attachments: 'collections' };

const FIELD_LABEL = {
  name: 'name', phone: 'phone', email: 'email', address: 'address', nominee: 'nominee', idProof: 'ID proof', photo: 'photo',
  amount: 'amount', lateFee: 'late fee', paidOn: 'date', mode: 'mode', reference: 'reference', note: 'note',
  startDate: 'start date', lateFeePerWeek: 'late fee', chitValue: 'chit value', settings: 'chit settings',
  status: 'status', wonMonth: 'won month', ticketNo: 'ticket',
  whatsappNumber: 'WhatsApp number', whatsappCountryCode: 'country code', receiverSignature: 'receiver signature', receiverName: 'name under signature',
};
const SKIP = new Set(['id', 'createdAt', 'editedAt', 'sortOrder', 'key']);
const MONEY = new Set(['amount', 'lateFee', 'lateFeePerWeek', 'chitValue']);
const HIDE_VALUE = new Set(['photo', 'receiverSignature', 'settings']);

/** Fields that changed between two rows: [{ field, label, from, to }]. Large values (photos) are not copied. */
export function diff(before = {}, after = {}) {
  const out = [];
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    if (SKIP.has(k)) continue;
    const a = before?.[k] ?? null;
    const b = after?.[k] ?? null;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if ((a === null || a === '') && (b === null || b === '')) continue;
    const hide = HIDE_VALUE.has(k);
    out.push({ field: k, label: FIELD_LABEL[k] ?? k, from: hide ? (a ? 'set' : 'none') : a, to: hide ? (b ? 'set' : 'none') : b });
  }
  return out;
}

const changeText = (changes) =>
  changes
    .slice(0, 4)
    .map((c) => (HIDE_VALUE.has(c.field) ? (c.to === 'none' ? `removed ${c.label}` : `${c.label} changed`) : MONEY.has(c.field) ? `${c.label} ${inr(c.from)} → ${inr(c.to)}` : `${c.label} ${c.from === null || c.from === '' ? '—' : c.from} → ${c.to === null || c.to === '' ? '—' : c.to}`))
    .join(', ') + (changes.length > 4 ? `, and ${changes.length - 4} more` : '');

/**
 * ctx: { getRow(table, id), op, before, result }.  `before` holds rows read before the change.
 * Returns an entry { module, action, description, detail } or null when nothing worth logging happened.
 */
export function describeOp({ getRow, op: o, before, result }) {
  const group = (id) => getRow('groups', id)?.name ?? `group ${id}`;
  const member = (id) => (id === null || id === undefined ? 'the organiser' : getRow('members', id)?.name ?? before?.members?.[id]?.name ?? `member ${id}`);

  switch (o.op) {
    case 'addPayment': {
      if (before?.row) return null; // the same phone receipt sent again: already recorded
      const p = result;
      return { module: 'collections', action: 'receipt.created', description: `Receipt ${p.receiptNo} recorded for ${member(p.memberId)} in ${group(p.groupId)} (month ${p.month}, ${inr(p.amount + (p.lateFee || 0))})`, detail: { receiptNo: p.receiptNo, paymentId: p.id, memberId: p.memberId, groupId: p.groupId, month: p.month, amount: p.amount, lateFee: p.lateFee, mode: p.mode, paidOn: p.paidOn } };
    }
    case 'updatePayment': {
      const changes = diff(before.row, result);
      if (!changes.length) return null;
      return { module: 'collections', action: 'receipt.edited', description: `Receipt ${result.receiptNo} edited for ${member(result.memberId)}: ${changeText(changes)}`, detail: { receiptNo: result.receiptNo, paymentId: result.id, changes } };
    }
    case 'updatePayout': {
      const changes = diff(before.row, result);
      if (!changes.length) return null;
      return { module: 'payouts', action: 'payout.edited', description: `Payout ${result.voucherNo} edited for ${member(result.memberId)}: ${changeText(changes)}`, detail: { payoutId: result.id, changes } };
    }
    case 'deletePayout': {
      const p = before.row;
      return { module: 'payouts', action: 'payout.cancelled', description: `Payout ${p.voucherNo} cancelled for ${member(p.memberId)} in ${group(p.groupId)} (month ${p.month}, ${inr(p.netPaid)})${result.receipts.length ? `; deduction receipts ${result.receipts.join(', ')} removed` : ''}`, detail: { payout: p, receipts: result.receipts } };
    }
    case 'renameAttachment':
      if (before.row?.name === result.name) return null;
      return { module: before.row?.payoutId != null ? 'payouts' : 'collections', action: 'file.renamed', description: `File ${before.row?.name} renamed to ${result.name}`, detail: { attachmentId: result.id, from: before.row?.name, to: result.name } };
    case 'deleteAttachment':
      return { module: before.row?.payoutId != null ? 'payouts' : 'collections', action: 'file.removed', description: `File ${result.name} removed`, detail: { attachmentId: result.id } };
    case 'deleteGroup':
      return { module: 'groups', action: 'group.deleted', description: `Group ${result.name} deleted (${result.members} member${result.members === 1 ? '' : 's'} removed)`, detail: result };
    case 'movePayments': {
      const moved = result.map((p) => ({ receiptNo: p.receiptNo, from: before.rows?.find((r) => r.id === p.id)?.month, to: p.month }));
      if (!moved.length) return null;
      return {
        module: 'collections',
        action: 'receipt.moved',
        description: `${moved.length === 1 ? `Receipt ${moved[0].receiptNo}` : `${moved.length} receipts`} for ${member(result[0].memberId)} moved: ${moved.map((m) => `${m.receiptNo} month ${m.from} → ${m.to}`).join(', ')}`,
        detail: { moved },
      };
    }
    case 'deletePayment': {
      const p = before.row;
      return { module: 'collections', action: 'receipt.cancelled', description: `Receipt ${p.receiptNo} cancelled for ${member(p.memberId)} in ${group(p.groupId)} (month ${p.month}, ${inr(p.amount + (p.lateFee || 0))})`, detail: { receipt: p, files: before.files } };
    }
    case 'addPayout': {
      const p = result.payout;
      return { module: 'payouts', action: 'payout.created', description: `Payout ${p.voucherNo} recorded for ${member(p.memberId)} in ${group(p.groupId)} (month ${p.month}, ${inr(p.netPaid)} paid${p.deductions ? `, ${inr(p.deductions)} deducted` : ''})${p.deductionItems?.length ? `. Deductions: ${p.deductionItems.map((d) => `${d.reason} ${inr(d.amount)}`).join(' + ')}` : ''}`, detail: { deductionItems: p.deductionItems ?? [], voucherNo: p.voucherNo, payoutId: p.id, memberId: p.memberId, groupId: p.groupId, month: p.month, gross: p.gross, deductions: p.deductions, netPaid: p.netPaid, receipts: result.receipts.map((r) => r.receiptNo) } };
    }
    case 'addMember': {
      const m = result;
      return { module: 'members', action: 'member.added', description: `${m.name} added to ${group(m.groupId)} (ticket ${m.ticketNo})`, detail: { memberId: m.id, groupId: m.groupId, ticketNo: m.ticketNo, contactId: m.contactId } };
    }
    case 'deleteMembers': {
      const rows = before.rows;
      if (!rows.length) return null;
      const g = group(rows[0].groupId);
      return { module: 'members', action: 'member.removed', description: rows.length === 1 ? `${rows[0].name} removed from ${g} (ticket ${rows[0].ticketNo})` : `${plural(rows.length, 'member', 'members')} removed from ${g}: ${rows.map((r) => r.name).join(', ')}`, detail: { members: rows.map((r) => ({ id: r.id, name: r.name, ticketNo: r.ticketNo, groupId: r.groupId })) } };
    }
    case 'updateContact': {
      const changes = diff(before.row, result);
      if (!changes.length) return null;
      return { module: 'contacts', action: 'contact.edited', description: `Contact ${result.name} edited: ${changeText(changes)}`, detail: { contactId: result.id, changes } };
    }
    case 'deleteContacts': {
      const rows = before.rows;
      if (!rows.length) return null;
      return { module: 'contacts', action: 'contact.deleted', description: rows.length === 1 ? `Contact ${rows[0].name} deleted` : `${plural(rows.length, 'contact', 'contacts')} deleted: ${rows.map((r) => r.name).slice(0, 10).join(', ')}${rows.length > 10 ? '…' : ''}`, detail: { contacts: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone })) } };
    }
    case 'restore':
      return { module: 'backup', action: 'backup.restored', description: `Backup restored: ${Object.entries(result).filter(([t, n]) => n && t !== 'counters').map(([t, n]) => `${n} ${t}`).join(', ') || 'empty backup'}`, detail: { counts: result } };
    case 'put':
    case 'update':
      return describeWrite(o.table, before.row, o.op === 'put' ? result : result, group, member);
    case 'bulkPut': {
      if (o.table === 'contacts') {
        const added = result.filter((r, i) => !before.rows[i]);
        return added.length ? { module: 'contacts', action: 'contact.imported', description: `${plural(added.length, 'contact', 'contacts')} added (import)`, detail: { count: added.length, names: added.slice(0, 50).map((r) => r.name) } } : null;
      }
      return null;
    }
    case 'delete':
    case 'bulkDelete': {
      const rows = before.rows ?? (before.row ? [before.row] : []);
      if (!rows.length) return null;
      const t = o.table;
      if (t === 'payments') return { module: 'collections', action: 'receipt.cancelled', description: `Receipt ${rows.map((r) => r.receiptNo).join(', ')} deleted`, detail: { receipts: rows } };
      if (t === 'groups') return { module: 'groups', action: 'group.deleted', description: `Group ${rows.map((r) => r.name).join(', ')} deleted`, detail: { groups: rows.map((r) => ({ id: r.id, name: r.name })) } };
      if (t === 'contacts') return { module: 'contacts', action: 'contact.deleted', description: `Contact ${rows.map((r) => r.name).join(', ')} deleted`, detail: {} };
      if (t === 'members') return { module: 'members', action: 'member.removed', description: `${rows.map((r) => r.name).join(', ')} removed`, detail: {} };
      if (t === 'attachments') return { module: MODULE_OF.attachments, action: 'file.removed', description: `File ${rows.map((r) => r.name).join(', ')} removed`, detail: {} };
      if (t === 'payouts') return { module: 'payouts', action: 'payout.cancelled', description: `Payout ${rows.map((r) => r.voucherNo).join(', ')} deleted`, detail: { payouts: rows } };
      return null;
    }
    default:
      return null; // saveRowOrder and other housekeeping is not logged
  }
}

function describeWrite(table, before, after, group, member) {
  if (!after) return null;
  const isNew = !before;
  const changes = isNew ? [] : diff(before, after);
  if (!isNew && !changes.length) return null;
  switch (table) {
    case 'groups':
      return isNew
        ? { module: 'groups', action: 'group.created', description: `Group ${after.name} created (${inr(after.chitValue)}, ${after.settings?.members ?? '?'} members, ${after.settings?.months ?? '?'} months)`, detail: { groupId: after.id, name: after.name, chitValue: after.chitValue, startDate: after.startDate } }
        : { module: 'groups', action: 'group.edited', description: `Group ${after.name} edited: ${changeText(changes)}`, detail: { groupId: after.id, changes } };
    case 'contacts':
      return isNew
        ? { module: 'contacts', action: 'contact.added', description: `Contact ${after.name} added${after.phone ? ` (${after.phone})` : ''}`, detail: { contactId: after.id, name: after.name, phone: after.phone } }
        : { module: 'contacts', action: 'contact.edited', description: `Contact ${after.name} edited: ${changeText(changes)}`, detail: { contactId: after.id, changes } };
    case 'members':
      return isNew
        ? { module: 'members', action: 'member.added', description: `${after.name} added to ${group(after.groupId)}`, detail: { memberId: after.id } }
        : { module: 'members', action: 'member.edited', description: `${after.name} (${group(after.groupId)}) edited: ${changeText(changes)}`, detail: { memberId: after.id, changes } };
    case 'payments':
      return isNew ? null : { module: 'collections', action: 'receipt.edited', description: `Receipt ${after.receiptNo} edited for ${member(after.memberId)}: ${changeText(changes)}`, detail: { paymentId: after.id, changes } };
    case 'payouts':
      return isNew ? null : { module: 'payouts', action: 'payout.edited', description: `Payout ${after.voucherNo} edited: ${changeText(changes)}`, detail: { payoutId: after.id, changes } };
    case 'settings':
      if (after.key !== 'company') return null;
      return { module: 'settings', action: 'settings.changed', description: isNew ? 'Company details saved' : `Settings changed: ${changeText(changes)}`, detail: { changes: isNew ? diff({}, after) : changes } };
    default:
      return null;
  }
}

/** "Chrome on Windows" from a browser's user-agent text. */
export function deviceName(label = '') {
  if (!label) return '';
  if (label === 'desktop app' || label === 'setup') return 'Desktop app';
  const browser = /Edg\//.test(label) ? 'Edge' : /OPR\//.test(label) ? 'Opera' : /Chrome\//.test(label) ? 'Chrome' : /Firefox\//.test(label) ? 'Firefox' : /Safari\//.test(label) ? 'Safari' : 'Browser';
  const os = /Android/.test(label) ? 'Android' : /iPhone|iPad/.test(label) ? 'iPhone' : /Windows/.test(label) ? 'Windows' : /Mac OS X/.test(label) ? 'Mac' : /Linux/.test(label) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}
