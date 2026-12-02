import { Check, Cloud, CloudCheck, Hourglass, LogOut, RefreshCw, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useData, useSync } from '../data/context';
import { startOver } from '../invite';
import { formatDate, toTimeStr } from '../domain/calc';
import { useDialogs } from './Dialogs';

const STATE_LABEL: Record<string, string> = {
  synced: 'מסונכרן',
  syncing: 'מסנכרן…',
  offline: 'אין אינטרנט — השינויים יסונכרנו כשהחיבור יחזור',
  error: 'שגיאת סנכרון',
};
const STATE_ICON: Record<string, LucideIcon> = { synced: Check, syncing: RefreshCw, offline: WifiOff, error: TriangleAlert };

function StateLine({ state }: { state: string }) {
  const Icon = STATE_ICON[state];
  if (!Icon) return null;
  return (
    <div className={`state-line ${state}`}>
      <Icon size={16} className={state === 'syncing' ? 'spin' : ''} /> {STATE_LABEL[state]}
    </div>
  );
}

export function SyncPanel() {
  const { sync, status } = useSync();
  const { service } = useData();
  const { toast, confirm } = useDialogs();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  if (!sync || status.state === 'disabled') {
    return <p className="muted small-text">הסנכרון לענן עדיין לא הוגדר. הנתונים נשמרים במכשיר זה בלבד.</p>;
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (status.state === 'signed-out' && mode === 'forgot') {
    const recover = () =>
      run(async () => {
        if (!username.trim() || !code.trim() || !password) throw new Error('יש למלא שם משתמש, קוד שחזור וסיסמה חדשה');
        await sync.recoverPassword(username, code, password);
        await sync.signIn(username, password);
        setCode('');
        setMode('in');
        toast('הסיסמה עודכנה ואתה מחובר. כדאי ליצור קוד שחזור חדש בפרופיל');
      });
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void recover();
        }}
      >
        <b>שכחתי סיסמה</b>
        <p className="muted small-text">
          <b>עובד בעסק?</b> אפשר לבקש מהמנהל לאפס לך סיסמה (בצוות → העובד → איפוס סיסמה).
          <br />
          <b>יש לך קוד שחזור?</b> הזן אותו כאן וקבע סיסמה חדשה.
        </p>
        <label>
          שם משתמש
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} dir="auto" value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          קוד שחזור
          <input autoCapitalize="characters" autoComplete="off" spellCheck={false} dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" />
        </label>
        <label>
          סיסמה חדשה
          <input type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? '…' : 'קביעת סיסמה חדשה'}</button>
        <button type="button" className="link-btn" onClick={() => setMode('in')}>חזרה להתחברות</button>
      </form>
    );
  }

  if (status.state === 'signed-out') {
    const submit = () =>
      run(async () => {
        if (!username.trim() || !password) throw new Error('יש למלא שם משתמש וסיסמה');
        if (mode === 'in') {
          await sync.signIn(username, password);
          toast('התחברת בהצלחה');
        } else {
          if (password.length < 6) throw new Error('הסיסמה חייבת להכיל לפחות 6 תווים');
          if (await sync.signUp(username, password)) {
            throw new Error('החשבון נוצר אך דורש אימות מייל — יש לכבות את "Confirm email" ב-Supabase');
          }
          toast('החשבון נוצר ואתה מחובר');
        }
      });
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="muted small-text">התחברות מאפשרת סנכרון בין הטלפון למחשב. הנתונים הקיימים במכשיר יועלו לחשבון.</p>
        <div className="segmented">
          <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>התחברות</button>
          <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>הרשמה</button>
        </div>
        <label>
          שם משתמש
          <input
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            dir="auto"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="בעברית או באנגלית, לדוגמה: דנה כהן"
          />
        </label>
        <label>
          סיסמה
          <input
            type="password"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? '…' : mode === 'in' ? 'התחברות' : 'יצירת חשבון'}</button>
        {mode === 'in' && <button type="button" className="link-btn" onClick={() => setMode('forgot')}>שכחתי סיסמה</button>}
      </form>
    );
  }

  const logout = async () => {
    const pendingNote = status.pending > 0 ? ` שים לב: ${status.pending} שינויים עדיין לא סונכרנו ויימחקו.` : '';
    const clear = await confirm({
      title: 'התנתקות',
      message: `למחוק גם את הנתונים מהמכשיר הזה? הנתונים נשמרים בחשבון ויחזרו בהתחברות הבאה.${pendingNote}`,
      confirmText: 'התנתק ומחק מהמכשיר',
      danger: true,
    });
    if (clear) {
      await run(() => sync.signOut(true));
      await startOver(service);
    }
  };

  return (
    <div className="sync-info">
      <div>
        מחובר כ־<b dir="ltr">{status.email}</b>
      </div>
      <StateLine state={status.state} />
      {status.error && <div className="muted small-text" dir="ltr">{status.error}</div>}
      {status.pending > 0 && <div className="muted small-text">{status.pending} שינויים ממתינים לסנכרון</div>}
      {status.lastSyncAt && (
        <div className="muted small-text">
          סנכרון אחרון: {formatDate(status.lastSyncAt)} {toTimeStr(status.lastSyncAt)}
        </div>
      )}
      <div className="export-buttons">
        <button className="btn" onClick={() => sync.sync()} disabled={status.state === 'syncing'}><RefreshCw size={16} /> סנכרן עכשיו</button>
        <button className="btn" onClick={logout}><LogOut size={16} /> התנתקות</button>
      </div>
    </div>
  );
}

/** Small cloud indicator for the header. */
export function SyncBadge({ onClick }: { onClick: () => void }) {
  const { status } = useSync();
  if (status.state === 'disabled') return null;
  const Icon: LucideIcon =
    status.state === 'signed-out' ? Cloud :
    status.state === 'syncing' ? RefreshCw :
    status.state === 'offline' ? WifiOff :
    status.state === 'error' ? TriangleAlert :
    status.pending > 0 ? Hourglass : CloudCheck;
  const title =
    status.state === 'signed-out' ? 'לא מחובר — לחץ להתחברות' : STATE_LABEL[status.state] ?? '';
  return (
    <button className="sync-badge" onClick={onClick} title={title} aria-label={title}>
      <Icon size={18} className={status.state === 'syncing' ? 'spin' : ''} />
    </button>
  );
}
