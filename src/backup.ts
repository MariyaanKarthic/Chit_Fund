// Whole-database backup as one JSON file, so data can be moved between the desktop window
// and a web browser (each keeps its own data until online sync exists), or kept safe.
// Attachments (files) are stored inside the JSON as base64.

export const BACKUP_FORMAT = 'chit-fund-backup';
export const BACKUP_VERSION = 1;

/** Every table, in an order that is safe to restore. */
export const BACKUP_TABLES = ['settings', 'counters', 'groups', 'contacts', 'members', 'payments', 'payouts', 'attachments'] as const;
export type TableName = (typeof BACKUP_TABLES)[number];
export type Tables = Record<TableName, Record<string, unknown>[]>;

export const TABLE_LABELS: Record<TableName, string> = {
  settings: 'settings',
  counters: 'receipt counters',
  groups: 'groups',
  contacts: 'contacts',
  members: 'members',
  payments: 'payments',
  payouts: 'payouts',
  attachments: 'attached files',
};

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string; // ISO time
  databaseVersion: number;
  counts: Record<TableName, number>;
  tables: Tables;
}

type EncodedBlob = { __blob: string; type: string };

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const isEncodedBlob = (v: unknown): v is EncodedBlob => !!v && typeof v === 'object' && typeof (v as EncodedBlob).__blob === 'string';

/** Builds the backup object. Blobs anywhere in a row become base64. */
export async function makeBackup(tables: Tables, databaseVersion: number, now = new Date()): Promise<BackupFile> {
  const out = {} as Tables;
  for (const name of BACKUP_TABLES) {
    out[name] = await Promise.all(
      (tables[name] ?? []).map(async (row) => {
        const copy: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          copy[k] = v instanceof Blob ? ({ __blob: bytesToBase64(new Uint8Array(await v.arrayBuffer())), type: v.type } satisfies EncodedBlob) : v;
        }
        return copy;
      }),
    );
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    databaseVersion,
    counts: Object.fromEntries(BACKUP_TABLES.map((t) => [t, out[t].length])) as Record<TableName, number>,
    tables: out,
  };
}

/** Reads a backup file's text. Throws a clear message when it is not a Nila Chit backup. (The format id stays "chit-fund-backup" so older backups still restore.) */
export function readBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Nila Chit backup (it is not valid JSON).');
  }
  const b = data as Partial<BackupFile>;
  if (!b || b.format !== BACKUP_FORMAT || typeof b.tables !== 'object' || b.tables === null) throw new Error('This file is not a Nila Chit backup.');
  if ((b.version ?? 0) > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app. Update the app first.');
  const tables = {} as Tables;
  for (const name of BACKUP_TABLES) {
    const rows = (b.tables as Partial<Tables>)[name] ?? [];
    if (!Array.isArray(rows)) throw new Error(`The backup is damaged (${name} is not a list).`);
    tables[name] = rows.map((row) => {
      const copy: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row ?? {})) copy[k] = isEncodedBlob(v) ? new Blob([base64ToBytes(v.__blob).slice().buffer as ArrayBuffer], { type: v.type }) : v;
      return copy;
    });
  }
  return {
    format: BACKUP_FORMAT,
    version: b.version ?? BACKUP_VERSION,
    exportedAt: b.exportedAt ?? '',
    databaseVersion: b.databaseVersion ?? 0,
    counts: Object.fromEntries(BACKUP_TABLES.map((t) => [t, tables[t].length])) as Record<TableName, number>,
    tables,
  };
}

/** "3 groups, 120 contacts, …" for confirmation messages. */
export const describeCounts = (counts: Record<TableName, number>) =>
  BACKUP_TABLES.filter((t) => t !== 'settings' && t !== 'counters')
    .map((t) => `${counts[t]} ${TABLE_LABELS[t]}`)
    .join(', ');
