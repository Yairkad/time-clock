import { Moon, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useData } from '../data/context';
import {
  buildInterval, combine, splitAtMidnight, formatDate, formatDecimalHours, formatHM, formatMoney, msToHours, toDateKey, toTimeStr,
} from '../domain/calc';
import type { Shift } from '../domain/types';
import { Modal, useDialogs } from './Dialogs';
import { TimeInput } from './TimeInput';

interface Props {
  employerId: string;
  /** Existing shift to edit; omit to add a new one. */
  shift?: Shift;
  onClose: () => void;
}

export function ShiftForm({ employerId, shift, onClose }: Props) {
  const { service } = useData();
  const { confirm, toast } = useDialogs();
  const isActive = shift?.end === null;
  const now = Date.now();
  // Manual changes at a managed business wait for the manager.
  const managed = !!service.employer(employerId)?.businessId;

  const [date, setDate] = useState(toDateKey(shift?.start ?? now));
  const [startTime, setStartTime] = useState(shift ? toTimeStr(shift.start) : '');
  const [endTime, setEndTime] = useState(shift?.end ? toTimeStr(shift.end) : '');
  const [note, setNote] = useState(shift?.note ?? '');
  const [breakMin, setBreakMin] = useState(shift?.breakMin ? String(shift.breakMin) : '');
  const brk = Math.max(0, Math.round(Number(breakMin) || 0));

  const onDate = (d: string) => {
    setDate(d);
  };

  const interval = useMemo(() => {
    if (!date || !startTime) return null;
    if (isActive) return { start: combine(date, startTime), end: null as number | null };
    if (!endTime) return null;
    const built = buildInterval(date, startTime, endTime);
    // Untouched fields keep the exact stored time (seconds included), so short entries stay intact.
    if (shift && shift.end !== null && date === toDateKey(shift.start)) {
      if (startTime === toTimeStr(shift.start)) built.start = shift.start;
      if (endTime === toTimeStr(shift.end)) built.end = shift.end;
      if (built.end < built.start) return buildInterval(date, startTime, endTime);
    }
    return built;
  }, [date, startTime, endTime, isActive, shift]);

  const crossesMidnight = interval?.end != null && toDateKey(interval.end - 1) !== toDateKey(interval.start);
  const duration = interval ? Math.max(0, (interval.end ?? now) - interval.start - brk * 60_000) : 0;
  // Rate comes from the employer's settings by date; midnight-split parts use their own day's rate.
  const previewWage = interval
    ? (interval.end === null ? [{ start: interval.start, end: now }] : splitAtMidnight(interval.start, interval.end)).reduce(
        (sum, p, i) => sum + msToHours(Math.max(0, p.end - p.start - (i === 0 ? brk * 60_000 : 0))) * service.suggestedRate(employerId, toDateKey(p.start)),
        0,
      )
    : 0;
  const overlaps = interval ? service.overlaps({ id: shift?.id, ...interval }) : [];

  const save = async () => {
    if (!interval) return toast('יש למלא תאריך ושעות', 'error');
    if (interval.end !== null && brk * 60_000 >= interval.end - interval.start) return toast('ההפסקה ארוכה מהרישום', 'error');
    if (overlaps.length) {
      const ok = await confirm({
        title: 'חפיפה בין רישומים',
        message: <OverlapList shifts={overlaps} />,
        confirmText: 'שמור בכל זאת',
      });
      if (!ok) return;
    }
    try {
      if (shift) await service.updateShift(shift.id, { ...interval, note, breakMin: brk });
      else await service.addShift({ employerId, start: interval.start, end: interval.end!, note, breakMin: brk });
      const timesChanged = !shift || interval.start !== shift.start || interval.end !== shift.end || brk !== (shift.breakMin ?? 0);
      toast(managed && timesChanged && !isActive ? 'נשלח לאישור המנהל' : shift ? 'הרישום עודכן' : 'הרישום נוסף');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async () => {
    if (!shift) return;
    const ok = await confirm({
      title: 'מחיקת רישום',
      message: `למחוק את הרישום מ־${formatDate(shift.start)} ${toTimeStr(shift.start)}?${managed ? ' המחיקה תישלח לאישור המנהל.' : ''}`,
      confirmText: 'מחיקה',
      danger: true,
    });
    if (!ok) return;
    await service.deleteShift(shift.id);
    toast('הרישום נמחק');
    onClose();
  };

  return (
    <Modal title={shift ? 'עריכת רישום' : 'הוספת רישום'} onClose={onClose}>
      <div className="form">
        <label>
          תאריך
          <input type="date" value={date} max={toDateKey(now)} onChange={(e) => onDate(e.target.value)} />
        </label>
        <div className="row2">
          <label>
            שעת כניסה
            <TimeInput value={startTime} onChange={setStartTime} />
          </label>
          <label>
            שעת יציאה
            {isActive ? (
              <input type="text" value="עדיין עובד" disabled />
            ) : (
              <TimeInput value={endTime} onChange={setEndTime} />
            )}
          </label>
        </div>
        <label>
          הפסקה (דקות, לא בתשלום)
          <input type="number" inputMode="numeric" min="0" step="5" value={breakMin} onChange={(e) => setBreakMin(e.target.value)} placeholder="0" />
        </label>
        <label>
          {managed ? 'הערה / סיבה למנהל' : 'הערה'}
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={managed ? 'למשל: שכחתי להפעיל את השעון' : 'אופציונלי'} />
        </label>
        {managed && !isActive && <p className="managed-note">השינוי יישלח לאישור המנהל, ועד אז יסומן "ממתין לאישור".</p>}

        {interval && (
          <div className="preview">
            {crossesMidnight && (
              <div className="hint">
                <Moon size={16} /> עובר חצות — יישמר כשני רישומים: {formatDate(interval.start)} {toTimeStr(interval.start)}–00:00
                {' '}ו־{formatDate(interval.end!)} 00:00–{toTimeStr(interval.end!)}
              </div>
            )}
            <div>
              משך: <b>{formatHM(duration)}</b> ({formatDecimalHours(duration)} שעות)
            </div>
            <div>
              שכר: <b>{formatMoney(previewWage)}</b>
            </div>
            {overlaps.length > 0 && <div className="warn"><TriangleAlert size={16} /> חופף ל־{overlaps.length} רישומים אחרים</div>}
          </div>
        )}
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        {shift && !isActive && (
          <button className="btn danger-outline" onClick={remove}>מחיקה</button>
        )}
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

export function OverlapList({ shifts }: { shifts: Shift[] }) {
  const { service } = useData();
  return (
    <div>
      <p>הרישום חופף לרישומים הבאים:</p>
      <ul className="overlap-list">
        {shifts.map((s) => (
          <li key={s.id}>
            {service.employer(s.employerId)?.name}: {formatDate(s.start)} {toTimeStr(s.start)}–
            {s.end ? toTimeStr(s.end) : 'פעילה'}
          </li>
        ))}
      </ul>
    </div>
  );
}
