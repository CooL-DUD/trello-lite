import { describe, test, expect } from 'vitest';
import { initials, formatDateTime } from '../src/utils.js';

describe('initials', () => {
  test('takes first letters of the first two words', () => {
    expect(initials('Иван Петров')).toBe('ИП');
    expect(initials('john ronald tolkien')).toBe('JR');
  });

  test('ignores role suffixes from demo names', () => {
    expect(initials('Alice (owner)')).toBe('A');
    expect(initials('Dave (Invited)')).toBe('D');
  });

  test('handles empty / missing name', () => {
    expect(initials('')).toBe('');
    expect(initials()).toBe('');
  });
});

describe('formatDateTime', () => {
  test('treats SQLite "YYYY-MM-DD HH:MM:SS" as UTC and shows local time', () => {
    // 10:30 UTC -> 15:30 in Asia/Almaty (UTC+5), see TZ in vitest.config.js
    expect(formatDateTime('2025-03-01 10:30:00')).toBe('01.03.2025, 15:30');
  });

  test('accepts ISO strings with timezone as is', () => {
    expect(formatDateTime('2025-03-01T10:30:00Z')).toBe('01.03.2025, 15:30');
  });

  test('returns empty string for empty value and the raw value if it is not a date', () => {
    expect(formatDateTime('')).toBe('');
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('not a date')).toBe('not a date');
  });
});
