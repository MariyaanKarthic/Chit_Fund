import { describe, expect, it } from 'vitest';
import { readXlsx } from '../import/xlsx';
import { buildXlsx, crc32, fileSafe, selectionState, selectRange } from './export';

describe('selection', () => {
  const keys = [10, 11, 12, 13, 14];

  it('Shift+click ticks every row between the last click and this one, either direction', () => {
    expect([...selectRange(new Set([10]), keys, 0, 3, true)].sort()).toEqual([10, 11, 12, 13]);
    expect([...selectRange(new Set<number>(), keys, 4, 2, true)].sort()).toEqual([12, 13, 14]);
    expect([...selectRange(new Set(keys), keys, 1, 3, false)].sort()).toEqual([10, 14]);
  });

  it('works out the header tick box state for the visible rows', () => {
    expect(selectionState(new Set<number>(), keys)).toBe('none');
    expect(selectionState(new Set([11]), keys)).toBe('some');
    expect(selectionState(new Set(keys), keys)).toBe('all');
    expect(selectionState(new Set([99]), keys)).toBe('none'); // hidden rows do not count
  });
});

describe('xlsx export', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });

  it('writes a workbook our own reader can read back, with Tamil text and numbers', async () => {
    const bytes = buildXlsx('Contacts', ['Name', 'Phone', 'Amount', 'Note'], [
      ['முருகன்', '9876543210', 6600, 'A & B <x>'],
      ['Lakshmi', null, 0, ''],
    ]);
    const rows = await readXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(rows).toEqual([
      ['Name', 'Phone', 'Amount', 'Note'],
      ['முருகன்', '9876543210', '6600', 'A & B <x>'],
      ['Lakshmi', '', '0'],
    ]);
  });

  it('makes safe file names', () => {
    expect(fileSafe('Nila 2L/20: members')).toBe('Nila-2L-20-members');
    expect(fileSafe('ரவி statement')).toBe('ரவி-statement');
  });
});
