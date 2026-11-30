import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChitGroup, type CompanySettings } from './db';
import { pendingPayments } from './data/outbox';
import { buildSchedule } from './engine/schedule';
import type { GroupData, RMember } from './reports/reports';

export type FullGroupData = GroupData & { full: ChitGroup };

/** Live data for one group, or every group when groupId is undefined. */
export function useGroupsData(groupId?: number): FullGroupData[] | undefined {
  return useLiveQuery(async () => {
    const groups = groupId !== undefined ? [await db.groups.get(groupId)].filter((g): g is ChitGroup => !!g) : await db.groups.orderBy('name').toArray();
    const ids = groups.map((g) => g.id!);
    const [members, saved, waiting, payouts] = await Promise.all([
      db.members.where('groupId').anyOf(ids).toArray(),
      db.payments.where('groupId').anyOf(ids).toArray(),
      pendingPayments(), // receipts entered on this phone while offline count in balances at once
      db.payouts.where('groupId').anyOf(ids).toArray(),
    ]);
    const payments = [...saved, ...waiting];
    return groups.flatMap((g) => {
      let rows;
      try {
        rows = buildSchedule(g.settings).rows;
      } catch {
        return []; // a group with invalid settings cannot be reported on
      }
      return [{
        full: g,
        group: { id: g.id!, name: g.name, startDate: g.startDate, months: g.settings.months, penaltyPerMonth: g.settings.penaltyPerMonth ?? 0 },
        rows,
        members: members.filter((m) => m.groupId === g.id) as RMember[],
        payments: payments.filter((p) => p.groupId === g.id),
        payouts: payouts.filter((p) => p.groupId === g.id),
      }];
    });
  }, [groupId]);
}

const EMPTY_COMPANY: CompanySettings = { key: 'company', name: '', address: '', phone: '' };

export function useCompany(): CompanySettings {
  return useLiveQuery(() => db.settings.get('company'), []) ?? EMPTY_COMPANY;
}
