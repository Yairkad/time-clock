import { Download, Lock, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { Fragment, useState } from 'react';
import { ExportDialog } from '../components/ExportDialog';
import { SwipeRow } from '../components/SwipeRow';
import { useDesktop } from '../useDesktop';
import { Modal, useDialogs } from '../components/Dialogs';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { ShiftForm } from '../components/ShiftForm';
import { SummaryLine } from '../components/SummaryLine';
import { useActiveEmployer, useData, useNow, useTeam } from '../data/context';
import {
  type Totals, currentRate, findOverlaps, formatDate, formatDecimalHours, formatHM, formatMoney, formatTotal, formatRate, groupByDay, inPeriod, periodLabel, toDateKey, toTimeStr, totals, weekdayHe,
} from '../domain/calc';
import type { Shift } from '../domain/types';

export function Journal() {
  const { service } = useData();
  const employer = useActiveEmployer();
  const [period, setPeriod] = usePeriod();
  const [form, setForm] = useState<{ shift?: Shift } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [swiped, setSwiped] = useState<string | null>(null);
  const [correction, setCorrection] = useState<Shift | null>(null);
  const desktop = useDesktop();
  const { confirm, toast } = useDialogs();
  const remove = async (s: Shift) => {
    setSwiped(null);
    const ok = await confirm({
      title: 'מחיקת רישום',
      message: `למחוק את הרישום מ־${formatDate(s.start)} ${toTimeStr(s.start)}?`,
      confirmText: 'מחיקה',
      danger: true,
    });
    if (ok) {
      try {
        await service.deleteShift(s.id);
        toast('הרישום נמחק');
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    }
  };
  const hasActive = !!service.activeShift();
  const now = useNow(30_000, hasActive);

  if (!employer) return <div className="empty">אין מעסיקים עדיין.</div>;

  const all = service.shifts();
  const shifts = service.shifts(employer.id).filter((s) => inPeriod(s, period));
  const rows = groupByDay(shifts, 'desc', now);
  // Day blocks, newest day first; entries inside a day in time order.
  const days: { key: string; totalMs: number; entries: Shift[] }[] = [];
  for (const g of rows) {
    if (g.firstOfDay) days.push({ key: toDateKey(g.shift.start), totalMs: 0, entries: [] });
    const d = days[days.length - 1];
    d.entries.push(g.shift);
    if (g.dayTotalMs !== undefined) d.totalMs = g.dayTotalMs;
  }

  return (
    <div>
      <div className="toolbar">
        <h2>יומן שעות</h2>
        <div className="toolbar-actions">
          <button className="btn" onClick={() => setExporting(true)}>
            <Download size={18} /> ייצוא
          </button>
          <button className="btn primary" onClick={() => setForm({})}>
            <Plus size={18} /> הוספה ידנית
          </button>
        </div>
      </div>
      <PeriodPicker value={period} onChange={setPeriod} />

      <div className="journal-grid">
      <div className="journal-main">
      {rows.length === 0 ? (
        <div className="empty small">אין רישומים בתקופה זו.</div>
      ) : (
        <table className="hours">
          <thead>
            <tr>
              <th>תאריך</th>
              <th>התחלה</th>
              <th>סיום</th>
              <th>סה"כ</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <Fragment key={day.key}>
                {/* Phone: a heading row per day. Desktop: date and daily total sit on the day's first row. */}
                {!desktop && (
                  <tr className="day-head">
                    <td colSpan={3}>
                      {weekdayHe(day.entries[0].start)} {formatDate(day.entries[0].start)}
                    </td>
                    <td className="total">{formatHM(day.totalMs)}</td>
                  </tr>
                )}
                {day.entries.map((s, i) => {
                  const open = s.end === null;
                  const overlap = findOverlaps(s, all, now).length > 0;
                  const nextDay = s.end !== null && toDateKey(s.end - 1) !== toDateKey(s.start);
                  return (
                    <tr key={s.id} className={`entry ${open ? 'open' : ''} ${desktop && i === 0 ? 'day-first' : ''}`}>
                      <td colSpan={4} className="swipe-cell">
                        <SwipeRow
                          open={swiped === s.id}
                          onOpen={() => (service.isLocked(s.employerId, s.start) ? setSwiped(null) : setSwiped(s.id))}
                          onClose={() => setSwiped(null)}
                          onTap={() =>
                            service.isLocked(s.employerId, s.start) ? setCorrection(s) : setForm({ shift: s })
                          }
                          actions={
                            <>
                              <button className="swipe-btn edit" onClick={() => { setSwiped(null); setForm({ shift: s }); }}>
                                <Pencil size={18} /> עריכה
                              </button>
                              {!open && (
                                <button className="swipe-btn del" onClick={() => void remove(s)}>
                                  <Trash2 size={18} /> מחיקה
                                </button>
                              )}
                            </>
                          }
                        >
                          <div className="cells">
                            <span className="cell-date">{desktop && i === 0 ? `${weekdayHe(s.start)} ${formatDate(s.start)}` : ''}</span>
                            <span>
                              {toTimeStr(s.start)}
                              {overlap && <TriangleAlert className="dot-warn" size={15} aria-label="חופף לרישום אחר" />}
                            </span>
                            <span>
                              {open ? <span className="live">עובד…</span> : toTimeStr(s.end!)}
                              {nextDay && <sup>+1</sup>}
                            </span>
                            <span className="entry-flags">
                              {desktop && i === 0 && <b className="cell-total">{formatHM(day.totalMs)}</b>}
                              {s.approval === 'pending' && <span className="flag pending">ממתין לאישור</span>}
                              {s.decision === 'rejected' && s.approval !== 'pending' && <span className="flag rejected">השינוי נדחה</span>}
                              {s.managerEdited && s.approval !== 'pending' && s.decision !== 'rejected' && (
                                <span className="flag edited">{s.decision === 'added' ? 'נוסף ע״י המנהל' : 'תוקן ע״י המנהל'}</span>
                              )}
                              {!!s.breakMin && <span className="flag brk">הפסקה {s.breakMin}ד׳</span>}
                              {service.isLocked(s.employerId, s.start) && <Lock size={13} className="flag-lock" aria-label="חודש מאושר" />}
                              {desktop && !service.isLocked(s.employerId, s.start) && (
                                <span className="row-acts" onClick={(e) => e.stopPropagation()}>
                                  <button className="icon-btn" aria-label="עריכה" onClick={() => setForm({ shift: s })}><Pencil size={16} /></button>
                                  {!open && <button className="icon-btn" aria-label="מחיקה" onClick={() => void remove(s)}><Trash2 size={16} /></button>}
                                </span>
                              )}
                            </span>
                          </div>
                        </SwipeRow>
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>
                <SummaryLine t={totals(shifts, employer.payRules)} />
              </td>
            </tr>
          </tfoot>
        </table>
      )}
      {rows.length > 0 && (
        <p className="muted small-text">{desktop ? 'לחיצה על שורה לעריכה.' : 'לחיצה על שורה לעריכה · החלקה שמאלה לעריכה או מחיקה.'}</p>
      )}
      </div>
      {desktop && <JournalSide t={totals(shifts, employer.payRules)} rate={currentRate(employer)} label={periodLabel(period)} />}
      </div>
      {exporting && <ExportDialog employer={employer} period={period} shifts={shifts} onClose={() => setExporting(false)} />}
      {form && <ShiftForm employerId={employer.id} shift={form.shift} onClose={() => setForm(null)} />}
      {correction && employer.businessId && (
        <CorrectionDialog businessId={employer.businessId} shift={correction} onClose={() => setCorrection(null)} />
      )}
    </div>
  );
}

/** Desktop: summary panel beside the table. */
function JournalSide({ t, rate, label }: { t: Totals; rate: number; label: string }) {
  const avg = t.days ? t.ms / t.days : 0;
  return (
    <aside className="card journal-side">
      <b>סיכום · {label}</b>
      <div className="js-big">{formatHM(t.ms)}</div>
      <small className="muted">שעות ({formatDecimalHours(t.ms)})</small>
      <div className="js-kv"><span>ימי עבודה</span><b>{t.days}</b></div>
      <div className="js-kv"><span>ממוצע ליום</span><b>{formatHM(avg)}</b></div>
      <div className="js-kv"><span>תעריף נוכחי</span><b>{formatRate(rate)}</b></div>
      {!!t.overtimeMs && <div className="js-kv"><span>שעות נוספות</span><b>{formatHM(t.overtimeMs)}</b></div>}
      {!!t.extra && <div className="js-kv"><span>תוספת נוספות / שבת</span><b>{formatMoney(t.extra)}</b></div>}
      <div className="js-kv total"><span>לתשלום</span><b>{formatTotal(t.wage)}</b></div>
    </aside>
  );
}

/** A locked (approved) month: ask the manager to fix an entry. */
function CorrectionDialog({ businessId, shift, onClose }: { businessId: string; shift: Shift; onClose: () => void }) {
  const team = useTeam();
  const { toast } = useDialogs();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const month = toDateKey(shift.start).slice(0, 7);
  const send = async () => {
    if (!team) return toast('יש להתחבר לחשבון קודם', 'error');
    if (!msg.trim()) return toast('יש לכתוב מה צריך לתקן', 'error');
    setBusy(true);
    try {
      await team.requestCorrection(businessId, month, `${formatDate(shift.start)} ${toTimeStr(shift.start)}: ${msg.trim()}`);
      toast('הבקשה נשלחה למנהל');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title="בקשת תיקון מהמנהל" onClose={onClose}>
      <p className="muted small-text">
        החודש אושר ע״י המנהל ונעול לעריכה. אפשר לבקש ממנו לתקן את הרישום מ־{formatDate(shift.start)} {toTimeStr(shift.start)}, או לפתוח את החודש לעריכה.
      </p>
      <div className="form">
        <label>
          מה צריך לתקן?
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="למשל: יצאתי ב־17:00 ולא ב־16:00" autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={send}>{busy ? '…' : 'שליחה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
