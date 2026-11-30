// Country calling codes for WhatsApp numbers (wa.me needs the full international number, digits only).

export interface Country {
  code: string; // calling code without "+", e.g. "91"
  iso: string; // e.g. "IN"
  name: string;
}

/** India first, then countries where members often live or work, then others A–Z. */
export const COUNTRIES: Country[] = [
  { code: '91', iso: 'IN', name: 'India' },
  { code: '971', iso: 'AE', name: 'United Arab Emirates' },
  { code: '966', iso: 'SA', name: 'Saudi Arabia' },
  { code: '974', iso: 'QA', name: 'Qatar' },
  { code: '965', iso: 'KW', name: 'Kuwait' },
  { code: '968', iso: 'OM', name: 'Oman' },
  { code: '973', iso: 'BH', name: 'Bahrain' },
  { code: '65', iso: 'SG', name: 'Singapore' },
  { code: '60', iso: 'MY', name: 'Malaysia' },
  { code: '94', iso: 'LK', name: 'Sri Lanka' },
  { code: '44', iso: 'GB', name: 'United Kingdom' },
  { code: '1', iso: 'US', name: 'United States / Canada' },
  { code: '61', iso: 'AU', name: 'Australia' },
  { code: '64', iso: 'NZ', name: 'New Zealand' },
  { code: '880', iso: 'BD', name: 'Bangladesh' },
  { code: '86', iso: 'CN', name: 'China' },
  { code: '33', iso: 'FR', name: 'France' },
  { code: '49', iso: 'DE', name: 'Germany' },
  { code: '852', iso: 'HK', name: 'Hong Kong' },
  { code: '62', iso: 'ID', name: 'Indonesia' },
  { code: '39', iso: 'IT', name: 'Italy' },
  { code: '81', iso: 'JP', name: 'Japan' },
  { code: '230', iso: 'MU', name: 'Mauritius' },
  { code: '95', iso: 'MM', name: 'Myanmar' },
  { code: '977', iso: 'NP', name: 'Nepal' },
  { code: '31', iso: 'NL', name: 'Netherlands' },
  { code: '92', iso: 'PK', name: 'Pakistan' },
  { code: '63', iso: 'PH', name: 'Philippines' },
  { code: '7', iso: 'RU', name: 'Russia' },
  { code: '27', iso: 'ZA', name: 'South Africa' },
  { code: '82', iso: 'KR', name: 'South Korea' },
  { code: '34', iso: 'ES', name: 'Spain' },
  { code: '41', iso: 'CH', name: 'Switzerland' },
  { code: '66', iso: 'TH', name: 'Thailand' },
  { code: '90', iso: 'TR', name: 'Turkey' },
  { code: '84', iso: 'VN', name: 'Vietnam' },
];

export const DEFAULT_COUNTRY_CODE = '91';

export const countryLabel = (code: string) => {
  const c = COUNTRIES.find((x) => x.code === code);
  return c ? `+${c.code} ${c.name}` : `+${code}`;
};

/**
 * Full WhatsApp number (digits only, with country code) for a phone as typed.
 * - "+971 50 123 4567" or "00971501234567": already international, kept as typed.
 * - "098765 43210" with code 91: the leading 0 (trunk prefix) is dropped → 919876543210.
 * - "919876543210" with code 91: already has the code (longer than a national number) → kept.
 * Returns '' when there is no usable number.
 */
export function toWhatsAppNumber(phone: string | undefined | null, countryCode: string = DEFAULT_COUNTRY_CODE): string {
  const raw = (phone ?? '').trim();
  if (!raw) return '';
  const code = (countryCode || DEFAULT_COUNTRY_CODE).replace(/\D/g, '') || DEFAULT_COUNTRY_CODE;
  if (raw.startsWith('+')) return raw.replace(/\D/g, '');
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) return digits.slice(2);
  digits = digits.replace(/^0+/, '');
  if (digits.length < 6) return '';
  if (digits.startsWith(code) && digits.length > 10 && digits.length - code.length >= 7) return digits;
  return code + digits;
}

/** The number without its country code, for showing next to a country picker. */
export function splitWhatsAppNumber(phone: string | undefined | null, defaultCode: string = DEFAULT_COUNTRY_CODE): { code: string; national: string } {
  const raw = (phone ?? '').trim();
  if (raw.startsWith('+') || raw.replace(/\D/g, '').startsWith('00')) {
    const digits = raw.replace(/\D/g, '').replace(/^00/, '');
    // longest matching code wins (e.g. 971 before 97x / 9)
    const match = [...COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((c) => digits.startsWith(c.code));
    if (match) return { code: match.code, national: digits.slice(match.code.length) };
  }
  return { code: defaultCode, national: raw };
}
