import { Copy, FileDown, RefreshCw, Share2 } from 'lucide-react';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { exportTeam } from '../export/report';
import { TeamMember } from './TeamMember';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { Modal, useDialogs } from '../components/Dialogs';
import { Group, Row } from '../components/SettingsList';
import { useData, useNow, useTeam } from '../data/context';
import type { Member, TeamShift } from '../data/team';
import { currentMonthPeriod, formatDate, formatHM, formatHMS, formatMoney, monthPeriod, toTimeStr } from '../domain/calc';

const startOfMonth = () => {
  const p = currentMonthPeriod();
  const [y, m] = p.from.split('-').map(Number);
  return new Date(y, m - 1, 1).getTime();
};

/** Manager view: who is working now, and this month's hours per employee. */
export function Team({ path, go }: { path: string; go: (p: string) => void }) {
  const memberId = path.split('/')[1];
  if (memberId) return <TeamMember userId={memberId} onBack={() => go('team')} />;
  return <TeamList go={go} />;
}

function TeamList({ go }: { go: (p: string) => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast } = useDialogs();
  const business = service.settings().business;
  const [members, setMembers] = useState<Member[]>([]);
  const [shifts, setShifts] = useState<TeamShift[]>([]);
  const [lastSeen, setLastSeen] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [reporting, setReporting] = useState(false);

  const load = useCallback(async () => {
    if (!team || !business || business.suspended) return;
    try {
      const [d, ls, pc] = await Promise.all([team.teamData(business.id, startOfMonth()), team.lastSeen(business.id), team.pendingCounts(business.id)]);
      setMembers(d.members);
      setShifts(d.shifts);
      setLastSeen(ls);
      setPending(pc);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [team, business?.id]);

  useEffect(() => {
    void load();
    if (!team || !business) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const unsub = team.subscribe(business.id, () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void load(), 400);
    });
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  const activeByUser = useMemo(() => {
    const m: Record<string, TeamShift> = {};
    for (const s of shifts) if (s.end === null) m[s.user_id] = s;
    return m;
  }, [shifts]);
  const anyActive = Object.keys(activeByUser).length > 0;
  const now = useNow(1000, anyActive);

  const monthStart = startOfMonth();
  const monthTotals = useMemo(() => {
    const t: Record<string, { ms: number; wage: number; days: Set<string> }> = {};
    for (const s of shifts) {
      if (s.end === null || s.start < monthStart) continue;
      const cur = (t[s.user_id] ??= { ms: 0, wage: 0, days: new Set() });
      const ms = s.end - s.start;
      cur.ms += ms;
      cur.wage += (ms / 3_600_000) * s.rate;
      cur.days.add(new Date(s.start).toDateString());
    }
    return t;
  }, [shifts, monthStart]);

  if (!business) return <div className="empty">אין לך עסק. אפשר לפתוח אחד בהגדרות ← עסקים וצוות.</div>;

  const label = (m: Member) => m.display_name || 'עובד ללא שם';
  const active = members.filter((m) => m.status === 'active' && activeByUser[m.user_id]);
  const idle = members.filter((m) => m.status === 'active' && !activeByUser[m.user_id]);
  const left = members.filter((m) => m.status === 'left');
  const totalPending = Object.values(pending).reduce((a, x) => a + x, 0);
  const totalMs = Object.values(monthTotals).reduce((a, x) => a + x.ms, 0);
  const totalWage = Object.values(monthTotals).reduce((a, x) => a + x.wage, 0);
  const monthLabel = (() => {
    const [y, m] = monthPeriod(new Date().getFullYear(), new Date().getMonth()).from.split('-');
    return `${m}/${y}`;
  })();

  const share = async () => {
    const text = `הצטרפות ל"${business.name}" באפליקציית שעון נוכחות: הגדרות ← עסקים וצוות ← הצטרפות לעסק בקוד\nקוד: ${business.code}\nהורדה: https://github.com/Yairkad/time-clock/releases/latest/download/time-clock.apk`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast('ההזמנה הועתקה');
      }
    } catch {
      /* cancelled */
    }
  };

  const sub = (m: Member) => {
    const t = monthTotals[m.user_id];
    const parts = [m.nickname, t ? `החודש ${formatHM(t.ms)}` : 'החודש 0:00'];
    return parts.filter(Boolean).join(' · ');
  };

  if (business?.suspended) {
    return (
      <div className="settings2 team">
        <h2>צוות · {business.name}</h2>
        <div className="card sgroup-pad">
          <b>העסק מושבת</b>
          <p className="muted">מנהל המערכת השבית את העסק. בזמן ההשבתה אין גישה לנתוני הצוות ועובדים חדשים לא יכולים להצטרף. העובדים ממשיכים לרשום שעות כרגיל.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="settings2 team">
      <div className="team-head">
        <h2>צוות · {business.name}</h2>
        <button className="btn small-btn" onClick={() => void load()} aria-label="רענון"><RefreshCw size={16} /></button>
      </div>
      <div className="invite card">
        <div>
          <small className="muted">קוד הצטרפות לעובדים</small>
          <div className="invite-code" dir="ltr">{business.code}</div>
        </div>
        <button className="btn" onClick={() => void navigator.clipboard?.writeText(business.code).then(() => toast('הקוד הועתק'))}>
          <Copy size={16} />
        </button>
        <button className="btn primary" onClick={share}><Share2 size={16} /> הזמנה</button>
      </div>

      {totalPending > 0 && (
        <div className="pending-banner">
          <span>{totalPending} שינויים של עובדים ממתינים לאישורך</span>
        </div>
      )}
      {error && <p className="warn">{error}</p>}
      {loading && !error && <p className="muted center">טוען…</p>}

      {!loading && members.length === 0 && !error && (
        <p className="muted center">עדיין אין עובדים. שלח להם את קוד ההצטרפות.</p>
      )}

      {active.length > 0 && (
        <Group title={`בעבודה עכשיו · ${active.length}`}>
          {active.map((m) => {
            const s = activeByUser[m.user_id];
            return (
              <Row
                key={m.user_id}
                lead={<Avatar name={label(m)} size={38} />}
                title={label(m)}
                sub={`מ־${toTimeStr(s.start)}${m.nickname ? ` · ${m.nickname}` : ''}`}
                right={<span className="live-timer">{pending[m.user_id] ? <span className="count-badge">{pending[m.user_id]}</span> : null}● {formatHMS(now - s.start)}</span>}
                onClick={() => go(`team/${m.user_id}`)}
                chevron={false}
              />
            );
          })}
        </Group>
      )}

      {idle.length > 0 && (
        <Group title="לא בעבודה">
          {idle.map((m) => (
            <Row
              key={m.user_id}
              lead={<span className="avatar-off"><Avatar name={label(m)} size={38} /></span>}
              title={label(m)}
              sub={sub(m)}
              right={
                <>
                  {pending[m.user_id] ? <span className="count-badge">{pending[m.user_id]}</span> : null}
                  {lastSeen[m.user_id] ? <small className="muted">{formatDate(lastSeen[m.user_id])}</small> : null}
                </>
              }
              onClick={() => go(`team/${m.user_id}`)}
              chevron={false}
            />
          ))}
        </Group>
      )}

      {members.length > 0 && (
        <Group title={`החודש · ${monthLabel}`}>
          <div className="team-sum">
            <div><b>{formatHM(totalMs)}</b><small>שעות</small></div>
            <div><b>{formatMoney(totalWage)}</b><small>שכר</small></div>
            <div><b>{members.filter((m) => m.status === 'active').length}</b><small>עובדים</small></div>
          </div>
        </Group>
      )}

      {members.length > 0 && (
        <button className="btn wide" onClick={() => setReporting(true)}>
          <FileDown size={18} /> דוח צוות
        </button>
      )}

      {left.length > 0 && (
        <Group title="עזבו">
          {left.map((m) => (
            <Row key={m.user_id} lead={<span className="avatar-off"><Avatar name={label(m)} size={32} /></span>} title={label(m)} sub={sub(m)} onClick={() => go(`team/${m.user_id}`)} chevron={false} />
          ))}
        </Group>
      )}

      {reporting && <TeamReportDialog businessId={business.id} businessName={business.name} members={members} onClose={() => setReporting(false)} />}
    </div>
  );
}

/** Team report for a period: one row per employee. */
function TeamReportDialog({ businessId, businessName, members, onClose }: {
  businessId: string; businessName: string; members: Member[]; onClose: () => void;
}) {
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [period, setPeriod] = usePeriod();
  const [includeWage, setIncludeWage] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (format: 'pdf' | 'xlsx' | 'csv') => {
    setBusy(format);
    try {
      const [y, m, d] = period.from.split('-').map(Number);
      const [y2, m2, d2] = period.to.split('-').map(Number);
      const from = new Date(y, m - 1, d).getTime();
      const to = new Date(y2, m2 - 1, d2 + 1).getTime();
      const rows = await Promise.all(
        members.map(async (mem) => {
          const list = (await team.memberShifts(businessId, mem.user_id, from, to)).filter((s) => !s.deleted && s.end !== null);
          const days = new Set(list.map((s) => new Date(s.start).toDateString()));
          return {
            name: mem.display_name || 'עובד',
            nickname: mem.nickname,
            days: days.size,
            ms: list.reduce((a, s) => a + (s.end! - s.start), 0),
            wage: list.reduce((a, s) => a + ((s.end! - s.start) / 3_600_000) * s.rate, 0),
            pending: list.filter((s) => s.approval === 'pending').length,
          };
        }),
      );
      await exportTeam({ businessName, period, rows: rows.filter((r) => r.ms > 0 || r.pending > 0), includeWage }, format);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal title="דוח צוות" onClose={onClose}>
      <PeriodPicker value={period} onChange={setPeriod} />
      <label className="check">
        <input type="checkbox" checked={includeWage} onChange={(e) => setIncludeWage(e.target.checked)} />
        כולל שכר
      </label>
      <div className="export-buttons">
        <button className="btn primary" disabled={!!busy} onClick={() => run('pdf')}>{busy === 'pdf' ? 'מפיק…' : 'PDF'}</button>
        <button className="btn" disabled={!!busy} onClick={() => run('xlsx')}>{busy === 'xlsx' ? 'מפיק…' : 'Excel'}</button>
        <button className="btn" disabled={!!busy} onClick={() => run('csv')}>CSV</button>
      </div>
    </Modal>
  );
}
