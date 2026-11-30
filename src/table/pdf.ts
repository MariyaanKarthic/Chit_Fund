// "Export → PDF" for every table: the shown columns and rows, laid out like the app's receipts
// (company name, title, date, then a clean table), split into A4 pages with the heading row repeated.
// Pages are drawn by the browser (html2canvas) so Tamil and other scripts print exactly as on screen.

import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { db } from '../db';
import type { CsvValue } from '../reports/csv';

const esc = (v: CsvValue) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const fmt = (v: CsvValue) => (typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : esc(v));

/** Downloads the table as a PDF. Wide tables (more than 6 columns) print in landscape. */
export async function downloadTablePdf(fileName: string, title: string, headers: string[], rows: CsvValue[][]) {
  const company = await db.settings.get('company').catch(() => undefined);
  const landscape = headers.length > 6;
  const pageW = landscape ? 297 : 210; // mm
  const pageH = landscape ? 210 : 297;
  const margin = 10;
  const pxWidth = landscape ? 1400 : 1000; // drawing width, scaled to the page
  const mmPerPx = (pageW - margin * 2) / pxWidth;
  const pagePx = Math.floor((pageH - margin * 2) / mmPerPx);

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${pxWidth}px;background:#fff;color:#222;font-family:'Google Sans',system-ui,sans-serif;`;
  document.body.appendChild(host);

  const head = `<tr>${headers.map((h, i) => `<th style="text-align:center">${esc(h)}</th>`).join('')}</tr>`;
  const rowHtml = (r: CsvValue[], i: number) => `<tr style="background:${i % 2 ? '#f7f7f7' : '#fff'}">${r.map((v, j) => `<td style="text-align:center">${fmt(v)}</td>`).join('')}</tr>`;
  const css = `<style>
    .pdf-page{padding:8px 4px;font-size:14px;line-height:1.4}
    .pdf-head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #222;padding-bottom:10px;margin-bottom:12px}
    .pdf-co{font-size:20px;font-weight:700}.pdf-sub{color:#6a6a6a;font-size:13px}
    .pdf-title{font-size:18px;font-weight:600;text-align:right}
    table{width:100%;border-collapse:collapse}
    th{font-size:12px;font-weight:700;color:#6a6a6a;text-transform:uppercase;letter-spacing:.3px;padding:8px 10px;border-bottom:1px solid #c1c1c1}
    td{padding:7px 10px;border-bottom:1px solid #ebebeb;vertical-align:top;word-break:break-word}
    .pdf-foot{margin-top:10px;color:#929292;font-size:12px;display:flex;justify-content:space-between}
  </style>`;
  const header = (page: number, pages: number) => `
    <div class="pdf-head">
      <div><div class="pdf-co">${esc(company?.name || 'Nila Chit')}</div><div class="pdf-sub">${esc([company?.address, company?.phone && `Phone: ${company.phone}`].filter(Boolean).join(' · '))}</div></div>
      <div><div class="pdf-title">${esc(title)}</div><div class="pdf-sub" style="text-align:right">${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}${pages > 1 ? ` · page ${page} of ${pages}` : ''}</div></div>
    </div>`;

  try {
    // Measure every row once, then put as many rows on each page as fit.
    host.innerHTML = `${css}<div class="pdf-page">${header(1, 1)}<table><thead>${head}</thead><tbody>${rows.map(rowHtml).join('')}</tbody></table><div class="pdf-foot"><span>.</span></div></div>`;
    const fixed = (host.querySelector('.pdf-head') as HTMLElement).offsetHeight + (host.querySelector('thead') as HTMLElement).offsetHeight + (host.querySelector('.pdf-foot') as HTMLElement).offsetHeight + 40;
    const heights = [...host.querySelectorAll('tbody tr')].map((tr) => (tr as HTMLElement).offsetHeight);
    const groups: number[][] = [[]];
    let used = fixed;
    heights.forEach((h, i) => {
      if (used + h > pagePx && groups[groups.length - 1].length > 0) {
        groups.push([]);
        used = fixed;
      }
      groups[groups.length - 1].push(i);
      used += h;
    });

    const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    for (let p = 0; p < groups.length; p++) {
      const body = groups[p].map((i) => rowHtml(rows[i], i)).join('') || `<tr><td colspan="${headers.length}" style="color:#929292">No rows</td></tr>`;
      host.innerHTML = `${css}<div class="pdf-page">${header(p + 1, groups.length)}<table><thead>${head}</thead><tbody>${body}</tbody></table><div class="pdf-foot"><span>Nila Chit</span><span>${p + 1} / ${groups.length}</span></div></div>`;
      const canvas = await html2canvas(host.querySelector('.pdf-page') as HTMLElement, { scale: 2, backgroundColor: '#ffffff', logging: false });
      if (p > 0) pdf.addPage();
      const w = pageW - margin * 2;
      const h = Math.min(pageH - margin * 2, (canvas.height * w) / canvas.width);
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, w, h);
    }
    const url = URL.createObjectURL(pdf.output('blob'));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  } finally {
    host.remove();
  }
}
