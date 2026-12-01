import { describe, expect, it } from 'vitest';
import {
  splitAtMidnight,
  buildInterval, findOverlaps, formatDecimalHours, formatHM, formatHoursWords, rateOn, totals, wage, withRate,
} from './calc';
import type { Shift } from './types';

const shift = (id: string, start: number, end: number | null, rate = 40): Shift => ({
  id, start, end, rate, employerId: 'e', createdAt: 0, updatedAt: 0, deleted: false,
});

describe('midnight crossing', () => {
  it('22:30 -> 03:15 is 4:45 / 4.75h', () => {
    const { start, end } = buildInterval('2026-11-20', '22:30', '03:15');
    expect(formatHM(end - start)).toBe('4:45');
    expect(formatDecimalHours(end - start)).toBe('4.75');
    expect(new Date(end).getDate()).toBe(21);
  });
  it('same day', () => {
    const { start, end } = buildInterval('2026-11-20', '08:00', '15:30');
    expect(formatHM(end - start)).toBe('7:30');
    expect(formatHoursWords(end - start)).toBe('7 שעות ו־30 דקות');
  });
});

describe('wage', () => {
  it('7.5h at 45 = 337.50', () => {
    const { start, end } = buildInterval('2026-11-20', '08:00', '15:30');
    expect(wage({ start, end, rate: 45 })).toBeCloseTo(337.5);
  });
  it('totals skip open and deleted shifts', () => {
    const a = buildInterval('2026-11-20', '08:00', '16:00');
    const t = totals([
      shift('1', a.start, a.end, 45),
      shift('2', a.start, null),
      { ...shift('3', a.start, a.end), deleted: true },
    ]);
    expect(t.count).toBe(1);
    expect(t.wage).toBeCloseTo(360);
  });
});

describe('historical rates', () => {
  const rates = withRate([{ from: '1970-01-01', rate: 40 }], '2026-11-15', 45);
  it('applies rate by date', () => {
    expect(rateOn({ rates }, '2026-11-10')).toBe(40);
    expect(rateOn({ rates }, '2026-11-15')).toBe(45);
    expect(rateOn({ rates }, '2026-11-20')).toBe(45);
  });
});

describe('overlaps', () => {
  it('detects 10-15 vs 14-18', () => {
    const a = buildInterval('2026-11-20', '10:00', '15:00');
    const b = buildInterval('2026-11-20', '14:00', '18:00');
    expect(findOverlaps({ start: b.start, end: b.end }, [shift('a', a.start, a.end)])).toHaveLength(1);
  });
  it('adjacent shifts do not overlap; self is ignored', () => {
    const a = buildInterval('2026-11-20', '10:00', '15:00');
    const b = buildInterval('2026-11-20', '15:00', '18:00');
    expect(findOverlaps({ start: b.start, end: b.end }, [shift('a', a.start, a.end)])).toHaveLength(0);
    expect(findOverlaps({ id: 'a', ...a }, [shift('a', a.start, a.end)])).toHaveLength(0);
  });
});

describe('split at midnight', () => {
  it('22:30 -> 03:15 becomes 1:30 + 3:15', () => {
    const { start, end } = buildInterval('2026-11-18', '22:30', '03:15');
    const parts = splitAtMidnight(start, end);
    expect(parts.map((p) => formatHM(p.end - p.start))).toEqual(['1:30', '3:15']);
    expect(new Date(parts[1].start).getHours()).toBe(0);
  });
  it('ending exactly at midnight stays one piece', () => {
    const { start, end } = buildInterval('2026-11-18', '20:00', '00:00');
    expect(splitAtMidnight(start, end)).toHaveLength(1);
  });
  it('same-day interval is untouched', () => {
    const { start, end } = buildInterval('2026-11-18', '08:00', '16:00');
    expect(splitAtMidnight(start, end)).toEqual([{ start, end }]);
  });
});

import { parseTime } from '../components/TimeInput';
describe('24h time parsing', () => {
  it('accepts common inputs', () => {
    expect(parseTime('0830')).toBe('08:30');
    expect(parseTime('830')).toBe('08:30');
    expect(parseTime('8')).toBe('08:00');
    expect(parseTime('22:5')).toBe('22:05');
    expect(parseTime('23:59')).toBe('23:59');
    expect(parseTime('00:00')).toBe('00:00');
  });
  it('rejects invalid', () => {
    expect(parseTime('2460')).toBeNull();
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('')).toBeNull();
  });
});

import { isNewer } from '../native/update';
describe('version compare', () => {
  it('detects newer versions', () => {
    expect(isNewer('v0.2.0', '0.1.9')).toBe(true);
    expect(isNewer('v1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('0.1.10', '0.1.9')).toBe(true);
    expect(isNewer('v0.1.0', '0.2.0')).toBe(false);
  });
});

import { toWhatsAppNumber } from '../native/sendReport';
describe('whatsapp number', () => {
  it('normalizes Israeli numbers', () => {
    expect(toWhatsAppNumber('050-123-4567')).toBe('972501234567');
    expect(toWhatsAppNumber('+972 50 123 4567')).toBe('972501234567');
    expect(toWhatsAppNumber('00972501234567')).toBe('972501234567');
  });
});

describe('short entries', () => {
  it('equal start/end times are the same minute, not 24 hours', () => {
    const { start, end } = buildInterval('2026-11-29', '08:30', '08:30');
    expect(end - start).toBe(0);
  });
  it('earlier end time still crosses midnight', () => {
    const { start, end } = buildInterval('2026-11-29', '08:30', '08:29');
    expect(formatHM(end - start)).toBe('23:59');
  });
});

import { initials } from '../components/Avatar';
describe('avatar initials', () => {
  it('uses first letters, avoiding narrow pairs', () => {
    expect(initials('משה כהן')).toBe('מכ');
    expect(initials('ישראל ישראלי')).toBe('יש');
    expect(initials('yair k')).toBe('YK');
    expect(initials('')).toBe('?');
  });
});

import { payBreakdown, durationMs as dur2 } from './calc';
describe('pay rules', () => {
  const day = (d: string, h0: number, h1: number, rate = 40, breakMin = 0) => {
    const [y, m, dd] = d.split('-').map(Number);
    return { start: new Date(y, m - 1, dd, h0).getTime(), end: new Date(y, m - 1, dd, h1).getTime(), rate, breakMin };
  };
  it('subtracts the break', () => {
    expect(dur2(day('2026-11-30', 8, 16, 40, 30))).toBe(7.5 * 3_600_000);
  });
  it('overtime 125% then 150%', () => {
    // Monday 12h: 8.6 regular, 2 at 125%, 1.4 at 150%
    const p = payBreakdown([day('2026-11-30', 8, 20)], { overtime: true });
    expect(p.total).toBeCloseTo(40 * (8.6 + 2 * 1.25 + 1.4 * 1.5));
    expect(p.overtimeMs).toBeCloseTo(3.4 * 3_600_000);
  });
  it('shabbat 150%', () => {
    const p = payBreakdown([day('2026-11-28', 8, 12)], { shabbat: true });
    expect(p.total).toBeCloseTo(40 * 4 * 1.5);
    expect(p.extra).toBeCloseTo(40 * 4 * 0.5);
  });
});

import { roundShekel } from './calc';
describe('rounding to a shekel', () => {
  it('up to 45 agorot down, above up', () => {
    expect(roundShekel(10.45)).toBe(10);
    expect(roundShekel(10.46)).toBe(11);
    expect(roundShekel(10.5)).toBe(11);
    expect(roundShekel(10.449999)).toBe(10);
    expect(roundShekel(0)).toBe(0);
  });
});
