import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Modal, useDialogs } from '../components/Dialogs';
import { Group, Row } from '../components/SettingsList';
import { TimeInput } from '../components/TimeInput';
import { useData, useTeam } from '../data/context';
import type { Member, ShiftPlan, TeamShift } from '../data/team';
import { useCached } from '../data/useCached';
import { combine, dateKeyToDisplay, toDateKey, toTimeStr, weekdayHe } from '../domain/calc';
import { memberName, SuspendedNote, useMonthTeam } from './Business';

const DAY = 86_400_000;
const keyToMs = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const addDays = (k: string, n: number) => toDateKey(keyToMs(k) + n * DAY + 3_600_000);
/** Sunday of the week containing `ms`. */
const weekStart = (ms: number) => {
  const d = new Date(ms);
  return toDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()).getTime());
};
/** A planned start this late with no entry counts as a no-show. */
const LATE_MS = 30 * 60_000;

type Status = { label: string; cls: string };

/** Planned vs actual for one plan. */
export function planStatus(p: ShiftPlan, shifts: TeamShift[], now = Date.now()): Status | null {
  const start = combine(p.day, p.start_time);
  const mine = shifts.filter((s) => s.user_id === p.user_id && !s.deleted && toDateKey(s.start) === p.day);
  if (mine.length) {
    const first = Math.min(...mine.map((s) => s.start));
    const late = first - start > 10 * 60_000;
    const open = mine.some((s) => s.end === null);
    const last = Math.max(...mine.map((s) => s.end ?? now));
    return { label: `בפועל ${toTimeStr(first)}–${open ? 'עכשיו' : toTimeStr(last)}${late ? ' · איחור' : ''}`, cls: late ? 'warn' : 'ok' };
  }
  if (now > start + LATE_MS) return { label: 'לא הגיע/ה', cls: 'bad' };
  return null;
}

/** Business manager: weekly work schedule, planned vs actual. */
export function BizSchedule({ go }: { go: (r: string) => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const b = service.settings().business;
  const [week, setWeek] = useState(() => weekStart(Date.now()));
  const [adding, setAdding] = useState<string | null>(null);
  const { data: month } = useMonthTeam();
  const to = addDays(week, 6);
  const { data, loading, reload } = useCached(
    b && !b.suspended ? `biz:${b.id}:plans:${week}` : null,
    async () => {
      const [plans, shifts] = await Promise.all([
        team!.plans(b!.id, week, to),
        team!.periodShifts(b!.id, keyToMs(week), keyToMs(to) + DAY),
      ]);
      return { plans, shifts };
    },
    { plans: [] as ShiftPlan[], shifts: [] as TeamShift[] },
  );
  if (!b) return null;
  if (b.suspended) return <div className="settings2"><h2>סידור עבודה</h2><SuspendedNote /></div>;
  const byId = new Map(month.members.map((m) => [m.user_id, m]));
  const active = month.members.filter((m) => m.status === 'active');
  const today = toDateKey(Date.now());
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  const remove = async (p: ShiftPlan) => {
    if (!(await confirm({ title: 'מחיקת משמרת מתוכננת', message: `${memberName(byId.get(p.user_id))} · ${dateKeyToDisplay(p.day)} ${p.start_time}–${p.end_time}`, confirmText: 'מחיקה', danger: true }))) return;
    try {
      await team!.deletePlan(p.id);
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="settings2 biz">
      <div className="page-head">
        <h2>סידור עבודה</h2>
        <span className="week-nav">
          <button className="icon-btn" aria-label="שבוע קודם" onClick={() => setWeek(addDays(week, -7))}><ChevronRight size={18} /></button>
          <span>{dateKeyToDisplay(week).slice(0, 5)}–{dateKeyToDisplay(to).slice(0, 5)}</span>
          <button className="icon-btn" aria-label="שבוע הבא" onClick={() => setWeek(addDays(week, 7))}><ChevronLeft size={18} /></button>
        </span>
      </div>
      {loading && <p className="muted center">טוען…</p>}
      {days.map((d) => {
        const plans = data.plans.filter((p) => p.day === d);
        return (
          <Group
            key={d}
            title={`${weekdayHe(keyToMs(d))} ${dateKeyToDisplay(d).slice(0, 5)}${d === today ? ' · היום' : ''}`}
            action={active.length ? { label: 'הוספה', onClick: () => setAdding(d) } : undefined}
          >
            {plans.length === 0 && <div className="sgroup-pad muted small-text">אין משמרות מתוכננות.</div>}
            {plans.map((p) => {
              const st = planStatus(p, data.shifts);
              return (
                <Row
                  key={p.id}
                  title={<>{memberName(byId.get(p.user_id))}{st && <span className={`tag ${st.cls}`}>{st.cls === 'bad' ? st.label : st.cls === 'warn' ? 'איחור' : 'הגיע/ה'}</span>}</>}
                  sub={[`מתוכנן ${p.start_time}–${p.end_time}`, st && st.cls !== 'bad' ? st.label : '', p.note].filter(Boolean).join(' · ')}
                  right={<button className="icon-btn" aria-label="מחיקה" onClick={(e) => { e.stopPropagation(); void remove(p); }}><Trash2 size={16} /></button>}
                  onClick={() => go(`team/${p.user_id}`)}
                  chevron={false}
                />
              );
            })}
          </Group>
        );
      })}
      {adding && (
        <PlanDialog
          day={adding}
          members={active}
          onClose={() => setAdding(null)}
          onSave={async (users, start, end, note, repeat) => {
            try {
              for (const u of users) {
                for (let i = 0; i < repeat; i++) {
                  await team!.savePlan({ business_id: b.id, user_id: u, day: addDays(adding, i * 7), start_time: start, end_time: end, note });
                }
              }
              toast('נשמר');
              setAdding(null);
              await reload();
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
      )}
    </div>
  );
}

function PlanDialog({ day, members, onClose, onSave }: {
  day: string;
  members: Member[];
  onClose: () => void;
  onSave: (users: string[], start: string, end: string, note: string, repeatWeeks: number) => void;
}) {
  const { toast } = useDialogs();
  const [users, setUsers] = useState<string[]>([]);
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('16:00');
  const [note, setNote] = useState('');
  const [repeat, setRepeat] = useState('1');
  const toggle = (id: string) => setUsers((u) => (u.includes(id) ? u.filter((x) => x !== id) : [...u, id]));
  const save = () => {
    if (!users.length) return toast('יש לבחור עובד', 'error');
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return toast('יש למלא שעות', 'error');
    onSave(users, start, end, note.trim(), Math.min(12, Math.max(1, Number(repeat) || 1)));
  };
  return (
    <Modal title={`משמרת · ${weekdayHe(keyToMs(day))} ${dateKeyToDisplay(day)}`} onClose={onClose}>
      <div className="form">
        <div>
          <div className="field-label">עובדים</div>
          <div className="chip-pick">
            {members.map((m) => (
              <button key={m.user_id} type="button" className={users.includes(m.user_id) ? 'on' : ''} onClick={() => toggle(m.user_id)}>
                {memberName(m)}
              </button>
            ))}
          </div>
        </div>
        <div className="row2">
          <label>
            התחלה
            <TimeInput value={start} onChange={setStart} />
          </label>
          <label>
            סיום
            <TimeInput value={end} onChange={setEnd} />
          </label>
        </div>
        <label>
          הערה
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="אופציונלי" />
        </label>
        <label>
          לחזור על זה כל שבוע (מספר שבועות)
          <input type="number" inputMode="numeric" min="1" max="12" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

/** Employee home: my planned shifts in the coming week. */
export function MyPlans() {
  const { service } = useData();
  const team = useTeam();
  const managed = service.employers().some((e) => e.businessId);
  const from = toDateKey(Date.now());
  const to = addDays(from, 7);
  const { data } = useCached(team && managed ? `myplans:${from}` : null, () => team!.myPlans(from, to), [] as ShiftPlan[]);
  if (!data.length) return null;
  const bizName = (id: string) => service.employers().find((e) => e.businessId === id)?.name ?? '';
  return (
    <section className="card">
      <h3>המשמרות הבאות שלי</h3>
      <ul className="plan-list">
        {data.map((p) => (
          <li key={p.id}>
            <b>{p.day === from ? 'היום' : `${weekdayHe(keyToMs(p.day))} ${dateKeyToDisplay(p.day).slice(0, 5)}`}</b>
            <span>{p.start_time}–{p.end_time}</span>
            <span className="muted">{bizName(p.business_id)}{p.note ? ` · ${p.note}` : ''}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
