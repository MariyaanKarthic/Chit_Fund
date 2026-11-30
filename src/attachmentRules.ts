// Rules for files attached to payments and payouts.

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** Same list as the office PC server accepts (SVG and other script-capable types are refused). */
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
export const ATTACHMENT_ACCEPT = `${ALLOWED_TYPES.join(',')},.jpg,.jpeg,.png,.webp,.gif,.pdf`;

const isAllowedType = (type: string, name: string) => ALLOWED_TYPES.includes(type) || (!type && /\.pdf$/i.test(name));

/** Returns why a file cannot be attached, or null when it is fine. */
export function attachmentProblem(file: { name: string; type: string; size: number }): string | null {
  if (!isAllowedType(file.type, file.name)) return `${file.name}: only photos (JPG, PNG…) and PDF files can be attached.`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `${file.name} is ${formatSize(file.size)}. Files can be up to 5 MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const isImage = (type: string) => type.startsWith('image/');
export const isPdf = (type: string, name: string) => type === 'application/pdf' || /\.pdf$/i.test(name);
