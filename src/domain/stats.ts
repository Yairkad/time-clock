import { durationMs, monthPeriod, toDateKey, wage, HEB_MONTHS } from './calc';
import type { Period, Shift } from './types';

export interface Point {
  key: string;
  /** Short axis label. */
  label: string;
  /** Full label for the readout. */
  title: string;
  hours: number;
  wage: number;
}

const closed = (shifts: Shift[]) => shifts.filter((s) => !s.deleted && s.end !== null);

/** One point per calendar day in the period (empty days included). */
export function dailyPoints(shifts: Shift[], period: Period): Point[] {
  const byDay = new Map<string, { ms: number; w: number }>();
  for (const s of closed(shifts)) {
    const k = toDateKey(s.start);
    if (k < period.from || k > period.to) continue;
    const cur = byDay.get(k) ?? { ms: 0, w: 0 };
    cur.ms += durationMs(s);
    cur.w += wage(s);
    byDay.set(k, cur);
  }
  const points: Point[] = [];
  const [y, m, d] = period.from.split('-').map(Number);
  for (let day = new Date(y, m - 1, d); toDateKey(day.getTime()) <= period.to; day.setDate(day.getDate() + 1)) {
    const k = toDateKey(day.getTime());
    const v = byDay.get(k);
    points.push({
      key: k,
      label: String(day.getDate()),
      title: `${day.getDate()}/${day.getMonth() + 1}`,
      hours: v ? v.ms / 3_600_000 : 0,
      wage: v?.w ?? 0,
    });
  }
  return points;
}

/** One point per month for the last `count` months, ending with the current month. */
export function monthlyPoints(shifts: Shift[], count = 12, now = Date.now()): Point[] {
  const d = new Date(now);
  const points: Point[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const p = monthPeriod(dt.getFullYear(), dt.getMonth());
    const days = dailyPoints(shifts, p);
    points.push({
      key: p.from.slice(0, 7),
      label: String(dt.getMonth() + 1),
      title: `${HEB_MONTHS[dt.getMonth()]} ${dt.getFullYear()}`,
      hours: days.reduce((a, x) => a + x.hours, 0),
      wage: days.reduce((a, x) => a + x.wage, 0),
    });
  }
  return points;
}
