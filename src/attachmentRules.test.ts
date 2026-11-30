import { describe, expect, it } from 'vitest';
import { attachmentProblem, formatSize, MAX_ATTACHMENT_BYTES } from './attachmentRules';

describe('attachments', () => {
  it('accepts photos and PDFs up to 5 MB', () => {
    expect(attachmentProblem({ name: 'upi.png', type: 'image/png', size: 200_000 })).toBeNull();
    expect(attachmentProblem({ name: 'cheque.jpg', type: 'image/jpeg', size: MAX_ATTACHMENT_BYTES })).toBeNull();
    expect(attachmentProblem({ name: 'note.pdf', type: '', size: 10 })).toBeNull(); // some systems give PDFs no type
  });

  it('refuses other files, big files and empty files with a clear reason', () => {
    expect(attachmentProblem({ name: 'list.xlsx', type: 'application/vnd.ms-excel', size: 10 })).toMatch(/only photos/);
    expect(attachmentProblem({ name: 'scan.jpg', type: 'image/jpeg', size: MAX_ATTACHMENT_BYTES + 1 })).toBe('scan.jpg is 5.0 MB. Files can be up to 5 MB.');
    expect(attachmentProblem({ name: 'x.png', type: 'image/png', size: 0 })).toMatch(/empty/);
    expect(attachmentProblem({ name: 'logo.svg', type: 'image/svg+xml', size: 10 })).toMatch(/only photos/); // SVG can carry script
  });

  it('formats sizes', () => {
    expect(formatSize(900)).toBe('900 B');
    expect(formatSize(250 * 1024)).toBe('250 KB');
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});
