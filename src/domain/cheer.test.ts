import { describe, expect, it } from 'vitest';
import { CHEER_COUNTS, cheerState, greeting, streakLines } from './cheer';

// 2026-11-30 is a Monday.
const at = (day: number, h: number) => new Date(2026, 10, 30 + day, h, 0);

describe('greeting', () => {
  it('by time of day, first name only', () => {
    expect(greeting('דנה כהן', at(0, 8))).toBe('בוקר טוב, דנה ☀️');
    expect(greeting('דנה', at(0, 13))).toBe('צהריים טובים, דנה');
    expect(greeting('דנה', at(0, 17))).toBe('אחר הצהריים טובים, דנה');
    expect(greeting('דנה', at(0, 20))).toBe('ערב טוב, דנה');
    expect(greeting('דנה', at(0, 23))).toBe('לילה טוב, דנה 🌙');
    expect(greeting('', at(0, 8))).toBe('בוקר טוב ☀️');
  });
  it('Shabbat and a new week', () => {
    expect(greeting('דנה', at(4, 15))).toBe('שבת שלום, דנה'); // Friday 15:00
    expect(greeting('דנה', at(5, 10))).toBe('שבת שלום, דנה'); // Saturday 10:00
    expect(greeting('דנה', at(5, 20))).toBe('שבוע טוב, דנה'); // Saturday night
    expect(greeting('דנה', at(6, 9))).toBe('שבוע טוב, דנה'); // Sunday morning
  });
});

describe('encouragement', () => {
  const H = 3_600_000;
  it('state by progress', () => {
    expect(cheerState({ active: false, todayMs: 0, targetMs: 9 * H })).toBe('before');
    expect(cheerState({ active: true, todayMs: 2 * H, targetMs: 9 * H })).toBe('working');
    expect(cheerState({ active: true, todayMs: 7 * H, targetMs: 9 * H })).toBe('near');
    expect(cheerState({ active: true, todayMs: 10 * H, targetMs: 9 * H })).toBe('over');
    expect(cheerState({ active: false, todayMs: 5 * H, targetMs: 9 * H })).toBe('done');
  });
  it('the full lists', () => expect(CHEER_COUNTS).toEqual({ before: 16, working: 24, near: 8, over: 10, done: 14 }));
  it('streak lines', () => {
    expect(streakLines(2, 2)).toEqual([]);
    expect(streakLines(4, 5)).toEqual(['4 ימים ברצף, יפה!', 'שבוע עבודה מלא, כל הכבוד 🗓️']);
  });
});
