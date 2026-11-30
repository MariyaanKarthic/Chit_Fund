// Contact import: CSV, Excel tables and vCard (.vcf). Pure functions, no UI or database.

export interface ImportRow {
  name: string;
  phone: string;
  email: string;
  address: string;
  nominee: string;
  idProof: string;
}
export type Field = keyof ImportRow;

export const FIELDS: { key: Field; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'address', label: 'Address' },
  { key: 'nominee', label: 'Nominee' },
  { key: 'idProof', label: 'ID proof' },
];

/** Column index for each field, or null when the file has no such column. */
export type Mapping = Record<Field, number | null>;

export const SAMPLE_CSV =
  'Name,Phone,Email,Address,Nominee,ID proof\r\n' +
  'முருகன்,9876543210,murugan@example.com,"12, North Street, Madurai",Selvi,1234\r\n' +
  'Lakshmi,+91 98765 43211,lakshmi@example.com,Chennai,,\r\n';

/** Phone in a form that can be compared: digits only, without +91 / 0091 / leading 0. */
export function normalisePhone(phone: string): string {
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('0091') && d.length === 14) d = d.slice(4);
  else if (d.startsWith('91') && d.length === 12) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 11) d = d.slice(1);
  return d;
}

/** RFC 4180 CSV: quoted fields, "" escapes, commas and line breaks inside quotes, BOM. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  // Excel in some regions saves with semicolons.
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

const ALIASES: Record<Field, { exact: string[]; contains: string[] }> = {
  name: { exact: ['name', 'fullname', 'contactname', 'membername', 'customername', 'displayname', 'பெயர்'], contains: ['name', 'பெயர்'] },
  phone: {
    exact: ['phone', 'mobile', 'mobileno', 'mobilenumber', 'phoneno', 'phonenumber', 'contactno', 'contactnumber', 'cell', 'cellno', 'whatsapp', 'tel', 'தொலைபேசி', 'கைபேசி', 'அலைபேசி'],
    contains: ['phone', 'mobile', 'contactno', 'தொலைபேசி', 'கைபேசி', 'அலைபேசி'],
  },
  email: { exact: ['email', 'emailid', 'emailaddress', 'mail', 'மின்னஞ்சல்'], contains: ['email', 'mail', 'மின்னஞ்சல்'] },
  address: { exact: ['address', 'addr', 'முகவரி'], contains: ['address', 'முகவரி'] },
  nominee: { exact: ['nominee', 'nomineename', 'நாமினி'], contains: ['nominee', 'நாமினி'] },
  idProof: { exact: ['idproof', 'id', 'aadhaar', 'aadhar', 'aadhaarno', 'aadharno', 'idno', 'idnumber'], contains: ['aadh', 'idproof'] },
};

const headerKey = (h: string) => h.toLowerCase().replace(/[\s_\-.:#()/\\]+/g, '').replace(/^﻿/, '');

/** Guesses which column holds each field. Exact header names win over partial matches. */
export function guessMapping(headers: string[]): Mapping {
  const keys = headers.map(headerKey);
  const used = new Set<number>();
  const mapping = {} as Mapping;
  for (const { key } of FIELDS) mapping[key] = null;
  for (const pass of ['exact', 'contains'] as const) {
    for (const { key } of FIELDS) {
      if (mapping[key] !== null) continue;
      const a = ALIASES[key];
      const i = keys.findIndex((k, i) => !used.has(i) && k !== '' && (pass === 'exact' ? a.exact.includes(k) : !/(type|label)$/.test(k) && a.contains.some((c) => k.includes(c))));
      if (i >= 0) { mapping[key] = i; used.add(i); }
    }
  }
  return mapping;
}

/** True when the first row looks like column headings rather than a contact. */
export const looksLikeHeader = (firstRow: string[]) => Object.values(guessMapping(firstRow)).some((v) => v !== null);

export interface Table {
  headers: string[]; // column labels shown in the mapping step
  rows: string[][];
  hasHeader: boolean;
}

/**
 * Turns raw rows into a table. Google/Outlook exports have "First Name" and "Last Name";
 * those are joined into one extra "Full name" column so a single column can be mapped to Name.
 */
export function toTable(raw: string[][], hasHeader = raw.length > 0 && looksLikeHeader(raw[0])): Table {
  const width = Math.max(0, ...raw.map((r) => r.length));
  let rows = raw.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
  let headers = hasHeader ? rows[0] : rows[0]?.map((_, i) => `Column ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`) ?? [];
  if (hasHeader) rows = rows.slice(1);
  rows = rows.filter((r) => r.some((c) => c !== ''));
  if (hasHeader) {
    const keys = headers.map(headerKey);
    const first = keys.findIndex((k) => k === 'firstname' || k === 'givenname');
    const last = keys.findIndex((k) => k === 'lastname' || k === 'familyname' || k === 'surname');
    const hasName = keys.some((k) => ALIASES.name.exact.includes(k));
    if (first >= 0 && !hasName) {
      const middle = keys.findIndex((k) => k === 'middlename');
      headers = [...headers, 'Full name'];
      rows = rows.map((r) => [...r, [r[first], middle >= 0 ? r[middle] : '', last >= 0 ? r[last] : ''].filter(Boolean).join(' ')]);
    }
  }
  return { headers, rows, hasHeader };
}

export function defaultMapping(t: Table): Mapping {
  if (t.hasHeader) {
    const m = guessMapping(t.headers);
    // Prefer the joined "Full name" over a plain "First Name" match.
    const full = t.headers.indexOf('Full name');
    if (full >= 0) m.name = full;
    return m;
  }
  const n = t.headers.length;
  return { name: n > 0 ? 0 : null, phone: n > 1 ? 1 : null, email: n > 2 ? 2 : null, address: n > 3 ? 3 : null, nominee: null, idProof: null };
}

export function applyMapping(t: Table, m: Mapping): ImportRow[] {
  const get = (r: string[], f: Field) => (m[f] === null ? '' : (r[m[f]!] ?? '').trim());
  return t.rows.map((r) => ({
    name: get(r, 'name'),
    phone: get(r, 'phone'),
    email: get(r, 'email'),
    address: get(r, 'address'),
    nominee: get(r, 'nominee'),
    idProof: get(r, 'idProof'),
  }));
}

// ---------- vCard ----------

function decodeQuotedPrintable(s: string, charset = 'utf-8'): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(s[i]));
  }
  try { return new TextDecoder(charset).decode(new Uint8Array(bytes)); }
  catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
}

const unescapeVcf = (s: string) => s.replace(/\\([nN,;\\:])/g, (_, c: string) => (c === 'n' || c === 'N' ? ' ' : c));
const splitVcf = (s: string) => s.split(/(?<!\\);/).map((p) => unescapeVcf(p).trim());

/** Parses one or more vCards (versions 2.1, 3.0, 4.0). */
export function parseVcf(text: string): ImportRow[] {
  const raw = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  // Unfold: a line starting with a space or tab continues the previous one;
  // in quoted-printable values a line ending with "=" also continues.
  const lines: string[] = [];
  for (const line of raw) {
    const prev = lines[lines.length - 1];
    if (prev !== undefined && /^[ \t]/.test(line)) lines[lines.length - 1] = prev + line.slice(1);
    else if (prev !== undefined && /QUOTED-PRINTABLE/i.test(prev.split(':')[0]) && prev.endsWith('=')) lines[lines.length - 1] = prev.slice(0, -1) + line;
    else lines.push(line);
  }

  const cards: ImportRow[] = [];
  let card: (ImportRow & { n: string }) | null = null;
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const left = line.slice(0, colon);
    let value = line.slice(colon + 1);
    const [prop, ...params] = left.split(';');
    const key = prop.split('.').pop()!.toUpperCase();
    if (key === 'BEGIN' && value.trim().toUpperCase() === 'VCARD') { card = { name: '', phone: '', email: '', address: '', nominee: '', idProof: '', n: '' }; continue; }
    if (key === 'END' && value.trim().toUpperCase() === 'VCARD') {
      if (card) {
        const { n, ...row } = card;
        if (!row.name) row.name = n;
        cards.push(row);
      }
      card = null;
      continue;
    }
    if (!card) continue;
    const p = params.join(';').toUpperCase();
    if (/QUOTED-PRINTABLE/.test(p)) value = decodeQuotedPrintable(value, params.find((x) => /^CHARSET=/i.test(x))?.split('=')[1] ?? 'utf-8');
    if (key === 'FN' && !card.name) card.name = unescapeVcf(value).trim();
    else if (key === 'N' && !card.n) {
      const [last = '', first = '', middle = '', prefix = '', suffix = ''] = splitVcf(value);
      card.n = [prefix, first, middle, last, suffix].filter(Boolean).join(' ');
    } else if (key === 'TEL' && !card.phone) card.phone = value.replace(/^tel:/i, '').trim();
    else if (key === 'EMAIL' && !card.email) card.email = unescapeVcf(value).trim();
    else if (key === 'ADR' && !card.address) card.address = splitVcf(value).filter(Boolean).join(', ');
  }
  return cards;
}

// ---------- preview ----------

export type RowStatus = 'new' | 'duplicate' | 'error';
export interface PreviewRow {
  row: ImportRow;
  status: RowStatus;
  note: string;
}

/**
 * Marks each row New, Duplicate (same phone as an existing contact or an earlier row) or Error (no name).
 * Phones are compared after normalisePhone. Rows with no phone are never duplicates.
 */
export function classify(rows: ImportRow[], existing: { name: string; phone: string }[]): PreviewRow[] {
  const known = new Map<string, string>();
  for (const c of existing) {
    const p = normalisePhone(c.phone);
    if (p && !known.has(p)) known.set(p, `Same phone as contact ${c.name}`);
  }
  return rows.map((row, i) => {
    if (!row.name) return { row, status: 'error', note: 'No name' };
    const p = normalisePhone(row.phone);
    if (p && known.has(p)) return { row, status: 'duplicate', note: known.get(p)! };
    if (p) known.set(p, `Same phone as row ${i + 1} in this file`);
    return { row, status: 'new', note: '' };
  });
}
