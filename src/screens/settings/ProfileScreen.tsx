import { clearScreenCache } from '../../data/useCached';
import { Cloud, KeyRound, LogOut, RefreshCw, User } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { SyncPanel } from '../../components/SyncPanel';
import { useData, useSync } from '../../data/context';
import { formatDate, toTimeStr } from '../../domain/calc';

export function ProfileScreen({ onBack }: { onBack: () => void }) {
  const { service } = useData();
  const { sync, status } = useSync();
  const { confirm, toast } = useDialogs();
  const [editName, setEditName] = useState(false);
  const [changePw, setChangePw] = useState(false);
  const s = service.settings();
  const name = s.profileName || s.defaultEmployeeName;
  const signedIn = !!sync && status.state !== 'signed-out' && status.state !== 'disabled';

  const syncSub =
    status.state === 'synced' && status.lastSyncAt
      ? `מסונכרן · ${formatDate(status.lastSyncAt)} ${toTimeStr(status.lastSyncAt)}`
      : status.state === 'offline' ? 'אין אינטרנט — יסונכרן כשהחיבור יחזור'
      : status.state === 'error' ? 'שגיאת סנכרון — לחץ לנסות שוב'
      : 'מסנכרן…';

  const logout = async () => {
    const pendingNote = status.pending > 0 ? ` ${status.pending} שינויים עדיין לא סונכרנו ויימחקו.` : '';
    const ok = await confirm({
      title: 'התנתקות',
      message: `הנתונים שמורים בחשבון ויחזרו בהתחברות הבאה. הנתונים יימחקו מהמכשיר הזה.${pendingNote}`,
      confirmText: 'התנתקות',
      danger: true,
    });
    if (!ok || !sync) return;
    await sync.signOut(true);
    clearScreenCache();
    localStorage.removeItem('tc-mode');
    toast('התנתקת');
  };

  return (
    <div className="settings2">
      <SubHeader onBack={onBack} />
      <div className="profile-hero">
        <Avatar name={name || '?'} size={84} />
        <b>{name || 'ללא שם'}</b>
        <small className="muted" dir="ltr">{signedIn ? status.email : 'לא מחובר'}</small>
      </div>

      <Group title="פרטים">
        <Row icon={User} title="שם מלא" sub={name ? `${name} · מופיע בדוחות` : 'מופיע בדוחות'} onClick={() => setEditName(true)} />
      </Group>

      {signedIn ? (
        <>
          <Group title="חשבון">
            <Row
              icon={status.state === 'syncing' ? RefreshCw : Cloud}
              color={status.state === 'error' ? '#dc2626' : '#16a34a'}
              title="סנכרון"
              sub={status.pending > 0 ? `${syncSub} · ${status.pending} ממתינים` : syncSub}
              onClick={() => sync!.sync()}
              chevron={false}
            />
            <Row icon={KeyRound} color="#6366f1" title="שינוי סיסמה" onClick={() => setChangePw(true)} />
          </Group>
          <Group>
            <Row icon={LogOut} color="#dc2626" title="התנתקות" danger onClick={logout} chevron={false} />
          </Group>
        </>
      ) : (
        <Group title="חשבון וסנכרון">
          <div className="sgroup-pad">
            <SyncPanel />
          </div>
        </Group>
      )}

      {editName && <NameDialog onClose={() => setEditName(false)} />}
      {changePw && <PasswordDialog onClose={() => setChangePw(false)} />}
    </div>
  );
}

function NameDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const s = service.settings();
  const [v, setV] = useState(s.profileName || s.defaultEmployeeName);
  const save = async () => {
    await service.updateSettings({ profileName: v.trim() });
    onClose();
  };
  return (
    <Modal title="שם מלא" onClose={onClose}>
      <div className="form">
        <label>
          השם יופיע כ"עובד" בדוחות
          <input value={v} onChange={(e) => setV(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const { sync } = useSync();
  const { toast } = useDialogs();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (next !== again) return toast('הסיסמאות החדשות אינן זהות', 'error');
    setBusy(true);
    try {
      await sync!.changePassword(cur, next);
      toast('הסיסמה עודכנה');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="שינוי סיסמה" onClose={onClose}>
      <div className="form">
        <label>
          סיסמה נוכחית
          <input type="password" dir="ltr" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        </label>
        <label>
          סיסמה חדשה
          <input type="password" dir="ltr" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <label>
          אימות סיסמה חדשה
          <input type="password" dir="ltr" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !cur || !next} onClick={save}>{busy ? '…' : 'שמירה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
