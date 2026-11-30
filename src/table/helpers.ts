// Pure helpers for DataTable: sorting, searching, column order, row moves. No React.

export type Cell = string | number | null | undefined;
export type SortDir = 'asc' | 'desc';
export type Sort = { key: string; dir: SortDir } | null;

const collator = new Intl.Collator(['ta', 'en'], { numeric: true, sensitivity: 'base' });

const isBlank = (v: Cell) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (typeof v === 'number' && Number.isNaN(v));

/** Compares two cell values: numbers numerically, text with Tamil/English collation. */
export function compareCells(a: Cell, b: Cell): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/** Sorts rows by a value getter. Blank values always go last, in both directions. Stable. */
export function sortRows<T>(rows: T[], value: (row: T) => Cell, dir: SortDir): T[] {
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((x, y) => {
      const bx = isBlank(x.v);
      const by = isBlank(y.v);
      if (bx || by) return bx === by ? x.i - y.i : bx ? 1 : -1;
      const r = compareCells(x.v, y.v);
      return (dir === 'asc' ? r : -r) || x.i - y.i;
    })
    .map((x) => x.row);
}

/** Next sort after clicking a heading: ascending, then descending, then off. */
export function nextSort(current: Sort, key: string): Sort {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

const fold = (s: string) => s.normalize('NFC').toLowerCase();

/**
 * Keeps rows where every word of the query appears in at least one column's text.
 * Digits in the query also match phone numbers written with spaces or dashes.
 */
export function searchRows<T>(rows: T[], texts: ((row: T) => Cell)[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return rows;
  return rows.filter((row) => {
    const hay = texts.map((t) => fold(String(t(row) ?? ''))).join(' \u0000 ');
    const digits = hay.replace(/[\s-]/g, '');
    return words.every((w) => hay.includes(w) || (/^\+?\d+$/.test(w) && digits.includes(w.replace('+', ''))));
  });
}

/** Saved column order merged with the current columns: unknown keys dropped, new keys appended. */
export function mergeColumnOrder(saved: unknown, keys: string[]): string[] {
  const list = Array.isArray(saved) ? saved.filter((k): k is string => typeof k === 'string' && keys.includes(k)) : [];
  const order = [...new Set(list)];
  // Columns added since the order was saved go right after the column they follow in the table, not at the end.
  keys.forEach((k, i) => {
    if (order.includes(k)) return;
    const before = keys.slice(0, i).reverse().find((p) => order.includes(p));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, k);
  });
  return order;
}

/** Returns a copy with the item at `from` moved to index `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Index to move to when dropping on `target` (before it, or after it when `after`). */
export function dropIndex(from: number, target: number, after: boolean): number {
  let to = after ? target + 1 : target;
  if (from < to) to--;
  return to;
}

// ---------- column visibility ----------

/** Saved hidden columns, keeping only keys that still exist, and never hiding every column. */
export function mergeHidden(saved: unknown, keys: string[]): string[] {
  const list = Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === 'string' && keys.includes(k)))] : [];
  return list.length >= keys.length ? [] : list;
}

/** Shows or hides one column. The last visible column cannot be hidden. */
export function toggleHidden(hidden: string[], key: string, keys: string[]): string[] {
  if (hidden.includes(key)) return hidden.filter((k) => k !== key);
  const visible = keys.filter((k) => !hidden.includes(k));
  if (visible.length <= 1 && visible[0] === key) return hidden;
  return [...hidden, key];
}

/** Columns to show, in order. */
export const visibleKeys = (order: string[], hidden: string[]) => order.filter((k) => !hidden.includes(k));
