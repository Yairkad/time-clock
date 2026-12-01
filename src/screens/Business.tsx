import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { useDialogs } from '../components/Dialogs';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { Group, Row } from '../components/SettingsList';
import { useData, useNow, useTeam } from '../data/context';
import type { CorrectionRequest, Member, ShiftPlan, TeamShift } from '../data/team';
import { planStatus } from './Schedule';
import { EmployeeUpdates } from '../components/EmployeeUpdates';
import { useCached } from '../data/useCached';
import { currentMonthPeriod, toDateKey, durationMs, payBreakdown, periodLabel, formatDate, formatHM, formatHMS, formatMoney, formatTotal, toTimeStr, weekdayHe } from '../domain/calc';
import type { Period } from '../domain/types';
import { exportPayroll, exportTeam, type PayrollEntry } from '../export/report';
import { ReviewDialog } from './TeamMember';

const DAY = 86_400_000;
const dayStart = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const monthStart = () => dayStart(currentMonthPeriod().from);
const todayStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
export const memberName = (m?: Member) => m?.display_name || 'עובד ללא שם';

/** Re-run `reload` on realtime changes in the business and when the app returns to the front. */
function useLive(reload: () => Promise<void>) {
  const team = useTeam();
  const { service } = useData();
  const id = service.settings().business?.id;
  useEffect(() => {
    if (!team || !id) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = team.subscribe(id, () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), 400);
    });
    const onVis = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [team, id, reload]);
}

/** Members + this month's entries (shared by "היום" and "עובדים"). */
export function useMonthTeam() {
  const team = useTeam();
  const { service } = useData();
  const b = service.settings().business;
  const r = useCached(
    b && !b.suspended ? `biz:${b.id}:month` : null,
    () => team!.teamData(b!.id, monthStart()),
    { members: [] as Member[], shifts: [] as TeamShift[] },
  );
  useLive(r.reload);
  return r;
}

function usePending() {
  const team = useTeam();
  const { service } = useData();
  const b = service.settings().business;
  const r = useCached(b && !b.suspended ? `biz:${b.id}:pending` : null, () => team!.pendingShifts(b!.id), [] as TeamShift[]);
  useLive(r.reload);
  return r;
}

/** Open correction requests from employees (approved months). */
export function useRequests() {
  const team = useTeam();
  const { service } = useData();
  const b = service.settings().business;
  const r = useCached(b && !b.suspended ? `biz:${b.id}:requests` : null, () => team!.correctionRequests(b!.id), [] as CorrectionRequest[]);
  useLive(r.reload);
  return r;
}

/** An open entry longer than this is probably a forgotten clock-out. */
export const LONG_OPEN_MS = 10 * 3_600_000;

/** Shown instead of business screens while the system admin has suspended the business. */
export function SuspendedNote() {
  return (
    <div className="card sgroup-pad">
      <b>העסק מושבת</b>
      <p className="muted">מנהל המערכת השבית את העסק. בזמן ההשבתה אין גישה לנתוני הצוות ועובדים חדשים לא יכולים להצטרף. העובדים ממשיכים לרשום שעות כרגיל.</p>
    </div>
  );
}

const kind = (s: TeamShift) => (s.pendingPrev?.new ? 'רישום חדש' : s.deleted ? 'מחיקה' : 'שינוי שעות');
const range = (start?: number, end?: number | null) => (start ? `${toTimeStr(start)} עד ${end ? toTimeStr(end) : 'עכשיו'}` : '');

/** The employee's note on an entry (the reason for a manual change). */
export function NoteLine({ s }: { s: TeamShift }) {
  return s.note ? <span className="note-line">“{s.note}”</span> : null;
}

function Diff({ s }: { s: TeamShift }) {
  const p = s.pendingPrev;
  if (p?.new) return <span className="diff"><b>{range(s.start, s.end)}</b>{s.end ? ` · ${formatHM(s.end - s.start)} שעות` : ''}</span>;
  if (s.deleted) return <span className="diff"><s>{range(p?.start_ms ?? s.start, p?.end_ms ?? s.end)}</s></span>;
  return (
    <span className="diff">
      <s>{range(p?.start_ms, p?.end_ms)}</s> ← <b>{range(s.start, s.end)}</b>
    </span>
  );
}

// ---- היום ------------------------------------------------------------------

export function BizToday({ go }: { go: (r: string) => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const b = service.settings().business;
  const { data, loading } = useMonthTeam();
  const pending = usePending();
  const requests = useRequests();
  const todayKey = toDateKey(Date.now());
  const plans = useCached(b && !b.suspended ? `biz:${b.id}:plans-today:${todayKey}` : null, () => team!.plans(b!.id, todayKey, todayKey), [] as ShiftPlan[]);
  useLive(plans.reload);
  const working = data.shifts.filter((s) => s.end === null);
  const now = useNow(1000, working.length > 0);
  if (!b) return null;
  if (b.suspended) return <div className="settings2"><h2>{b.name}</h2><SuspendedNote /></div>;
  const longOpen = working.filter((s) => now - s.start > LONG_OPEN_MS);

  const byId = new Map(data.members.map((m) => [m.user_id, m]));
  const activeCount = data.members.filter((m) => m.status === 'active').length;
  const t0 = todayStart();
  const brk = (s: TeamShift) => (s.breakMin ?? 0) * 60_000;
  const dur = (s: TeamShift, from = 0) => Math.max(0, (s.end ?? now) - Math.max(s.start, from) - (s.start >= from ? brk(s) : 0));
  const todayMs = data.shifts.filter((s) => (s.end ?? now) > t0).reduce((a, s) => a + dur(s, t0), 0);
  const monthMs = data.shifts.reduce((a, s) => a + dur(s), 0);
  const rulesOf = (uid: string) => byId.get(uid)?.pay_rules ?? b.payRules;
  const closedByUser = new Map<string, TeamShift[]>();
  for (const s of data.shifts) if (s.end !== null) closedByUser.set(s.user_id, [...(closedByUser.get(s.user_id) ?? []), s]);
  const monthCost =
    [...closedByUser].reduce((a, [uid, list]) => a + payBreakdown(list, rulesOf(uid)).total, 0) +
    working.reduce((a, s) => a + (dur(s) / 3_600_000) * s.rate, 0);
  const waiting = pending.data.length + requests.data.length;

  const decide = async (s: TeamShift, ok: boolean) => {
    if (!ok && !(await confirm({ title: 'דחיית השינוי', message: 'הרישום יחזור למצב הקודם (רישום חדש יימחק).', confirmText: 'דחייה', danger: true }))) return;
    try {
      await (ok ? team!.approve(s.id) : team!.reject(s.id));
      toast(ok ? 'אושר' : 'נדחה והוחזר למצב הקודם');
      await pending.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="settings2 biz">
      <div className="page-head">
        <h2>{b.name}</h2>
        <span className="muted">{new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      <div className="admin-tiles four">
        <div className="admin-tile"><small>בעבודה עכשיו</small><b>{working.length}</b><span>מתוך {activeCount}</span></div>
        <div className="admin-tile"><small>שעות היום</small><b>{formatHM(todayMs)}</b></div>
        <div className="admin-tile"><small>שעות החודש</small><b>{formatHM(monthMs)}</b><span>{formatMoney(monthCost)}</span></div>
        <div className="admin-tile">
          <small>ממתינים לטיפול</small><b className={waiting ? 'warn-num' : ''}>{waiting}</b>
          {requests.data.length > 0 && <span>{requests.data.length} בקשות תיקון</span>}
        </div>
      </div>
      {loading && <p className="muted center">טוען…</p>}
      <EmployeeUpdates />
      {longOpen.length > 0 && (
        <div className="card warn-card">
          <b>משמרות פתוחות יותר מ־10 שעות</b>
          <p className="muted small-text">ייתכן שהעובד שכח לסיים. לחיצה פותחת את העובד, שם אפשר לסיים את המשמרת.</p>
          {longOpen.map((s) => (
            <button key={s.id} className="link" onClick={() => go(`team/${s.user_id}`)}>
              {memberName(byId.get(s.user_id))} · פתוח {formatHM(now - s.start)}
            </button>
          ))}
        </div>
      )}
      <div className="admin-cols">
        <Group title="בעבודה עכשיו">
          {!loading && working.length === 0 && <div className="sgroup-pad muted">אף אחד לא בעבודה כרגע.</div>}
          {working.map((s) => {
            const m = byId.get(s.user_id);
            return (
              <Row
                key={s.id}
                lead={<Avatar name={memberName(m)} size={34} />}
                title={memberName(m)}
                sub={[`מ־${toTimeStr(s.start)}`, m?.nickname].filter(Boolean).join(' · ')}
                right={<span className={`live-num ${now - s.start > LONG_OPEN_MS ? 'warn-num' : ''}`}>{formatHMS(now - s.start)}</span>}
                onClick={() => go(`team/${s.user_id}`)}
                chevron={false}
              />
            );
          })}
        </Group>
        <Group title="סידור היום" action={{ label: 'סידור עבודה', onClick: () => go('schedule') }}>
          {plans.data.length === 0 && <div className="sgroup-pad muted">אין משמרות מתוכננות להיום.</div>}
          {plans.data.map((p) => {
            const st = planStatus(p, data.shifts, now);
            return (
              <Row
                key={p.id}
                title={<>{memberName(byId.get(p.user_id))}{st && <span className={`tag ${st.cls}`}>{st.cls === 'bad' ? st.label : st.cls === 'warn' ? 'איחור' : 'הגיע/ה'}</span>}</>}
                sub={`מתוכנן ${p.start_time}–${p.end_time}`}
                onClick={() => go(`team/${p.user_id}`)}
              />
            );
          })}
        </Group>
        <Group title="ממתינים לאישור" action={pending.data.length > 0 ? { label: 'לכולם', onClick: () => go('approvals') } : undefined}>
          {pending.data.length === 0 && <div className="sgroup-pad muted">אין שינויים שממתינים.</div>}
          {pending.data.slice(0, 3).map((s) => (
            <Row
              key={s.id}
              lead={<Avatar name={memberName(byId.get(s.user_id))} size={34} />}
              title={`${memberName(byId.get(s.user_id))} · ${kind(s)}`}
              sub={<>{weekdayHe(s.start)} {formatDate(s.start)}<br /><Diff s={s} /><NoteLine s={s} /></>}
              right={
                <span className="req-actions">
                  <button className="btn small-btn primary" onClick={() => void decide(s, true)}>אישור</button>
                  <button className="btn small-btn" onClick={() => void decide(s, false)}>דחייה</button>
                </span>
              }
            />
          ))}
        </Group>
      </div>
    </div>
  );
}

// ---- אישורים ---------------------------------------------------------------

export function BizApprovals() {
  const { service } = useData();
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const b = service.settings().business;
  const { data: list, loading, reload } = usePending();
  const requests = useRequests();
  const { data: month } = useMonthTeam();
  const [review, setReview] = useState<TeamShift | null>(null);
  const [busy, setBusy] = useState(false);
  if (!b) return null;
  if (b.suspended) return <div className="settings2"><h2>אישורים</h2><SuspendedNote /></div>;
  const byId = new Map(month.members.map((m) => [m.user_id, m]));

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const approveAll = async () => {
    if (!(await confirm({ title: 'אישור הכל', message: `לאשר את כל ${list.length} השינויים?`, confirmText: 'אישור הכל' }))) return;
    await run(() => team!.approveMany(list.map((s) => s.id)), 'כל השינויים אושרו');
  };
  const resolve = async (id: number, unlock: boolean) => {
    setBusy(true);
    try {
      await team!.resolveCorrection(id, unlock);
      toast(unlock ? 'החודש נפתח לעריכה אצל העובד' : 'הבקשה סומנה כטופלה');
      await requests.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings2 biz">
      <div className="page-head">
        <h2>אישורים{list.length ? ` · ${list.length}` : ''}</h2>
        {list.length > 1 && <button className="btn small-btn" disabled={busy} onClick={approveAll}>אישור הכל</button>}
      </div>
      {requests.data.length > 0 && (
        <Group title={`בקשות תיקון בחודש מאושר · ${requests.data.length}`}>
          {requests.data.map((r) => (
            <div key={r.id} className="sgroup-pad approval-req">
              <b>{memberName(byId.get(r.user_id))} · {r.month.split('-').reverse().join('/')}</b>
              <p>{r.message}</p>
              <div className="actbar">
                <button className="btn primary" disabled={busy} onClick={() => void resolve(r.id, true)}>פתיחת החודש לעריכה</button>
                <button className="btn" disabled={busy} onClick={() => void resolve(r.id, false)}>טופל (תיקנתי בעצמי)</button>
              </div>
            </div>
          ))}
        </Group>
      )}
      {loading && <p className="muted center">טוען…</p>}
      {!loading && list.length === 0 && <p className="muted center">אין שינויים שממתינים לאישור.</p>}
      {list.map((s) => (
        <div key={s.id} className="card approval">
          <Row
            lead={<Avatar name={memberName(byId.get(s.user_id))} size={34} />}
            title={`${memberName(byId.get(s.user_id))} · ${kind(s)}`}
            sub={<>{weekdayHe(s.start)} {formatDate(s.start)}<br /><Diff s={s} /><NoteLine s={s} /></>}
          />
          <div className="actbar">
            <button className="btn primary" disabled={busy} onClick={() => run(() => team!.approve(s.id), 'אושר')}>אישור</button>
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                if (await confirm({ title: 'דחיית השינוי', message: 'הרישום יחזור למצב הקודם (רישום חדש יימחק).', confirmText: 'דחייה', danger: true }))
                  await run(() => team!.reject(s.id), 'נדחה והוחזר למצב הקודם');
              }}
            >
              דחייה
            </button>
            {!s.deleted && <button className="btn" disabled={busy} onClick={() => setReview(s)}>תיקון</button>}
          </div>
        </div>
      ))}
      {review && (
        <ReviewDialog
          shift={review}
          onClose={() => setReview(null)}
          onApprove={() => run(() => team!.approve(review.id), 'אושר').then(() => setReview(null))}
          onReject={() => run(() => team!.reject(review.id), 'נדחה').then(() => setReview(null))}
          onEdit={(start, end, brk) => run(() => team!.editShift(review.id, start, end, brk), 'הרישום תוקן').then(() => setReview(null))}
        />
      )}
    </div>
  );
}

// ---- דוחות -----------------------------------------------------------------

interface ReportRow {
  user_id: string;
  name: string;
  nickname: string;
  ms: number;
  wage: number;
  days: number;
  pending: number;
  overtimeMs?: number;
  extra?: number;
  bank?: Member['bank'];
}

const isMonth = (p: Period) => p.from.slice(0, 7) === p.to.slice(0, 7) && p.from.endsWith('-01');

export function BizReports({ go }: { go: (r: string) => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const b = service.settings().business;
  const [period, setPeriod] = usePeriod();
  const [includeWage, setIncludeWage] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: month } = useMonthTeam();
  const { data, loading, reload } = useCached(
    b && !b.suspended ? `biz:${b.id}:report:${period.from}:${period.to}` : null,
    async () => {
      const [shifts, approved] = await Promise.all([
        team!.periodShifts(b!.id, dayStart(period.from), dayStart(period.to) + DAY),
        team!.approvedMonths(b!.id),
      ]);
      return { shifts, approved: [...approved] };
    },
    { shifts: [] as TeamShift[], approved: [] as string[] },
  );

  const rules = b?.payRules;
  const rows = useMemo<ReportRow[]>(() => {
    const out = new Map<string, ReportRow & { daySet: Set<string>; items: TeamShift[] }>();
    const blank = (user_id: string, name: string, nickname: string, bank?: Member['bank']) =>
      ({ user_id, name, nickname, bank, ms: 0, wage: 0, days: 0, pending: 0, daySet: new Set<string>(), items: [] as TeamShift[] });
    const memberRules = new Map(month.members.map((m) => [m.user_id, m.pay_rules]));
    for (const m of month.members) out.set(m.user_id, blank(m.user_id, memberName(m), m.nickname, m.bank));
    for (const s of data.shifts) {
      if (s.end === null) continue;
      const r = out.get(s.user_id) ?? blank(s.user_id, 'עובד', '');
      r.ms += durationMs(s);
      r.items.push(s);
      r.daySet.add(new Date(s.start).toDateString());
      if (s.approval === 'pending') r.pending++;
      out.set(s.user_id, r);
    }
    return [...out.values()]
      .map(({ daySet, items, ...r }) => {
        const pay = payBreakdown(items, memberRules.get(r.user_id) ?? rules);
        return { ...r, days: daySet.size, wage: pay.total, extra: pay.extra, overtimeMs: pay.overtimeMs };
      })
      .filter((r) => r.ms > 0 || r.pending > 0)
      .sort((a, b2) => b2.ms - a.ms);
  }, [data.shifts, month.members, rules]);

  // Cost by role (the manager's nickname for each employee).
  const byRole = useMemo(() => {
    const m = new Map<string, { ms: number; wage: number; n: number }>();
    for (const r of rows) {
      const k = r.nickname.trim() || 'ללא תפקיד';
      const v = m.get(k) ?? { ms: 0, wage: 0, n: 0 };
      v.ms += r.ms;
      v.wage += r.wage;
      v.n++;
      m.set(k, v);
    }
    return [...m.entries()].sort((a, b2) => b2[1].wage - a[1].wage);
  }, [rows]);

  if (!b) return null;
  if (b.suspended) return <div className="settings2"><h2>דוחות</h2><SuspendedNote /></div>;
  const totalMs = rows.reduce((a, r) => a + r.ms, 0);
  const totalWage = rows.reduce((a, r) => a + r.wage, 0);
  const monthKey = isMonth(period) ? period.from.slice(0, 7) : null;
  const approvedSet = new Set(data.approved);
  const activeIds = month.members.filter((m) => m.status === 'active').map((m) => m.user_id);
  const unapproved = monthKey ? activeIds.filter((id) => !approvedSet.has(`${id}:${monthKey}`)) : [];
  const blocked = unapproved.filter((id) => rows.find((r) => r.user_id === id)?.pending);

  const approveMonth = async () => {
    if (!monthKey) return;
    const ids = unapproved.filter((id) => !blocked.includes(id));
    if (!ids.length) return toast('יש לטפל קודם בשינויים שממתינים לאישור', 'error');
    const ok = await confirm({
      title: `אישור ${periodLabel(period)} לכולם`,
      message: `החודש יינעל לעריכה אצל ${ids.length} עובדים.${blocked.length ? ` ${blocked.length} עובדים עם שינויים ממתינים לא ייכללו.` : ''}`,
      confirmText: 'אישור החודש',
    });
    if (!ok) return;
    try {
      await team!.setMonthApprovals(b.id, ids, monthKey, true);
      toast('החודש אושר');
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const payroll = async () => {
    setBusy('payroll');
    try {
      const entries: Record<string, TeamShift[]> = {};
      for (const s of data.shifts) if (s.end !== null) (entries[s.user_id] ??= []).push(s);
      await exportPayroll({ businessName: b.name, period, rows, includeWage: true, ids: rows.map((r) => r.user_id), entries: entries as Record<string, PayrollEntry[]> });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const run = async (format: 'pdf' | 'xlsx' | 'csv') => {
    setBusy(format);
    try {
      await exportTeam({ businessName: b.name, period, rows, includeWage }, format);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="settings2 biz">
      <h2>דוחות</h2>
      <PeriodPicker value={period} onChange={setPeriod} />
      <div className="admin-tiles two">
        <div className="admin-tile"><small>שעות</small><b>{formatHM(totalMs)}</b></div>
        <div className="admin-tile"><small>עלות</small><b>{formatTotal(totalWage)}</b></div>
      </div>
      {loading && <p className="muted center">טוען…</p>}
      <Group title="לפי עובד">
        {!loading && rows.length === 0 && <div className="sgroup-pad muted">אין שעות בתקופה הזאת.</div>}
        {rows.map((r) => (
          <Row
            key={r.user_id}
            title={
              <>
                {r.name}
                {monthKey && approvedSet.has(`${r.user_id}:${monthKey}`) && <span className="tag ok">מאושר</span>}
                {r.pending > 0 && <span className="tag warn">{r.pending} ממתין</span>}
              </>
            }
            sub={[r.nickname, `${r.days} ימים`, formatTotal(r.wage), r.overtimeMs ? `${formatHM(r.overtimeMs)} נוספות` : ''].filter(Boolean).join(' · ')}
            right={<b className="num">{formatHM(r.ms)}</b>}
            onClick={() => go(`team/${r.user_id}`)}
          />
        ))}
      </Group>
      {monthKey && unapproved.length > 0 && rows.length > 0 && (
        <button className="btn wide" onClick={approveMonth}>אישור {periodLabel(period)} לכל העובדים ({unapproved.length - blocked.length})</button>
      )}
      {byRole.length > 1 && (
        <Group title="עלות לפי תפקיד">
          {byRole.map(([role, v]) => (
            <Row key={role} title={role} sub={`${v.n} עובדים · ${formatHM(v.ms)} שעות`} right={<b className="num">{formatMoney(v.wage)}</b>} />
          ))}
        </Group>
      )}
      <label className="check">
        <input type="checkbox" checked={includeWage} onChange={(e) => setIncludeWage(e.target.checked)} />
        כולל שכר בקובץ
      </label>
      <div className="export-buttons">
        <button className="btn primary" disabled={!!busy || !rows.length} onClick={() => run('pdf')}>{busy === 'pdf' ? 'מפיק…' : 'PDF'}</button>
        <button className="btn" disabled={!!busy || !rows.length} onClick={() => run('xlsx')}>{busy === 'xlsx' ? 'מפיק…' : 'Excel'}</button>
        <button className="btn" disabled={!!busy || !rows.length} onClick={() => run('csv')}>CSV</button>
        <button className="btn" disabled={!!busy || !rows.length} onClick={payroll}>{busy === 'payroll' ? 'מפיק…' : 'קובץ לשכר (מפורט)'}</button>
      </div>
    </div>
  );
}
