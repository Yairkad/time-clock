import { Download, Lock, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { Fragment, useState } from 'react';
import { ExportDialog } from '../components/ExportDialog';
import { SwipeRow } from '../components/SwipeRow';
import { useDesktop } from '../useDesktop';
import { useDialogs } from '../components/Dialogs';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { ShiftForm } from '../components/ShiftForm';
import { SummaryLine } from '../components/SummaryLine';
import { useActiveEmployer, useData, useNow } from '../data/context';
import {
  type Totals, currentRate, findOverlaps, formatDate, formatDecimalHours, formatHM, formatMoney, groupByDay, inPeriod, periodLabel, toDateKey, toTimeStr, totals, weekdayHe,
} from '../domain/calc';
import type { Shift } from '../domain/types';

export function Journal() {
  const { service } = useData();
  const employer = useActiveEmployer();
  const [period, setPeriod] = usePeriod();
  const [form, setForm] = useState<{ shift?: Shift } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [swiped, setSwiped] = useState<string | null>(null);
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
                            service.isLocked(s.employerId, s.start) ? toast('החודש אושר ע״י המנהל — לא ניתן לשנות', 'error') : setForm({ shift: s })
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
                              {s.managerEdited && s.approval !== 'pending' && <span className="flag edited">תוקן ע״י המנהל</span>}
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
                <SummaryLine t={totals(shifts)} />
              </td>
            </tr>
          </tfoot>
        </table>
      )}
      {rows.length > 0 && (
        <p className="muted small-text">{desktop ? 'לחיצה על שורה לעריכה.' : 'לחיצה על שורה לעריכה · החלקה שמאלה לעריכה או מחיקה.'}</p>
      )}
      </div>
      {desktop && <JournalSide t={totals(shifts)} rate={currentRate(employer)} label={periodLabel(period)} />}
      </div>
      {exporting && <ExportDialog employer={employer} period={period} shifts={shifts} onClose={() => setExporting(false)} />}
      {form && <ShiftForm employerId={employer.id} shift={form.shift} onClose={() => setForm(null)} />}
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
      <div className="js-kv"><span>תעריף נוכחי</span><b>{formatMoney(rate)}</b></div>
      <div className="js-kv total"><span>לתשלום</span><b>{formatMoney(t.wage)}</b></div>
    </aside>
  );
}
