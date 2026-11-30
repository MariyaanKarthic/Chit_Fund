import { describe, expect, it } from 'vitest';
import { COUNTRIES, countryLabel, splitWhatsAppNumber, toWhatsAppNumber } from './countryCodes';

describe('toWhatsAppNumber', () => {
  it('adds the chosen country code to a national number', () => {
    expect(toWhatsAppNumber('98765 43210', '91')).toBe('919876543210');
    expect(toWhatsAppNumber('098765-43210', '91')).toBe('919876543210'); // leading 0 dropped
    expect(toWhatsAppNumber('50 123 4567', '971')).toBe('971501234567');
    expect(toWhatsAppNumber('9123 4567', '65')).toBe('6591234567');
  });

  it('keeps numbers that already have a country code', () => {
    expect(toWhatsAppNumber('+971 50 123 4567', '91')).toBe('971501234567');
    expect(toWhatsAppNumber('00971501234567', '91')).toBe('971501234567');
    expect(toWhatsAppNumber('919080162671', '91')).toBe('919080162671');
  });

  it('does not mistake an Indian mobile starting with 91 for a country code', () => {
    expect(toWhatsAppNumber('9198765432', '91')).toBe('919198765432');
  });

  it('returns nothing for empty or too-short numbers', () => {
    expect(toWhatsAppNumber('', '91')).toBe('');
    expect(toWhatsAppNumber(undefined)).toBe('');
    expect(toWhatsAppNumber('123', '91')).toBe('');
  });
});

describe('country list', () => {
  it('starts with India, has unique entries, and labels codes', () => {
    expect(COUNTRIES[0]).toEqual({ code: '91', iso: 'IN', name: 'India' });
    expect(new Set(COUNTRIES.map((c) => c.iso)).size).toBe(COUNTRIES.length);
    expect(countryLabel('971')).toBe('+971 United Arab Emirates');
    expect(countryLabel('999')).toBe('+999');
  });

  it('splits an international number into code and the rest', () => {
    expect(splitWhatsAppNumber('+971501234567')).toEqual({ code: '971', national: '501234567' });
    expect(splitWhatsAppNumber('98765 43210', '91')).toEqual({ code: '91', national: '98765 43210' });
  });
});
