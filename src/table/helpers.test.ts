import { describe, expect, it } from 'vitest';
import { dropIndex, mergeColumnOrder, mergeHidden, moveItem, nextSort, searchRows, sortRows, toggleHidden, visibleKeys } from './helpers';

describe('sortRows', () => {
  const rows = [
    { name: 'ரவி', amount: 1500, won: 3 },
    { name: 'Lakshmi', amount: 200, won: null },
    { name: 'முருகன்', amount: 10000, won: 1 },
    { name: 'arun', amount: 90, won: null },
  ];

  it('sorts numbers numerically, not as text', () => {
    expect(sortRows(rows, (r) => r.amount, 'asc').map((r) => r.amount)).toEqual([90, 200, 1500, 10000]);
    expect(sortRows(rows, (r) => r.amount, 'desc').map((r) => r.amount)).toEqual([10000, 1500, 200, 90]);
  });

  it('sorts Tamil names in Tamil order first, then English case-insensitively', () => {
    expect(sortRows(rows, (r) => r.name, 'asc').map((r) => r.name)).toEqual(['முருகன்', 'ரவி', 'arun', 'Lakshmi']);
  });

  it('puts blanks last in both directions and keeps ties stable', () => {
    expect(sortRows(rows, (r) => r.won, 'asc').map((r) => r.name)).toEqual(['முருகன்', 'ரவி', 'Lakshmi', 'arun']);
    expect(sortRows(rows, (r) => r.won, 'desc').map((r) => r.name)).toEqual(['ரவி', 'முருகன்', 'Lakshmi', 'arun']);
  });

  it('sorts text with numbers in natural order', () => {
    const t = [{ v: 'Ticket 10' }, { v: 'Ticket 2' }, { v: 'Ticket 1' }];
    expect(sortRows(t, (r) => r.v, 'asc').map((r) => r.v)).toEqual(['Ticket 1', 'Ticket 2', 'Ticket 10']);
  });
});

describe('nextSort', () => {
  it('cycles ascending → descending → off, and starts ascending on a new column', () => {
    const a = nextSort(null, 'name');
    expect(a).toEqual({ key: 'name', dir: 'asc' });
    const b = nextSort(a, 'name');
    expect(b).toEqual({ key: 'name', dir: 'desc' });
    expect(nextSort(b, 'name')).toBeNull();
    expect(nextSort(b, 'phone')).toEqual({ key: 'phone', dir: 'asc' });
  });
});

describe('searchRows', () => {
  const rows = [
    { name: 'முருகன்', phone: '98765 43210', city: 'Madurai' },
    { name: 'Lakshmi Devi', phone: '9876543211', city: 'Chennai' },
  ];
  const texts = [(r: (typeof rows)[0]) => r.name, (r: (typeof rows)[0]) => r.phone, (r: (typeof rows)[0]) => r.city];

  it('matches any column, case-insensitively, with every word required', () => {
    expect(searchRows(rows, texts, 'chennai').map((r) => r.name)).toEqual(['Lakshmi Devi']);
    expect(searchRows(rows, texts, 'devi chen').map((r) => r.name)).toEqual(['Lakshmi Devi']);
    expect(searchRows(rows, texts, 'devi madurai')).toEqual([]);
    expect(searchRows(rows, texts, '  ')).toHaveLength(2);
  });

  it('matches Tamil text and phone digits typed without spaces', () => {
    expect(searchRows(rows, texts, 'முருக').map((r) => r.city)).toEqual(['Madurai']);
    expect(searchRows(rows, texts, '9876543210').map((r) => r.city)).toEqual(['Madurai']);
  });
});

describe('column order and row moves', () => {
  it('merges a saved column order with the current columns', () => {
    expect(mergeColumnOrder(['email', 'gone', 'name'], ['name', 'phone', 'email'])).toEqual(['email', 'name', 'phone']);
    expect(mergeColumnOrder('broken', ['a', 'b'])).toEqual(['a', 'b']);
    // a column added later lands next to its neighbour, not at the end
    expect(mergeColumnOrder(['phone', 'due', 'paid', 'status'], ['phone', 'instalment', 'surcharge', 'due', 'paid', 'status'])).toEqual(['phone', 'instalment', 'surcharge', 'due', 'paid', 'status']);
  });

  it('moves an item and works out the drop position', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    // drag "a" (0) onto the lower half of "c" (2) → after c
    expect(dropIndex(0, 2, true)).toBe(2);
    // drag "d" (3) onto the upper half of "b" (1) → before b
    expect(dropIndex(3, 1, false)).toBe(1);
  });
});

describe('column visibility', () => {
  const keys = ['name', 'phone', 'email'];

  it('hides and shows columns but always keeps one', () => {
    expect(toggleHidden([], 'phone', keys)).toEqual(['phone']);
    expect(toggleHidden(['phone'], 'phone', keys)).toEqual([]);
    expect(toggleHidden(['phone', 'email'], 'name', keys)).toEqual(['phone', 'email']); // last one stays
  });

  it('cleans up a saved list', () => {
    expect(mergeHidden(['email', 'gone', 'email'], keys)).toEqual(['email']);
    expect(mergeHidden(['name', 'phone', 'email'], keys)).toEqual([]); // never everything
    expect(mergeHidden(null, keys)).toEqual([]);
  });

  it('lists the visible columns in the chosen order', () => {
    expect(visibleKeys(['email', 'name', 'phone'], ['name'])).toEqual(['email', 'phone']);
  });
});
