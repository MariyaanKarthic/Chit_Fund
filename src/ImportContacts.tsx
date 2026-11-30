import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import {
  applyMapping,
  classify,
  defaultMapping,
  FIELDS,
  normalisePhone,
  parseCsv,
  parseVcf,
  SAMPLE_CSV,
  toTable,
  type Field,
  type ImportRow,
  type Mapping,
  type Table,
} from './import/contacts';
import { readXlsx } from './import/xlsx';
import { Select } from './Dropdown';
import { api } from './data/api';

const PREVIEW_LIMIT = 200;

type Source = { kind: 'table'; fileName: string; raw: string[][]; table: Table; mapping: Mapping } | { kind: 'vcf'; fileName: string; rows: ImportRow[] };
type Summary = { imported: number; duplicates: number; errors: number };

export default function ImportContacts({ onClose }: { onClose: () => void }) {
  const existing = useLiveQuery(() => db.contacts.toArray(), []) ?? [];
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  async function openFile(file: File) {
    setError('');
    setSummary(null);
    setSource(null);
    const ext = file.name.toLowerCase().split('.').pop();
    try {
      if (ext === 'vcf' || ext === 'vcard') {
        const rows = parseVcf(await file.text());
        if (rows.length === 0) throw new Error('No contacts were found in this .vcf file.');
        setSource({ kind: 'vcf', fileName: file.name, rows });
        return;
      }
      let raw: string[][];
      if (ext === 'csv' || ext === 'txt') raw = parseCsv(await file.text());
      else if (ext === 'xlsx') raw = await readXlsx(await file.arrayBuffer());
      else if (ext === 'xls') throw new Error('Old Excel files (.xls) cannot be read. In Excel, use File → Save As and choose "Excel Workbook (.xlsx)" or "CSV UTF-8", then import that file.');
      else throw new Error('Please choose an Excel (.xlsx), CSV (.csv) or vCard (.vcf) file.');
      const table = toTable(raw);
      if (table.rows.length === 0) throw new Error('This file has no contact rows.');
      setSource({ kind: 'table', fileName: file.name, raw, table, mapping: defaultMapping(table) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function setHasHeader(hasHeader: boolean) {
    if (source?.kind !== 'table') return;
    const table = toTable(source.raw, hasHeader);
    setSource({ ...source, table, mapping: defaultMapping(table) });
  }

  const setField = (f: Field, v: string) =>
    source?.kind === 'table' && setSource({ ...source, mapping: { ...source.mapping, [f]: v === '' ? null : Number(v) } });

  const rows = source ? (source.kind === 'vcf' ? source.rows : applyMapping(source.table, source.mapping)) : [];
  const preview = classify(rows, existing);
  const counts = {
    new: preview.filter((p) => p.status === 'new').length,
    duplicate: preview.filter((p) => p.status === 'duplicate').length,
    error: preview.filter((p) => p.status === 'error').length,
  };
  const toImport = preview.filter((p) => p.status === 'new' || (includeDuplicates && p.status === 'duplicate'));

  async function runImport() {
    if (toImport.length === 0) return;
    setBusy(true);
    try {
      const now = Date.now();
      await api.bulkPut(
          'contacts',
          toImport.map(({ row }, i) => ({
            name: row.name,
            phone: normalisePhone(row.phone) || row.phone,
            email: row.email,
            address: row.address,
            nominee: row.nominee || undefined,
            idProof: row.idProof || undefined,
            createdAt: now + i,
            sortOrder: now + i,
          })),
        );
      setSummary({
        imported: toImport.length,
        duplicates: includeDuplicates ? 0 : counts.duplicate,
        errors: counts.error,
      });
      setSource(null);
    } catch (e) {
      setError(`Nothing was imported: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function downloadSample() {
    const url = URL.createObjectURL(new Blob(['﻿' + SAMPLE_CSV], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contacts-sample.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="card import" style={{ marginBottom: 24 }}>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Import contacts</h2>
        <button className="btn btn-utility" onClick={onClose}>Close</button>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Choose an Excel (.xlsx), CSV or phone contacts (.vcf) file. You can check everything before it is saved.{' '}
        <button type="button" className="link" onClick={downloadSample}>Download sample CSV</button>
      </p>
      <input
        type="file"
        accept=".xlsx,.xls,.csv,.vcf,.vcard,text/csv,text/vcard,text/x-vcard"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openFile(f);
          e.target.value = '';
        }}
      />
      {error && <div className="error">{error}</div>}

      {summary && (
        <div className="import-summary">
          Imported {summary.imported} {summary.imported === 1 ? 'contact' : 'contacts'}.
          {summary.duplicates > 0 && ` Skipped ${summary.duplicates} duplicate${summary.duplicates === 1 ? '' : 's'}.`}
          {summary.errors > 0 && ` Skipped ${summary.errors} row${summary.errors === 1 ? '' : 's'} with no name.`}
        </div>
      )}

      {source && (
        <>
          <div className="eyebrow" style={{ margin: '20px 0 8px' }}>
            {source.fileName} · {rows.length} {rows.length === 1 ? 'row' : 'rows'}
          </div>

          {source.kind === 'table' && (
            <>
              <label className="check">
                <input type="checkbox" checked={source.table.hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
                First row is column headings
              </label>
              <div className="member-form" style={{ marginTop: 8 }}>
                {FIELDS.map(({ key, label }) => (
                  <label key={key}>{label}
                    <Select
                      variant="field"
                      label={label}
                      layout="list"
                      options={[{ value: '', label: '— not in file —' }, ...source.table.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))]}
                      value={source.mapping[key] === null ? '' : String(source.mapping[key])}
                      onChange={(v) => setField(key, v)}
                    />
                  </label>
                ))}
              </div>
            </>
          )}

          <div className="import-counts">
            <span className="pill pill-full">{counts.new} new</span>
            <span className="pill pill-dup">{counts.duplicate} duplicate</span>
            <span className="pill pill-err">{counts.error} no name</span>
            {counts.duplicate > 0 && (
              <label className="check">
                <input type="checkbox" checked={includeDuplicates} onChange={(e) => setIncludeDuplicates(e.target.checked)} />
                Import duplicates anyway
              </label>
            )}
          </div>

          <div className="members">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Status</th>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Address</th>
                  <th>Nominee</th>
                  <th>ID proof</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, PREVIEW_LIMIT).map((p, i) => (
                  <tr key={i} className={`status-${p.status}`}>
                    <td>{i + 1}</td>
                    <td>
                      {p.status === 'new' ? 'New' : p.status === 'duplicate' ? 'Duplicate' : 'Error'}
                      {p.note && <div className="muted small">{p.note}</div>}
                    </td>
                    <td>{p.row.name}</td>
                    <td>{p.row.phone}</td>
                    <td>{p.row.email}</td>
                    <td>{p.row.address}</td>
                    <td>{p.row.nominee}</td>
                    <td>{p.row.idProof}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.length > PREVIEW_LIMIT && <div className="muted small" style={{ marginTop: 8 }}>Showing the first {PREVIEW_LIMIT} of {preview.length} rows.</div>}

          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={busy || toImport.length === 0} onClick={runImport}>
              Import {toImport.length} {toImport.length === 1 ? 'contact' : 'contacts'}
            </button>
            <button className="btn btn-utility" onClick={() => setSource(null)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
