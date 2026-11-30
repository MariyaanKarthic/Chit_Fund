// CSV export that opens correctly in Excel, Tamil included: UTF-8 with a byte-order mark, CRLF lines.

export type CsvValue = string | number | null | undefined;

const quote = (v: CsvValue) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote when needed; also guard against cells Excel would run as formulas.
  const safe = /^[=@]|^[+\-][^\d\s]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  return '﻿' + [headers, ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

/** Saves a CSV file through the browser's download (Electron shows a Save dialog or saves to Downloads). */
export function downloadCsv(fileName: string, headers: string[], rows: CsvValue[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
