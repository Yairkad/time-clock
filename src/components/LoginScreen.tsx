import { Eye, EyeOff, KeyRound, LogIn, User, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useSync } from '../data/context';
import { useDialogs } from './Dialogs';

/**
 * Full-screen sign-in / sign-up (onboarding): soft background with the app's
 * clock mark faint on the left, a card with the fields.
 */
export function LoginScreen({ onBack, after }: { onBack: () => void; after?: React.ReactNode }) {
  const { sync, status } = useSync();
  const { toast } = useDialogs();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const signedIn = status.state !== 'signed-out' && status.state !== 'disabled';

  const submit = async () => {
    if (!sync) return toast('הסנכרון לענן לא מוגדר', 'error');
    if (!username.trim() || !password) return toast('יש למלא שם משתמש וסיסמה', 'error');
    setBusy(true);
    try {
      if (mode === 'in') {
        await sync.signIn(username, password);
        toast('התחברת');
      } else {
        if (await sync.signUp(username, password)) throw new Error('נדרש אישור מייל — יש לפנות למנהל המערכת');
        toast('החשבון נוצר ואתה מחובר');
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lg">
      <img className="lg-mark" src="logo-mark.svg" alt="" />
      <div className="lg-top">
        <img src="icon.svg" alt="" />
        <h1>שעון נוכחות</h1>
        <p>{mode === 'in' ? 'טוב לראות אותך שוב 👋' : 'נעים להכיר 👋'}</p>
      </div>

      <div className="lg-card">
        {signedIn ? (
          <div className="lg-done">{after ?? <p>מחובר ✓</p>}</div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="lg-seg" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>כניסה</button>
              <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>הרשמה</button>
            </div>
            <label className="lg-field">
              <User size={19} />
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="שם משתמש"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                dir="auto"
                aria-label="שם משתמש"
              />
            </label>
            <label className="lg-field">
              <KeyRound size={19} />
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'up' ? 'סיסמה (לפחות 6 תווים)' : 'סיסמה'}
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                dir="ltr"
                aria-label="סיסמה"
              />
              <button type="button" className="lg-eye" aria-label={show ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'} onClick={() => setShow((v) => !v)}>
                {show ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </label>
            <button className="lg-btn" disabled={busy}>
              {mode === 'in' ? <LogIn size={20} /> : <UserPlus size={20} />}
              {busy ? '…' : mode === 'in' ? 'כניסה' : 'יצירת חשבון'}
            </button>
            {mode === 'in' && <small className="lg-note">שכחת סיסמה? מנהל המערכת יכול לאפס אותה.</small>}
          </form>
        )}
      </div>

      {!signedIn && <p className="lg-foot">הנתונים מהחשבון ייטענו למכשיר הזה</p>}
      <button className="lg-back" onClick={onBack}>חזרה</button>
    </div>
  );
}
