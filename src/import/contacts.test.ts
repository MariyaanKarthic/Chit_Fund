import { describe, expect, it } from 'vitest';
import { applyMapping, classify, defaultMapping, normalisePhone, parseCsv, parseVcf, SAMPLE_CSV, toTable } from './contacts';
import { readXlsx } from './xlsx';

describe('normalisePhone', () => {
  it('strips spaces, dashes and the India prefix', () => {
    expect(normalisePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalisePhone('098765-43210')).toBe('9876543210');
    expect(normalisePhone('0091 9876543210')).toBe('9876543210');
    expect(normalisePhone('919876543210')).toBe('9876543210');
    expect(normalisePhone('(044) 2345 6789')).toBe('4423456789');
    expect(normalisePhone('')).toBe('');
  });
});

describe('CSV', () => {
  it('handles quotes, commas and line breaks inside quotes, BOM and a Tamil name', () => {
    const csv = '﻿Name,Mobile No,Email,முகவரி\r\n"முருகன்","98765 43210",m@x.in,"12, North St\nMadurai"\r\n"Ravi ""RK"" Kumar",9000000002,,Chennai\r\n\r\n';
    const t = toTable(parseCsv(csv));
    expect(t.hasHeader).toBe(true);
    const rows = applyMapping(t, defaultMapping(t));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'முருகன்', phone: '98765 43210', email: 'm@x.in', address: '12, North St\nMadurai' });
    expect(rows[1]).toMatchObject({ name: 'Ravi "RK" Kumar', phone: '9000000002', address: 'Chennai' });
  });

  it('reads semicolon-separated files', () => {
    expect(parseCsv('Name;Phone\nA;1')).toEqual([['Name', 'Phone'], ['A', '1']]);
  });

  it('maps the sample CSV headers', () => {
    const t = toTable(parseCsv(SAMPLE_CSV));
    expect(defaultMapping(t)).toEqual({ name: 0, phone: 1, email: 2, address: 3, nominee: 4, idProof: 5 });
  });

  it('joins first and last name from Google exports and skips the phone "Type" column', () => {
    const csv = 'First Name,Middle Name,Last Name,Phone 1 - Type,Phone 1 - Value,E-mail 1 - Type,E-mail 1 - Value\nRavi,,Kumar,Mobile,+91 90000 00002,Home,r@x.in\n';
    const t = toTable(parseCsv(csv));
    const [row] = applyMapping(t, defaultMapping(t));
    expect(row).toMatchObject({ name: 'Ravi Kumar', phone: '+91 90000 00002', email: 'r@x.in' });
  });

  it('treats a file without headers as Name, Phone, Email, Address', () => {
    const t = toTable(parseCsv('Lakshmi,9876543211,l@x.in,Chennai\n'));
    expect(t.hasHeader).toBe(false);
    expect(applyMapping(t, defaultMapping(t))[0]).toMatchObject({ name: 'Lakshmi', phone: '9876543211', email: 'l@x.in', address: 'Chennai' });
  });
});

describe('VCF', () => {
  it('reads two cards with a folded line, N fallback, ADR and quoted-printable Tamil', () => {
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=E0=AE=AE=E0=AF=81=E0=AE=B0=E0=AF=81=E0=AE=95=E0=AE=A9=E0=AF=8D;;;',
      'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=AE=AE=E0=AF=81=E0=AE=B0=E0=AF=81=E0=AE=95=E0=AE=A9=E0=AF=',
      '=8D',
      'TEL;CELL:+91 98765 43210',
      'TEL;HOME:044 2345 6789',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Kumar;Ravi;;;',
      'item1.EMAIL;TYPE=INTERNET:ravi@exa',
      ' mple.com',
      'ADR;TYPE=HOME:;;12\\, North Street;Madurai;TN;625001;India',
      'TEL;TYPE=CELL:9000000002',
      'END:VCARD',
      '',
    ].join('\r\n');
    const rows = parseVcf(vcf);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'முருகன்', phone: '+91 98765 43210' });
    expect(rows[1]).toMatchObject({
      name: 'Ravi Kumar',
      phone: '9000000002',
      email: 'ravi@example.com',
      address: '12, North Street, Madurai, TN, 625001, India',
    });
  });
});

describe('classify', () => {
  it('marks new, duplicate (existing contact or earlier row) and error rows', () => {
    const blank = { email: '', address: '', nominee: '', idProof: '' };
    const out = classify(
      [
        { ...blank, name: 'A', phone: '+91 90000 00001' },
        { ...blank, name: 'B', phone: '9000000002' },
        { ...blank, name: 'C', phone: '09000000002' },
        { ...blank, name: '', phone: '9000000003' },
        { ...blank, name: 'D', phone: '' },
        { ...blank, name: 'E', phone: '' },
      ],
      [{ name: 'Old', phone: '9000000001' }],
    );
    expect(out.map((o) => o.status)).toEqual(['duplicate', 'new', 'duplicate', 'error', 'new', 'new']);
    expect(out[0].note).toContain('Old');
    expect(out[2].note).toContain('row 2');
  });
});

/** Builds a zip with uncompressed entries, enough to test the .xlsx reader. */
function storedZip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = enc.encode(name);
    const d = enc.encode(content);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint32(18, d.length, true);
    local.setUint32(22, d.length, true);
    local.setUint16(26, n.length, true);
    parts.push(new Uint8Array(local.buffer), n, d);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint32(20, d.length, true);
    c.setUint32(24, d.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), n);
    offset += 30 + n.length + d.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out.buffer;
}

describe('xlsx', () => {
  it('reads shared strings, inline strings, numbers and skipped cells', async () => {
    const buf = storedZip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Contacts" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><t>Phone</t></si><si><r><t>முரு</t></r><r><t>கன்</t></r></si><si><t>A &amp; B</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9876543210</v></c></row>' +
        '<row r="3"><c r="A3" t="inlineStr"><is><t>Ravi</t></is></c><c r="C3" t="s"><v>3</v></c></row>' +
        '<row r="4"><c r="B4"><v>9.000000002E9</v></c></row>' +
        '</sheetData></worksheet>',
    });
    expect(await readXlsx(buf)).toEqual([
      ['Name', 'Phone'],
      ['முருகன்', '9876543210'],
      ['Ravi', '', 'A & B'],
      ['', '9000000002'],
    ]);
  });
});
