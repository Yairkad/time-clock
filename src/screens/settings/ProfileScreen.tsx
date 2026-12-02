import { clearScreenCache } from '../../data/useCached';
import { Cloud, KeyRound, Landmark, LifeBuoy, LogOut, RefreshCw, User } from 'lucide-react';
import type { BankDetails } from '../../domain/types';
import { SwitchRow } from './EmployerScreen';
import { useEffect, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { SyncPanel } from '../../components/SyncPanel';
import { useData, useSync } from '../../data/context';
import { startOver } from '../../invite';
import { bankLine, formatDate, toTimeStr } from '../../domain/calc';

export function ProfileScreen({ onBack }: { onBack: () => void }) {
  const { service } = useData();
  const { sync, status } = useSync();
  const { confirm, toast } = useDialogs();
  const [editName, setEditName] = useState(false);
  const [changePw, setChangePw] = useState(false);
  const [editBank, setEditBank] = useState(false);
  const [recovery, setRecovery] = useState(false);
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
    toast('התנתקת');
    await startOver(service);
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
        <Row
          icon={Landmark}
          title="פרטי חשבון להעברה"
          sub={bankLine(s.bank) ? `${bankLine(s.bank)}${s.shareBank ? ' · משותף עם המעסיקים' : ''}` : 'יופיעו בדוחות ששולחים למעסיק'}
          onClick={() => setEditBank(true)}
        />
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
            <Row icon={LifeBuoy} color="#0d9488" title="קוד שחזור סיסמה" sub="למקרה שתשכח את הסיסמה" onClick={() => setRecovery(true)} />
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
      {editBank && <BankDialog onClose={() => setEditBank(false)} />}
      {changePw && <PasswordDialog onClose={() => setChangePw(false)} />}
      {recovery && <RecoveryCodeDialog onClose={() => setRecovery(false)} />}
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

/** Creates a recovery code and shows it once. */
function RecoveryCodeDialog({ onClose }: { onClose: () => void }) {
  const { sync } = useSync();
  const { toast } = useDialogs();
  const [since, setSince] = useState<number | null | undefined>(undefined);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void sync?.recoveryCodeDate().then(setSince, (e) => {
      setSince(null);
      toast((e as Error).message, 'error');
    });
  }, [sync]);
  const create = async () => {
    setBusy(true);
    try {
      setCode(await sync!.newRecoveryCode());
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="קוד שחזור סיסמה" onClose={onClose}>
      {code ? (
        <div className="form">
          <p>שמור את הקוד במקום בטוח (צילום מסך, פתק, מנהל סיסמאות). הוא יוצג רק עכשיו.</p>
          <div className="recovery-code" dir="ltr">{code}</div>
          <p className="muted small-text">אם תשכח את הסיסמה: במסך ההתחברות → "שכחתי סיסמה" → שם המשתמש + הקוד. אחרי שימוש הקוד מתבטל וצריך ליצור חדש.</p>
        </div>
      ) : (
        <div className="form">
          <p>
            הקוד מאפשר לקבוע סיסמה חדשה בלי מנהל.
            {since === undefined ? ' …' : since ? ` כבר יש לך קוד (נוצר ב־${formatDate(since)}). יצירת קוד חדש תבטל את הקודם.` : ' עדיין אין לך קוד.'}
          </p>
        </div>
      )}
      <div className="actions">
        {code ? (
          <>
            <button className="btn primary" onClick={() => void navigator.clipboard?.writeText(code).then(() => toast('הועתק'))}>העתקה</button>
            <button className="btn" onClick={onClose}>שמרתי</button>
          </>
        ) : (
          <>
            <button className="btn primary" disabled={busy || since === undefined} onClick={create}>{busy ? '…' : since ? 'יצירת קוד חדש' : 'יצירת קוד'}</button>
            <button className="btn" onClick={onClose}>ביטול</button>
          </>
        )}
      </div>
    </Modal>
  );
}

function BankDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const { toast } = useDialogs();
  const s = service.settings();
  const managed = service.employers().some((e) => e.businessId);
  const [b, setB] = useState<BankDetails>(s.bank ?? { holder: s.profileName });
  const [share, setShare] = useState(s.shareBank ?? managed);
  const set = (k: keyof BankDetails) => (e: React.ChangeEvent<HTMLInputElement>) => setB({ ...b, [k]: e.target.value });
  const save = async () => {
    const clean: BankDetails = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v));
    const empty = !clean.account && !clean.bank && !clean.branch;
    await service.updateSettings({ bank: empty ? null : clean, shareBank: !empty && share });
    toast(empty ? 'פרטי החשבון נמחקו' : 'נשמר');
    onClose();
  };
  return (
    <Modal title="פרטי חשבון להעברה" onClose={onClose}>
      <div className="form">
        <label>
          שם בעל החשבון
          <input value={b.holder ?? ''} onChange={set('holder')} />
        </label>
        <div className="row2">
          <label>
            בנק (מספר או שם)
            <input value={b.bank ?? ''} onChange={set('bank')} placeholder="למשל: 12" />
          </label>
          <label>
            סניף
            <input inputMode="numeric" value={b.branch ?? ''} onChange={set('branch')} />
          </label>
        </div>
        <label>
          מספר חשבון
          <input inputMode="numeric" dir="ltr" value={b.account ?? ''} onChange={set('account')} />
        </label>
        {managed && (
          <SwitchRow
            title="לשתף עם המעסיקים שלי"
            sub="המנהל יראה את הפרטים בדוח השכר שהוא מפיק"
            checked={share}
            onChange={setShare}
          />
        )}
        <span className="muted small-text">הפרטים יודפסו בדוחות שתפיק כשהשכר כלול בדוח. כדי למחוק — לרוקן את השדות ולשמור.</span>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
