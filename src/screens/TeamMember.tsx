import { Check, CheckCheck, Download, Lock, Pencil, Tag, Undo2 } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { Modal, useDialogs } from '../components/Dialogs';
import { ExportDialog } from '../components/ExportDialog';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { Group, Row, SubHeader } from '../components/SettingsList';
import { TimeInput } from '../components/TimeInput';
import { useData, useTeam } from '../data/context';
import type { Member, TeamShift } from '../data/team';
import {
  buildInterval, combine, dateKeyToDisplay, formatDate, formatDecimalHours, formatHM, formatMoney, monthPeriod,
  periodLabel, toDateKey, toTimeStr, weekdayHe,
} from '../domain/calc';
import type { Employer, Shift } from '../domain/types';

const dayMs = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

/** Manager view of one employee: journal, approvals, corrections, rate, month approval. */
export function TeamMember({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast, confirm } = useDialogs();
  const business = service.settings().business!;
  const [period, setPeriod] = usePeriod();
  const [member, setMember] = useState<Member | null>(null);
  const [shifts, setShifts] = useState<TeamShift[]>([]);
  const [rates, setRates] = useState<{ from: string; rate: number }[]>([]);
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [review, setReview] = useState<TeamShift | null>(null);
  const [dialog, setDialog] = useState<'rate' | 'nick' | 'export' | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [d, s, r, a] = await Promise.all([
        team.teamData(business.id, Date.now()),
        team.memberShifts(business.id, userId, dayMs(period.from), dayMs(period.to) + 86_400_000),
        team.memberRates(business.id, userId),
        team.approvedMonths(business.id),
      ]);
      setMember(d.members.find((m) => m.user_id === userId) ?? null);
      setShifts(s);
      setRates(r);
      setApproved(a);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [team, business.id, userId, period.from, period.to, toast]);

  useEffect(() => {
    void load();
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = team.subscribe(business.id, () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void load(), 400);
    });
    return unsub;
  }, [load, team, business.id]);

  const visible = shifts.filter((s) => !s.deleted);
  const pending = shifts.filter((s) => s.approval === 'pending');
  const closed = visible.filter((s) => s.end !== null);
  const totals = useMemo(() => {
    const days = new Set<string>();
    let ms = 0;
    let wage = 0;
    for (const s of closed) {
      ms += s.end! - s.start;
      wage += ((s.end! - s.start) / 3_600_000) * s.rate;
      days.add(toDateKey(s.start));
    }
    return { ms, wage, days: days.size };
  }, [closed]);

  // Day blocks (newest first), including pending deletions so they can be reviewed.
  const days = useMemo(() => {
    const map = new Map<string, TeamShift[]>();
    for (const s of shifts) {
      const k = toDateKey(s.start);
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [shifts]);

  const month = period.from.slice(0, 7);
  const fullMonth = (() => {
    const [y, m] = month.split('-').map(Number);
    const mp = monthPeriod(y, m - 1);
    return mp.from === period.from && mp.to === period.to;
  })();
  const monthApproved = approved.has(`${userId}:${month}`);
  const name = member?.display_name || 'עובד';
  const today = toDateKey(Date.now());
  const currentRate = rates.length ? [...rates].sort((a, b) => a.from.localeCompare(b.from)).filter((r) => r.from <= today).pop() ?? rates[0] : null;

  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn();
      toast(msg);
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const approveAll = async () => {
    if (!(await confirm({ title: 'אישור כל השינויים', message: `לאשר ${pending.length} שינויים ממתינים?`, confirmText: 'אישור הכל' }))) return;
    await run(async () => {
      for (const s of pending) await team.approve(s.id);
    }, 'כל השינויים אושרו');
  };

  const toggleMonth = async () => {
    if (pending.length && !monthApproved) {
      toast('יש שינויים שממתינים לאישור — יש לטפל בהם לפני אישור החודש', 'error');
      return;
    }
    const ok = await confirm({
      title: monthApproved ? 'ביטול אישור החודש' : 'אישור החודש',
      message: monthApproved
        ? 'העובד יוכל שוב לערוך את הרישומים של החודש.'
        : `החודש ${periodLabel(period)} יינעל לעריכה אצל העובד.`,
      confirmText: monthApproved ? 'ביטול אישור' : 'אישור החודש',
    });
    if (!ok) return;
    await run(() => team.setMonthApproval(business.id, userId, month, !monthApproved), monthApproved ? 'האישור בוטל' : 'החודש אושר');
  };

  // Report export reuses the employee report with a synthetic employer.
  const exportEmployer: Employer = { id: 'team', name: business.name, employeeName: name, rates: [], createdAt: 0, updatedAt: 0, deleted: false };
  const exportShifts: Shift[] = closed.map((s) => ({
    id: s.id, employerId: 'team', start: s.start, end: s.end, rate: s.rate, createdAt: 0, updatedAt: 0, deleted: false,
  }));

  return (
    <div className="settings2 member">
      <SubHeader onBack={onBack} backLabel="צוות" />
      <div className="member-hero">
        <Avatar name={name} size={56} />
        <div>
          <b>{name}</b>
          {member?.nickname && <small className="muted">{member.nickname}</small>}
          {member?.status === 'left' && <small className="muted">עזב/ה את העסק</small>}
        </div>
      </div>

      <PeriodPicker value={period} onChange={setPeriod} />

      <div className="card team-sum">
        <div><b>{formatHM(totals.ms)}</b><small>שעות ({formatDecimalHours(totals.ms)})</small></div>
        <div><b>{formatMoney(totals.wage)}</b><small>שכר</small></div>
        <div><b>{totals.days}</b><small>ימי עבודה</small></div>
      </div>

      {pending.length > 0 && (
        <div className="pending-banner">
          <span>{pending.length} שינויים ממתינים לאישור — לחיצה על רישום לבדיקה</span>
          <button className="btn small-btn" onClick={approveAll}><CheckCheck size={16} /> אישור הכל</button>
        </div>
      )}

      <Group>
        <Row
          icon={Tag}
          title="תעריף"
          sub={currentRate ? `${formatMoney(currentRate.rate)} לשעה · נקבע ע״י המנהל` : 'לא נקבע — לפי התעריף של העובד'}
          onClick={() => setDialog('rate')}
        />
        <Row icon={Pencil} color="#6366f1" title="כינוי / תפקיד" sub={member?.nickname || 'ללא'} onClick={() => setDialog('nick')} />
        {fullMonth && (
          <Row
            icon={monthApproved ? Lock : Check}
            color={monthApproved ? '#16a34a' : '#0f766e'}
            title={monthApproved ? `החודש אושר ונעול` : `אישור החודש ${periodLabel(period)}`}
            sub={monthApproved ? 'לחיצה לביטול האישור' : 'נועל את הרישומים לעריכה אצל העובד'}
            onClick={toggleMonth}
          />
        )}
        <Row icon={Download} color="#0284c7" title="ייצוא דוח לעובד" onClick={() => setDialog('export')} />
      </Group>

      {loading ? (
        <p className="muted center">טוען…</p>
      ) : days.length === 0 ? (
        <div className="empty small">אין רישומים בתקופה זו.</div>
      ) : (
        <table className="hours">
          <thead>
            <tr><th>תאריך</th><th>התחלה</th><th>סיום</th><th>סה"כ</th></tr>
          </thead>
          <tbody>
            {days.map(([key, list]) => {
              const total = list.filter((s) => !s.deleted && s.end !== null).reduce((a, s) => a + (s.end! - s.start), 0);
              return (
                <Fragment key={key}>
                  <tr className="day-head">
                    <td colSpan={3}>{weekdayHe(dayMs(key))} {dateKeyToDisplay(key).slice(0, 5)}</td>
                    <td className="total">{formatHM(total)}</td>
                  </tr>
                  {list.map((s) => (
                    <tr key={s.id} className={`entry ${s.approval === 'pending' ? 'is-pending' : ''} ${s.deleted ? 'is-deleted' : ''}`} onClick={() => setReview(s)}>
                      <td>
                        {s.approval === 'pending' && <span className="flag pending">{s.deleted ? 'בקשת מחיקה' : s.pendingPrev?.new ? 'חדש' : 'שינוי'}</span>}
                        {s.managerEdited && s.approval !== 'pending' && <span className="flag edited">תוקן</span>}
                      </td>
                      <td>{toTimeStr(s.start)}</td>
                      <td>{s.end === null ? <span className="live">עובד…</span> : toTimeStr(s.end)}</td>
                      <td></td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}

      {review && (
        <ReviewDialog
          shift={review}
          onClose={() => setReview(null)}
          onApprove={() => run(() => team.approve(review.id), 'השינוי אושר').then(() => setReview(null))}
          onReject={() => run(() => team.reject(review.id), 'השינוי נדחה והוחזר למצב הקודם').then(() => setReview(null))}
          onEdit={(start, end) => run(() => team.editShift(review.id, start, end), 'הרישום תוקן').then(() => setReview(null))}
        />
      )}
      {dialog === 'rate' && (
        <RateDialog
          onClose={() => setDialog(null)}
          initial={currentRate?.rate}
          onSave={(from, rate) => run(() => team.setMemberRate(business.id, userId, from, rate), 'התעריף עודכן').then(() => setDialog(null))}
        />
      )}
      {dialog === 'nick' && (
        <NickDialog
          initial={member?.nickname ?? ''}
          onClose={() => setDialog(null)}
          onSave={(n) => run(() => team.setNickname(business.id, userId, n), 'נשמר').then(() => setDialog(null))}
        />
      )}
      {dialog === 'export' && (
        <ExportDialog employer={exportEmployer} employeeName={name} period={period} shifts={exportShifts} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

export function ReviewDialog({ shift, onClose, onApprove, onReject, onEdit }: {
  shift: TeamShift;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
  onEdit: (start: number, end: number | null) => void;
}) {
  const { toast } = useDialogs();
  const [date, setDate] = useState(toDateKey(shift.start));
  const [startTime, setStartTime] = useState(toTimeStr(shift.start));
  const [endTime, setEndTime] = useState(shift.end ? toTimeStr(shift.end) : '');
  const prev = shift.pendingPrev;
  const save = () => {
    if (!date || !startTime) return toast('יש למלא תאריך ושעת כניסה', 'error');
    if (shift.end === null && !endTime) return onEdit(combine(date, startTime), null);
    if (!endTime) return toast('יש למלא שעת יציאה', 'error');
    const { start, end } = buildInterval(date, startTime, endTime);
    // Keep exact stored times for untouched fields.
    const s = startTime === toTimeStr(shift.start) && date === toDateKey(shift.start) ? shift.start : start;
    const e = shift.end && endTime === toTimeStr(shift.end) && date === toDateKey(shift.start) ? shift.end : end;
    if (e <= s) return toast('שעת היציאה חייבת להיות אחרי הכניסה', 'error');
    onEdit(s, e);
  };
  const describe = (start?: number, end?: number | null) =>
    start ? `${formatDate(start)} · ${toTimeStr(start)} עד ${end ? toTimeStr(end) : 'עכשיו'}` : '—';
  return (
    <Modal title={shift.approval === 'pending' ? 'בדיקת שינוי' : 'רישום'} onClose={onClose}>
      {shift.approval === 'pending' && (
        <div className="review-diff">
          {prev?.new ? (
            <p><b>רישום חדש</b> שהעובד הוסיף ידנית: {describe(shift.start, shift.end)}</p>
          ) : shift.deleted ? (
            <p><b>בקשת מחיקה</b> של: {describe(prev?.start_ms ?? shift.start, prev?.end_ms ?? shift.end)}</p>
          ) : (
            <>
              <p className="muted">לפני: {describe(prev?.start_ms, prev?.end_ms)}</p>
              <p><b>אחרי: {describe(shift.start, shift.end)}</b></p>
            </>
          )}
          <div className="actions">
            <button className="btn primary" onClick={onApprove}><Check size={18} /> אישור</button>
            <button className="btn danger-outline" onClick={onReject}><Undo2 size={18} /> דחייה</button>
          </div>
          <hr />
          <p className="muted small-text">או לתקן בעצמך:</p>
        </div>
      )}
      {!shift.deleted && (
        <>
          <div className="form">
            <label>
              תאריך
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <div className="row2">
              <label>
                שעת כניסה
                <TimeInput value={startTime} onChange={setStartTime} />
              </label>
              <label>
                שעת יציאה
                {shift.end === null ? <input type="text" value="עדיין עובד" disabled /> : <TimeInput value={endTime} onChange={setEndTime} />}
              </label>
            </div>
          </div>
          <div className="actions">
            <button className="btn primary" onClick={save}>שמירת תיקון</button>
            <button className="btn" onClick={onClose}>סגירה</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function RateDialog({ initial, onClose, onSave }: { initial?: number; onClose: () => void; onSave: (from: string, rate: number) => void }) {
  const { toast } = useDialogs();
  const [rate, setRate] = useState(initial ? String(initial) : '');
  const [from, setFrom] = useState(toDateKey(Date.now()));
  return (
    <Modal title="תעריף לעובד" onClose={onClose}>
      <div className="form">
        <label>
          תעריף שעתי (₪)
          <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} autoFocus />
        </label>
        <label>
          בתוקף מתאריך
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="muted small-text">רישומים מתאריך זה ואילך יחושבו בתעריף החדש. אצל העובד התעריף יוצג לקריאה בלבד.</span>
        </label>
      </div>
      <div className="actions">
        <button
          className="btn primary"
          onClick={() => {
            const r = Number(rate);
            if (!rate || !(r >= 0) || !from) return toast('יש להזין תעריף ותאריך', 'error');
            onSave(from, r);
          }}
        >
          שמירה
        </button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function NickDialog({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (n: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <Modal title="כינוי / תפקיד" onClose={onClose}>
      <div className="form">
        <label>
          נראה רק לך
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder="למשל: אחראית משמרת" autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => onSave(v)}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
