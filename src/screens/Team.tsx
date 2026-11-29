import { Copy, RefreshCw, Share2 } from 'lucide-react';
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
export function Team() {
  const { service } = useData();
  const team = useTeam();
  const { toast } = useDialogs();
  const business = service.settings().business;
  const [members, setMembers] = useState<Member[]>([]);
  const [shifts, setShifts] = useState<TeamShift[]>([]);
  const [lastSeen, setLastSeen] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Member | null>(null);

  const load = useCallback(async () => {
    if (!team || !business) return;
    try {
      const [d, ls] = await Promise.all([team.teamData(business.id, startOfMonth()), team.lastSeen(business.id)]);
      setMembers(d.members);
      setShifts(d.shifts);
      setLastSeen(ls);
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
                right={<span className="live-timer">● {formatHMS(now - s.start)}</span>}
                onClick={() => setSelected(m)}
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
              right={lastSeen[m.user_id] ? <small className="muted">{formatDate(lastSeen[m.user_id])}</small> : undefined}
              onClick={() => setSelected(m)}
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

      {left.length > 0 && (
        <Group title="עזבו">
          {left.map((m) => (
            <Row key={m.user_id} lead={<span className="avatar-off"><Avatar name={label(m)} size={32} /></span>} title={label(m)} sub={sub(m)} />
          ))}
        </Group>
      )}

      {selected && <MemberDialog member={selected} businessId={business.id} totals={monthTotals[selected.user_id]} onClose={() => setSelected(null)} onSaved={load} />}
    </div>
  );
}

function MemberDialog({ member, businessId, totals, onClose, onSaved }: {
  member: Member;
  businessId: string;
  totals?: { ms: number; wage: number; days: Set<string> };
  onClose: () => void;
  onSaved: () => void;
}) {
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [nick, setNick] = useState(member.nickname);
  const save = async () => {
    try {
      await team.setNickname(businessId, member.user_id, nick);
      toast('נשמר');
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Modal title={member.display_name || 'עובד'} onClose={onClose}>
      <div className="team-sum">
        <div><b>{formatHM(totals?.ms ?? 0)}</b><small>שעות החודש</small></div>
        <div><b>{formatMoney(totals?.wage ?? 0)}</b><small>שכר</small></div>
        <div><b>{totals?.days.size ?? 0}</b><small>ימי עבודה</small></div>
      </div>
      <div className="form">
        <label>
          כינוי / תפקיד (נראה רק לך)
          <input value={nick} onChange={(e) => setNick(e.target.value)} placeholder="למשל: אחראית משמרת" />
        </label>
      </div>
      <p className="muted small-text">יומן מפורט, תעריפים ואישורים — בשלבים הבאים.</p>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
    </Modal>
  );
}
