import { Check, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCached } from '../data/useCached';
import { Avatar } from '../components/Avatar';
import { Modal, useDialogs } from '../components/Dialogs';
import { ExportDialog } from '../components/ExportDialog';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { Group, Row, SubHeader } from '../components/SettingsList';
import { TimeInput } from '../components/TimeInput';
import { useData, useTeam } from '../data/context';
import type { Member, TeamShift } from '../data/team';
import {
  bankLine, buildInterval, combine, hasPayRules, dateKeyToDisplay, durationMs, formatDate, formatHM, formatMoney, formatTotal, formatRate, monthPeriod, payBreakdown,
  periodLabel, toDateKey, toTimeStr, weekdayHe,
} from '../domain/calc';
import type { Employer, PayRules, Shift } from '../domain/types';
import { NoteLine } from './Business';
import { PayRulesGroup, SwitchRow } from './settings/EmployerScreen';

const dayMs = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

/** Manager view of one employee: summary, entries, approvals, month approval, role and rate. */
export function TeamMember({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast, confirm } = useDialogs();
  const business = service.settings().business!;
  const [period, setPeriod] = usePeriod();
  const [review, setReview] = useState<TeamShift | null>(null);
  const [dialog, setDialog] = useState<'rate' | 'nick' | 'export' | 'add' | 'remove' | 'pay' | 'password' | null>(null);

  const { data, loading, reload } = useCached(
    `biz:${business.id}:member:${userId}:${period.from}:${period.to}`,
    async () => {
      const [d, s, r, a] = await Promise.all([
        team.teamData(business.id, Date.now()),
        team.memberShifts(business.id, userId, dayMs(period.from), dayMs(period.to) + 86_400_000),
        team.memberRates(business.id, userId),
        team.approvedMonths(business.id),
      ]);
      const live = d.shifts.find((x) => x.user_id === userId && x.end === null) ?? null;
      return { member: d.members.find((m) => m.user_id === userId) ?? null, live, shifts: s, rates: r, approved: [...a] };
    },
    { member: null as Member | null, live: null as TeamShift | null, shifts: [] as TeamShift[], rates: [] as { from: string; rate: number }[], approved: [] as string[] },
  );
  const { member, live, shifts, rates } = data;

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    return team.subscribe(business.id, () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), 400);
    });
  }, [reload, team, business.id]);

  const visible = shifts.filter((s) => !s.deleted);
  const pending = shifts.filter((s) => s.approval === 'pending');
  const closed = visible.filter((s) => s.end !== null);
  // The employee's own rules, else the business default.
  const rules = member?.pay_rules ?? business.payRules;
  const totals = useMemo(() => {
    const days = new Set<string>();
    let ms = 0;
    for (const s of closed) {
      ms += durationMs(s);
      days.add(toDateKey(s.start));
    }
    const pay = payBreakdown(closed, rules);
    return { ms, wage: pay.total, extra: pay.extra, overtimeMs: pay.overtimeMs, days: days.size };
  }, [closed, rules]);
  // Newest first, including pending deletions so they can be reviewed.
  const entries = useMemo(() => [...shifts].sort((a, b) => b.start - a.start), [shifts]);

  const month = period.from.slice(0, 7);
  const fullMonth = (() => {
    const [y, m] = month.split('-').map(Number);
    const mp = monthPeriod(y, m - 1);
    return mp.from === period.from && mp.to === period.to;
  })();
  const monthApproved = data.approved.includes(`${userId}:${month}`);
  const name = member?.display_name || 'עובד';
  const today = toDateKey(Date.now());
  const sortedRates = [...rates].sort((a, b) => a.from.localeCompare(b.from));
  const currentRate = sortedRates.filter((r) => r.from <= today).pop() ?? sortedRates[0] ?? null;

  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn();
      toast(msg);
      await reload();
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
  const exportEmployer: Employer = { id: 'team', name: business.name, employeeName: name, rates: [], payRules: rules, createdAt: 0, updatedAt: 0, deleted: false };
  const exportShifts: Shift[] = closed.map((s) => ({
    id: s.id, employerId: 'team', start: s.start, end: s.end, rate: s.rate, breakMin: s.breakMin, createdAt: 0, updatedAt: 0, deleted: false,
  }));

  const status = member?.status === 'left' ? 'עזב/ה את העסק' : live ? `בעבודה מ־${toTimeStr(live.start)}` : '';
  const flag = (s: TeamShift) =>
    s.approval === 'pending' ? <span className="tag warn">{s.deleted ? 'בקשת מחיקה' : s.pendingPrev?.new ? 'חדש' : 'שינוי'}</span>
    : s.managerEdited ? <span className="tag">תוקן</span> : null;

  return (
    <div className="settings2 biz member">
      <SubHeader onBack={onBack} backLabel="עובדים" />
      <div className="card member-card">
        <Avatar name={name} size={48} />
        <div>
          <b>{name}</b>
          <small className="muted">{[member?.nickname, status].filter(Boolean).join(' · ') || 'לא בעבודה כרגע'}</small>
        </div>
      </div>

      <PeriodPicker value={period} onChange={setPeriod} />

      <div className="admin-tiles">
        <div className="admin-tile"><small>שעות</small><b>{formatHM(totals.ms)}</b><span>{totals.days} ימי עבודה</span></div>
        <div className="admin-tile">
          <small>שכר</small><b>{formatTotal(totals.wage)}</b>
          <span>{currentRate ? `${formatRate(currentRate.rate)} לשעה` : 'לפי תעריף העובד'}{totals.extra > 0.5 ? ` · כולל ${formatMoney(totals.extra)} נוספות/שבת` : ''}</span>
        </div>
      </div>

      {pending.length > 0 && (
        <Group title={`ממתינים לאישור · ${pending.length}`} action={pending.length > 1 ? { label: 'אישור הכל', onClick: approveAll } : undefined}>
          {pending.map((s) => (
            <Row
              key={s.id}
              title={<>{weekdayHe(s.start)} {formatDate(s.start)}{flag(s)}</>}
              sub={<>{`${toTimeStr(s.start)} עד ${s.end ? toTimeStr(s.end) : 'עכשיו'}`}{s.note && <> · <NoteLine s={s} /></>}</>}
              onClick={() => setReview(s)}
            />
          ))}
        </Group>
      )}

      <Group>
        {fullMonth && (
          <Row
            title={monthApproved ? `${periodLabel(period)} אושר ונעול` : `אישור חודש ${periodLabel(period)}`}
            sub={monthApproved ? 'לחיצה לביטול האישור' : 'נועל את הרישומים לעריכה אצל העובד'}
            onClick={toggleMonth}
          />
        )}
        <Row title="תפקיד / כינוי" right={<span className="muted">{member?.nickname || 'ללא'}</span>} onClick={() => setDialog('nick')} />
        <Row
          title="שעות נוספות ושבת"
          right={<span className="muted">{member?.pay_rules ? `אישי: ${payRulesLabel(member.pay_rules)}` : `כמו העסק (${payRulesLabel(business.payRules)})`}</span>}
          onClick={() => setDialog('pay')}
        />
        {bankLine(member?.bank) && (
          <Row
            title="פרטי חשבון"
            sub={bankLine(member?.bank)}
            onClick={() => void navigator.clipboard?.writeText(bankLine(member?.bank)).then(() => toast('הועתק'))}
            chevron={false}
          />
        )}
        <Row
          title="תעריף"
          right={<span className="muted">{currentRate ? `${formatRate(currentRate.rate)} מ־${dateKeyToDisplay(currentRate.from).slice(0, 8)}` : 'לפי העובד'}</span>}
          onClick={() => setDialog('rate')}
        />
        {member?.status === 'active' && <Row title="איפוס סיסמה" sub="אם העובד שכח את הסיסמה" onClick={() => setDialog('password')} chevron={false} />}
        {member?.status === 'active' && <Row title="הסרה מהעסק" danger onClick={() => setDialog('remove')} chevron={false} />}
      </Group>

      <div className="member-actions">
        {member?.status !== 'left' && <button className="btn small-btn primary" onClick={() => setDialog('add')}>הוספת רישום</button>}
        {live && <button className="btn small-btn" onClick={() => setReview(live)}>סיום המשמרת הפתוחה</button>}
        {closed.length > 0 && <button className="btn small-btn" onClick={() => setDialog('export')}>ייצוא</button>}
      </div>

      <Group title={`רישומים · ${periodLabel(period)}`}>
        {loading && <div className="sgroup-pad muted">טוען…</div>}
        {!loading && entries.length === 0 && <div className="sgroup-pad muted">אין רישומים בתקופה זו.</div>}
        {entries.map((s) => (
          <Row
            key={s.id}
            title={<>{weekdayHe(s.start)} {dateKeyToDisplay(toDateKey(s.start)).slice(0, 5)} · {toTimeStr(s.start)} עד {s.end ? toTimeStr(s.end) : 'עכשיו'}{flag(s)}</>}
            sub={[s.breakMin ? `הפסקה ${s.breakMin} דק׳` : '', s.note ? `“${s.note}”` : ''].filter(Boolean).join(' · ') || undefined}
            right={<b className={`num ${s.deleted ? 'muted' : ''}`}>{s.end ? formatHM(durationMs(s)) : <span className="live-num">עובד</span>}</b>}
            onClick={() => setReview(s)}
            chevron={false}
          />
        ))}
      </Group>

      {review && (
        <ReviewDialog
          shift={review}
          onClose={() => setReview(null)}
          onApprove={() => run(() => team.approve(review.id), 'השינוי אושר').then(() => setReview(null))}
          onReject={() => run(() => team.reject(review.id), 'השינוי נדחה והוחזר למצב הקודם').then(() => setReview(null))}
          onEdit={(start, end, brk) => run(() => team.editShift(review.id, start, end, brk), 'הרישום תוקן').then(() => setReview(null))}
          onDelete={() => run(() => team.deleteMemberShift(review.id), 'הרישום נמחק').then(() => setReview(null))}
        />
      )}
      {dialog === 'add' && (
        <AddShiftDialog
          onClose={() => setDialog(null)}
          onSave={(start, end, brk, note) => run(() => team.addMemberShift(business.id, userId, start, end, brk, note), 'הרישום נוסף').then(() => setDialog(null))}
        />
      )}
      {dialog === 'password' && <ResetPasswordDialog name={name} businessId={business.id} userId={userId} onClose={() => setDialog(null)} />}
      {dialog === 'remove' && (
        <RemoveDialog
          name={name}
          onClose={() => setDialog(null)}
          onRemove={(keep) => run(() => team.removeMember(business.id, userId, keep), 'העובד הוסר מהעסק').then(() => { setDialog(null); onBack(); })}
        />
      )}
      {dialog === 'rate' && (
        <RateDialog
          onClose={() => setDialog(null)}
          initial={currentRate?.rate}
          history={sortedRates}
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
      {dialog === 'pay' && (
        <MemberPayDialog
          name={name}
          initial={member?.pay_rules ?? null}
          businessRules={business.payRules ?? null}
          onClose={() => setDialog(null)}
          onSave={(r) => run(() => team.setMemberPayRules(business.id, userId, r), 'נשמר').then(() => setDialog(null))}
        />
      )}
      {dialog === 'export' && (
        <ExportDialog employer={exportEmployer} employeeName={name} bank={member?.bank} period={period} shifts={exportShifts} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

export function ReviewDialog({ shift, onClose, onApprove, onReject, onEdit, onDelete }: {
  shift: TeamShift;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
  onEdit: (start: number, end: number | null, breakMin: number) => void;
  onDelete?: () => void;
}) {
  const { toast, confirm } = useDialogs();
  const [date, setDate] = useState(toDateKey(shift.start));
  const [startTime, setStartTime] = useState(toTimeStr(shift.start));
  const [endTime, setEndTime] = useState(shift.end ? toTimeStr(shift.end) : '');
  const [breakMin, setBreakMin] = useState(shift.breakMin ? String(shift.breakMin) : '');
  const brk = Math.max(0, Math.round(Number(breakMin) || 0));
  const prev = shift.pendingPrev;
  const live = shift.end === null;
  const endNow = () => {
    const now = Date.now();
    if (now <= shift.start) return;
    onEdit(shift.start, now, brk);
  };
  const remove = async () => {
    if (onDelete && (await confirm({ title: 'מחיקת רישום', message: 'למחוק את הרישום? העובד יקבל על כך הודעה.', confirmText: 'מחיקה', danger: true }))) onDelete();
  };
  const save = () => {
    if (!date || !startTime) return toast('יש למלא תאריך ושעת כניסה', 'error');
    if (live && !endTime) return onEdit(combine(date, startTime), null, brk);
    if (!endTime) return toast('יש למלא שעת יציאה', 'error');
    const { start, end } = buildInterval(date, startTime, endTime);
    // Keep exact stored times for untouched fields.
    const s = startTime === toTimeStr(shift.start) && date === toDateKey(shift.start) ? shift.start : start;
    const e = shift.end && endTime === toTimeStr(shift.end) && date === toDateKey(shift.start) ? shift.end : end;
    if (e <= s) return toast('שעת היציאה חייבת להיות אחרי הכניסה', 'error');
    if (brk * 60_000 >= e - s) return toast('ההפסקה ארוכה מהרישום', 'error');
    onEdit(s, e, brk);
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
          {shift.note && <p className="note-line">הערת העובד: “{shift.note}”</p>}
          <div className="actions">
            <button className="btn primary" onClick={onApprove}><Check size={18} /> אישור</button>
            <button className="btn danger-outline" onClick={onReject}><Undo2 size={18} /> דחייה</button>
          </div>
          <hr />
          <p className="muted small-text">או לתקן בעצמך:</p>
        </div>
      )}
      {shift.approval !== 'pending' && shift.note && <p className="note-line">הערת העובד: “{shift.note}”</p>}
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
                <TimeInput value={endTime} onChange={setEndTime} />
                {live && <span className="muted small-text">עדיין עובד — אפשר להזין שעת סיום</span>}
              </label>
            </div>
            <label>
              הפסקה (דקות)
              <input type="number" inputMode="numeric" min="0" step="5" value={breakMin} onChange={(e) => setBreakMin(e.target.value)} placeholder="0" />
            </label>
          </div>
          <div className="actions">
            {live && <button className="btn primary" onClick={endNow}>סיום עכשיו</button>}
            <button className={`btn ${live ? '' : 'primary'}`} onClick={save}>שמירת תיקון</button>
            {onDelete && shift.approval !== 'pending' && !live && <button className="btn danger-outline" onClick={remove}>מחיקה</button>}
            <button className="btn" onClick={onClose}>סגירה</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function RateDialog({ initial, history, onClose, onSave }: {
  initial?: number; history: { from: string; rate: number }[]; onClose: () => void; onSave: (from: string, rate: number) => void;
}) {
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
        {history.length > 0 && (
          <div className="rate-history">
            <div className="field-label">היסטוריית תעריפים</div>
            <ul>
              {[...history].reverse().map((r, i) => (
                <li key={r.from}>
                  {i === history.length - 1 ? 'מההתחלה' : `מ־${dateKeyToDisplay(r.from)}`}: {formatRate(r.rate)}
                </li>
              ))}
            </ul>
          </div>
        )}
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

function AddShiftDialog({ onClose, onSave }: { onClose: () => void; onSave: (start: number, end: number, breakMin: number, note: string) => void }) {
  const { toast } = useDialogs();
  const [date, setDate] = useState(toDateKey(Date.now()));
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [breakMin, setBreakMin] = useState('');
  const [note, setNote] = useState('');
  const save = () => {
    if (!date || !startTime || !endTime) return toast('יש למלא תאריך ושעות', 'error');
    const { start, end } = buildInterval(date, startTime, endTime);
    const brk = Math.max(0, Math.round(Number(breakMin) || 0));
    if (end - start > 24 * 3_600_000) return toast('רישום לא יכול להיות ארוך מ־24 שעות', 'error');
    if (brk * 60_000 >= end - start) return toast('ההפסקה ארוכה מהרישום', 'error');
    onSave(start, end, brk, note);
  };
  return (
    <Modal title="הוספת רישום לעובד" onClose={onClose}>
      <div className="form">
        <label>
          תאריך
          <input type="date" value={date} max={toDateKey(Date.now())} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className="row2">
          <label>
            שעת כניסה
            <TimeInput value={startTime} onChange={setStartTime} />
          </label>
          <label>
            שעת יציאה
            <TimeInput value={endTime} onChange={setEndTime} />
          </label>
        </div>
        <label>
          הפסקה (דקות)
          <input type="number" inputMode="numeric" min="0" step="5" value={breakMin} onChange={(e) => setBreakMin(e.target.value)} placeholder="0" />
        </label>
        <label>
          הערה
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="אופציונלי" />
        </label>
        <p className="muted small-text">הרישום נשמר כמאושר, והעובד יקבל הודעה שהמנהל הוסיף אותו.</p>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>הוספה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function ResetPasswordDialog({ name, businessId, userId, onClose }: { name: string; businessId: string; userId: string; onClose: () => void }) {
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [pw, setPw] = useState(() => Math.random().toString(36).slice(2, 10));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await team.managerResetPassword(businessId, userId, pw);
      toast('הסיסמה עודכנה — מסור אותה לעובד');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`איפוס סיסמה · ${name}`} onClose={onClose}>
      <div className="form">
        <label>
          סיסמה חדשה
          <input dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <p className="muted small-text">מסור לעובד את הסיסמה. הוא יתנתק מכל המכשירים, יתחבר איתה ויוכל לשנות אותה בפרופיל.</p>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || pw.length < 6} onClick={save}>{busy ? '…' : 'איפוס'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function RemoveDialog({ name, onClose, onRemove }: { name: string; onClose: () => void; onRemove: (keepHistory: boolean) => void }) {
  const [keep, setKeep] = useState(true);
  return (
    <Modal title={`הסרת ${name} מהעסק`} onClose={onClose}>
      <p>העובד יפסיק להופיע בצוות, והשעות שלו יישארו אצלו כמעסיק פרטי. שינויים שממתינים לאישור יאושרו כמו שהם.</p>
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        להשאיר אצלי את השעות הקודמות שלו (לצורך שכר)
      </label>
      <div className="actions">
        <button className="btn danger" onClick={() => onRemove(keep)}>הסרה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

export const payRulesLabel = (r?: PayRules | null) =>
  hasPayRules(r) ? [r?.overtime && 'נוספות', r?.shabbat && 'שבת'].filter(Boolean).join(' + ') : 'ללא';

function MemberPayDialog({ name, initial, businessRules, onClose, onSave }: {
  name: string; initial: PayRules | null; businessRules: PayRules | null; onClose: () => void; onSave: (r: PayRules | null) => void;
}) {
  const [custom, setCustom] = useState(!!initial);
  const [rules, setRules] = useState<PayRules>(initial ?? businessRules ?? {});
  return (
    <Modal title={`שעות נוספות ושבת · ${name}`} onClose={onClose}>
      <div className="form">
        <SwitchRow
          title="הגדרה אישית לעובד"
          sub={custom ? 'הכללים כאן חלים רק עליו' : `כרגע כמו העסק: ${payRulesLabel(businessRules)}`}
          checked={custom}
          onChange={setCustom}
        />
      </div>
      {custom && <PayRulesGroup value={rules} onChange={setRules} bare />}
      <div className="actions">
        <button className="btn primary" onClick={() => onSave(custom ? rules : null)}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
