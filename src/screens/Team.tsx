import { Avatar } from '../components/Avatar';
import { useDialogs } from '../components/Dialogs';
import { Group, Row } from '../components/SettingsList';
import { useData, useNow } from '../data/context';
import type { Member, TeamShift } from '../data/team';
import { formatHM, formatHMS, toTimeStr } from '../domain/calc';
import { memberName, SuspendedNote, useMonthTeam } from './Business';
import { TeamMember } from './TeamMember';
import { APK_URL, inviteLink } from '../invite';

/** Business manager: employees list; "team/<id>" opens one employee. */
export function Team({ path, go }: { path: string; go: (p: string) => void }) {
  const memberId = path.split('/')[1];
  if (memberId) return <TeamMember userId={memberId} onBack={() => go('team')} />;
  return <Employees go={go} />;
}

export async function shareInvite(name: string, code: string, toast: (m: string) => void) {
  const text = `הזמנה להצטרף ל"${name}" באפליקציית שעון נוכחות.\nהצטרפות בלחיצה: ${inviteLink(code)}\nקוד הצטרפות: ${code}\nאפליקציה לאנדרואיד: ${APK_URL}\n(באפליקציה: הגדרות ← עסקים וצוות ← הצטרפות לעסק בקוד)`;
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast('ההזמנה הועתקה');
    }
  } catch {
    /* cancelled */
  }
}

function Employees({ go }: { go: (p: string) => void }) {
  const { service } = useData();
  const { toast } = useDialogs();
  const b = service.settings().business;
  const { data, loading, error } = useMonthTeam();
  const live = new Map<string, TeamShift>();
  for (const s of data.shifts) if (s.end === null) live.set(s.user_id, s);
  const now = useNow(1000, live.size > 0);
  if (!b) return <div className="empty">אין לך עסק.</div>;
  if (b.suspended) return <div className="settings2"><h2>עובדים</h2><SuspendedNote /></div>;

  const monthMs = (uid: string) =>
    data.shifts.filter((s) => s.user_id === uid).reduce((a, s) => a + Math.max(0, (s.end ?? now) - s.start - (s.breakMin ?? 0) * 60_000), 0);
  const active = data.members.filter((m) => m.status === 'active');
  const left = data.members.filter((m) => m.status === 'left');
  const row = (m: Member) => {
    const s = live.get(m.user_id);
    return (
      <Row
        key={m.user_id}
        lead={<span className={s ? '' : 'avatar-off'}><Avatar name={memberName(m)} size={34} /></span>}
        title={memberName(m)}
        sub={[m.nickname, s ? `בעבודה מ־${toTimeStr(s.start)}` : `החודש ${formatHM(monthMs(m.user_id))}`].filter(Boolean).join(' · ')}
        right={s ? <span className="live-num">{formatHMS(now - s.start)}</span> : undefined}
        onClick={() => go(`team/${m.user_id}`)}
      />
    );
  };

  return (
    <div className="settings2 biz">
      <div className="page-head">
        <h2>עובדים · {active.length}</h2>
        <button className="btn small-btn primary" onClick={() => void shareInvite(b.name, b.code, toast)}>הזמנת עובד</button>
      </div>
      {error && !data.members.length && <p className="warn">{error}</p>}
      {loading && <p className="muted center">טוען…</p>}
      {!loading && active.length === 0 && (
        <p className="muted center">
          עדיין אין עובדים. שלח להם את קוד ההצטרפות <b dir="ltr">{b.code}</b>.
        </p>
      )}
      {active.length > 0 && <Group>{active.map(row)}</Group>}
      {left.length > 0 && <Group title="עזבו">{left.map(row)}</Group>}
    </div>
  );
}
