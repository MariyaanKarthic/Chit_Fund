import { describe, expect, it } from 'vitest';
import { describeCounts, makeBackup, readBackup, type Tables } from './backup';

const sample = (): Tables => ({
  settings: [{ key: 'company', name: 'நிலா சிட்ஸ்', address: 'Madurai', phone: '' }],
  counters: [{ name: 'receipt', value: 41 }],
  groups: [{ id: 1, name: 'Nila 2L-20', startDate: '2026-09-01' }],
  contacts: [{ id: 7, name: 'முருகன்', phone: '9876543210' }],
  members: [{ id: 3, groupId: 1, contactId: 7, ticketNo: 1, wonMonth: null }],
  payments: [{ id: 9, groupId: 1, memberId: 3, month: 1, amount: 6400, receiptNo: 'R-000041' }],
  payouts: [],
  attachments: [{ id: 2, paymentId: 9, name: 'upi.png', type: 'image/png', size: 4, blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }) }],
});

describe('backup', () => {
  it('round-trips every table, Tamil text and attached files', async () => {
    const file = await makeBackup(sample(), 6, new Date('2026-11-27T10:00:00Z'));
    const text = JSON.stringify(file);
    expect(text).toContain('"__blob":"iVBORw=="'); // the PNG bytes as base64
    const back = readBackup(text);
    expect(back.counts).toMatchObject({ groups: 1, contacts: 1, members: 1, payments: 1, payouts: 0, attachments: 1 });
    expect(back.tables.contacts[0]).toEqual({ id: 7, name: 'முருகன்', phone: '9876543210' });
    expect(back.tables.members[0].wonMonth).toBeNull();
    const blob = back.tables.attachments[0].blob as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([137, 80, 78, 71]);
    expect(back.exportedAt).toBe('2026-11-27T10:00:00.000Z');
  });

  it('refuses files that are not backups, damaged or from a newer app', () => {
    expect(() => readBackup('hello')).toThrow(/not valid JSON/);
    expect(() => readBackup('{"name":"x"}')).toThrow(/not a Nila Chit backup/);
    expect(() => readBackup('{"format":"chit-fund-backup","version":1,"tables":{"groups":{}}}')).toThrow(/damaged/);
    expect(() => readBackup('{"format":"chit-fund-backup","version":99,"tables":{}}')).toThrow(/newer version/);
  });

  it('treats missing tables as empty and describes counts', () => {
    const b = readBackup('{"format":"chit-fund-backup","version":1,"tables":{"groups":[{"id":1}]}}');
    expect(b.counts.groups).toBe(1);
    expect(b.counts.payments).toBe(0);
    expect(describeCounts(b.counts)).toBe('1 groups, 0 contacts, 0 members, 0 payments, 0 payouts, 0 attached files');
  });
});
