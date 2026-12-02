import { Clock3, Copy, Megaphone, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../components/Avatar';
import { AnnouncementsDialog, BusinessPayDialog } from './settings/SettingsHome';
import { useDialogs } from '../components/Dialogs';
import { Group, Row } from '../components/SettingsList';
import { useData, useNow, useTeam } from '../data/context';
import type { Member, TeamShift } from '../data/team';
import { formatHM, formatHMS, toTimeStr } from '../domain/calc';
import { memberName, SuspendedNote, useMonthTeam } from './Business';
import { TeamMember } from './TeamMember';
import { inviteLink } from '../invite';

/** Business manager: employees list; "team/<id>" opens one employee. */
export function Team({ path, go }: { path: string; go: (p: string) => void }) {
  const memberId = path.split('/')[1];
  if (memberId) return <TeamMember userId={memberId} onBack={() => go('team')} />;
  return <Employees go={go} />;
}

export async function shareInvite(name: string, code: string, toast: (m: string) => void) {
  const text = `הזמנה להצטרף ל"${name}" באפליקציית שעון נוכחות.\nהתקנה והצטרפות בלחיצה: ${inviteLink(code)}\n\nקוד ההצטרפות:\n${code}`;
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
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [dialog, setDialog] = useState<'ann' | 'pay' | null>(null);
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
  const copyCode = () => void navigator.clipboard?.writeText(b.code).then(() => toast('הקוד הועתק'));
  const newCode = async () => {
    if (!team) return;
    const ok = await confirm({
      title: 'יצירת קוד הצטרפות חדש',
      message: `הקוד ${b.code} יפסיק לעבוד מיד. עובדים שכבר הצטרפו נשארים — רק מצטרפים חדשים יצטרכו את הקוד החדש.`,
      confirmText: 'יצירת קוד חדש',
    });
    if (!ok) return;
    try {
      const code = await team.regenerateCode(b.id);
      await service.updateSettings({ business: { ...b, code } });
      toast(`הקוד החדש: ${code}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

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
      </div>

      <div className="card invite-card">
        <b>צירוף עובדים</b>
        <div className="invite-code-row">
          <span className="muted small-text">קוד ההצטרפות של העסק</span>
          <button className="invite-code" dir="ltr" onClick={copyCode} aria-label="העתקת הקוד">{b.code}</button>
          <button className="icon-btn" aria-label="העתקה" onClick={copyCode}><Copy size={18} /></button>
        </div>
        <div className="invite-actions">
          <button className="btn primary" onClick={() => void shareInvite(b.name, b.code, toast)}><Send size={17} /> הזמנת עובד בווצאפ</button>
          <button className="btn" onClick={newCode}><RefreshCw size={16} /> קוד חדש</button>
        </div>
      </div>

      <div className="tool-buttons">
        <button className="btn" onClick={() => setDialog('ann')}><Megaphone size={17} /> הודעה לצוות</button>
        <button className="btn" onClick={() => setDialog('pay')}><Clock3 size={17} /> נוספות ושבת</button>
      </div>
      {dialog === 'ann' && <AnnouncementsDialog businessId={b.id} onClose={() => setDialog(null)} />}
      {dialog === 'pay' && <BusinessPayDialog onClose={() => setDialog(null)} />}
      {error && !data.members.length && <p className="warn">{error}</p>}
      {loading && <p className="muted center">טוען…</p>}
      {!loading && active.length === 0 && (
        <p className="muted center">
          עדיין אין עובדים. לוחצים "הזמנת עובד בווצאפ" ושולחים להם את ההזמנה.
        </p>
      )}
      {active.length > 0 && <Group>{active.map(row)}</Group>}
      {left.length > 0 && <Group title="עזבו">{left.map(row)}</Group>}
    </div>
  );
}
