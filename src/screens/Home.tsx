import { ChevronLeft, TriangleAlert } from 'lucide-react';
import { BarChart } from '../components/BarChart';
import { ProgressRing } from '../components/ProgressRing';
import { dailyPoints } from '../domain/stats';
import { useState } from 'react';
import { OverlapList } from '../components/ShiftForm';
import { SummaryLine } from '../components/SummaryLine';
import { EmployeeUpdates } from '../components/EmployeeUpdates';
import { MyPlans } from './Schedule';
import { useDialogs } from '../components/Dialogs';
import { useActiveEmployer, useData, useNow } from '../data/context';
import {
  currentMonthPeriod, currentRate, monthForecast, durationMs, formatDate, formatHM, formatHMS, formatMoney, formatRate, inPeriod, toTimeStr, todayPeriod, totals, wage, weekdayHe,
} from '../domain/calc';

/** Sunday 00:00 of the current week (Israeli week). */
function startOfWeek(): number {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()).getTime();
}

export function Home({ goEmployers, goStats, goTeam, goJournal }: { goEmployers: () => void; goStats: () => void; goTeam: () => void; goJournal?: () => void }) {
  const { service } = useData();
  const { toast, confirm } = useDialogs();
  const employer = useActiveEmployer();
  const active = service.activeShift();
  const now = useNow(1000, !!active);
  const [busy, setBusy] = useState(false);

  if (!employer) {
    const st = service.settings();
    // Managers who don't log hours for themselves.
    if (st.business) {
      return (
        <div className="empty">
          <h2>{st.business.name}</h2>
          <p>את העובדים, השעות והאישורים מנהלים במצב "ניהול עסק".</p>
          <button className="btn primary" onClick={goTeam}>לניהול העסק</button>
          <p className="muted small-text">רוצה לרשום גם שעות לעצמך? <button className="link" onClick={goEmployers}>הוספת עבודה</button></p>
        </div>
      );
    }
    if (st.role === 'manager') {
      return (
        <div className="empty">
          <h2>הבקשה לפתיחת העסק נשלחה</h2>
          <p>לאחר אישור מנהל המערכת יופיע מצב "ניהול עסק" עם קוד הצטרפות לעובדים.</p>
          <p className="muted small-text">מצב הבקשה מופיע בהגדרות ← עסקים וצוות.</p>
        </div>
      );
    }
    return (
      <div className="empty">
        <h2>אין עבודות עדיין</h2>
        <p>כדי להתחיל, יש להוסיף עבודה או מעסיק.</p>
        <button className="btn primary" onClick={goEmployers}>הוספה</button>
      </div>
    );
  }

  const activeHere = active?.employerId === employer.id ? active : undefined;
  const activeElsewhere = active && !activeHere ? active : undefined;
  const otherEmployer = activeElsewhere && service.employer(activeElsewhere.employerId);
  const shifts = service.shifts(employer.id);
  const rules = employer.payRules;
  const today = totals(shifts.filter((s) => inPeriod(s, todayPeriod())), rules);
  const week = totals(shifts.filter((s) => s.start >= startOfWeek()), rules);
  const recent = shifts.slice(0, 6);
  const liveMs = activeHere ? durationMs(activeHere, now) : 0;
  const liveWage = activeHere ? wage(activeHere, now) : 0;
  const longHours = service.settings().longShiftHours ?? 10;
  // Today's hours for the ring: closed entries + the running one.
  const targetMs = (service.settings().dailyTargetHours || 9) * 3_600_000;
  const todayMsLive = today.ms + (activeHere && inPeriod(activeHere, todayPeriod()) ? durationMs(activeHere, now) : 0);
  const month = totals(shifts.filter((s) => inPeriod(s, currentMonthPeriod())), rules);
  const forecast = monthForecast(month.wage);

  const start = async () => {
    if (activeElsewhere) {
      toast(`בעבודה כרגע אצל "${otherEmployer?.name}". יש לסיים אותה קודם.`, 'error');
      return;
    }
    setBusy(true);
    try {
      await service.startShift(employer.id);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    if (!activeHere) return;
    const overlaps = service.overlaps({ id: activeHere.id, start: activeHere.start, end: Date.now() });
    if (overlaps.length && !(await confirm({ title: 'חפיפה בין רישומים', message: <OverlapList shifts={overlaps} />, confirmText: 'סיום בכל זאת' }))) return;
    const ms = Date.now() - activeHere.start;
    if (ms < 60_000) {
      // Probably an accidental tap: offer to discard instead of keeping a sub-minute entry.
      const discard = await confirm({
        title: 'רישום קצר מדקה',
        message: 'הרישום נמשך פחות מדקה. למחוק אותו?',
        confirmText: 'מחיקה',
        cancelText: 'שמירה',
        danger: true,
      });
      if (discard) {
        await service.deleteShift(activeHere.id);
        toast('הרישום נמחק');
        return;
      }
    }
    setBusy(true);
    try {
      await service.endShift(activeHere.id);
      toast(`הרישום הסתיים: ${formatHM(Date.now() - activeHere.start)} שעות`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home">
      <div className="home-a">
      <section className="clock card">
        <div className="clock-employer">
          <span className="emp-dot-inline" style={{ background: service.colorOf(employer) }} />
          {employer.name}
        </div>
        {activeHere ? (
          <>
            <ProgressRing fraction={todayMsLive / targetMs} color={service.colorOf(employer)}>
              <div className="ring-label">התחלת ב־{toTimeStr(activeHere.start)}</div>
              <div className="timer" aria-live="off">{formatHMS(durationMs(activeHere, now))}</div>
              <div className="ring-sub">
                היום {formatHM(todayMsLive)} מתוך {formatHM(targetMs)}
              </div>
            </ProgressRing>
            <div className="clock-wage">
              שכר מצטבר: <b>{formatMoney(wage(activeHere, now))}</b>
              {todayMsLive > targetMs && <span className="over"> · +{formatHM(todayMsLive - targetMs)} מעבר ליעד</span>}
            </div>
            {longHours > 0 && liveMs > longHours * 3_600_000 && (
              <div className="warn"><TriangleAlert size={16} /> הרישום פתוח כבר {formatHM(liveMs)} — אולי שכחת לסיים? אפשר לסיים ולתקן את השעה ביומן.</div>
            )}
            <button className="big-btn stop" onClick={end} disabled={busy}>סיום</button>
          </>
        ) : (
          <>
            <ProgressRing fraction={todayMsLive / targetMs} color={service.colorOf(employer)} size={190}>
              <div className="ring-label">לא בעבודה</div>
              <div className="ring-total">{formatHM(todayMsLive)}</div>
              <div className="ring-sub">היום מתוך {formatHM(targetMs)}</div>
            </ProgressRing>
            <div className="clock-rate">תעריף: {formatRate(currentRate(employer))} לשעה</div>
            {activeElsewhere && (
              <div className="warn">
                <TriangleAlert size={16} /> בעבודה כרגע אצל <b>{otherEmployer?.name}</b> מ־{toTimeStr(activeElsewhere.start)}
                <button className="btn small" onClick={() => service.updateSettings({ activeEmployerId: activeElsewhere.employerId })}>
                  מעבר למעסיק זה
                </button>
              </div>
            )}
            <button className="big-btn go" onClick={start} disabled={busy || !!activeElsewhere}>התחלה</button>
          </>
        )}
      </section>

      </div>
      <div className="home-b">
      <EmployeeUpdates />
      <MyPlans />
      {/* Desktop: three stat cards; phone keeps the compact summary below. */}
      <div className="stat-row desk-only">
        {(
          [
            ['היום', today],
            ['השבוע', week],
            ['החודש', month],
          ] as const
        ).map(([label, t]) => (
          // The dashboard cards include the running entry.
          <div className="card stat-card" key={label}>
            <small>{label}</small>
            <b>{formatHM(t.ms + liveMs)}</b>
            <span>{formatMoney(t.wage + liveWage)}</span>
            {label === 'החודש' && forecast > month.wage + 1 && <small className="muted">צפי לסוף החודש: {formatMoney(forecast)}</small>}
          </div>
        ))}
      </div>

      <div className="card home-summary mobile-only">
        <SummaryLine t={today} label="היום:" showDays={false} />
        <SummaryLine t={month} label="החודש:" />
        {forecast > month.wage + 1 && <p className="muted small-text">צפי לסוף החודש בקצב הנוכחי: <b>{formatMoney(forecast)}</b></p>}
        {activeHere && <p className="muted small-text">* רישום פעיל ייכלל בסיכום לאחר הסיום.</p>}
      </div>

      <button className="card chart-card" onClick={goStats}>
        <div className="chart-card-head">
          <h3>שעות לפי יום · החודש</h3>
          <span className="link-like">סטטיסטיקה <ChevronLeft size={16} /></span>
        </div>
        <BarChart
          points={dailyPoints(shifts, currentMonthPeriod())}
          value={(p) => p.hours}
          format={(h) => formatHM(h * 3_600_000)}
          height={96}
          hint="לחיצה לפתיחת סטטיסטיקה מלאה"
        />
      </button>

      <section className="card recent desk-only">
        <div className="chart-card-head">
          <h3>רישומים אחרונים</h3>
          {goJournal && <button className="link-like" onClick={goJournal}>ליומן <ChevronLeft size={16} /></button>}
        </div>
        {recent.length === 0 && <p className="muted small-text">אין רישומים עדיין.</p>}
        {recent.map((r) => (
          <div className="recent-row" key={r.id}>
            <span className="recent-day">{weekdayHe(r.start)} {formatDate(r.start).slice(0, 5)}</span>
            <span className="muted">{toTimeStr(r.start)} עד {r.end ? toTimeStr(r.end) : 'עכשיו'}</span>
            <b>{formatHM(durationMs(r, now))}</b>
          </div>
        ))}
      </section>
      </div>

    </div>
  );
}
