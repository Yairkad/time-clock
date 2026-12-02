import { ArrowLeft, Briefcase, Building2, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDialogs } from '../components/Dialogs';
import { SyncPanel } from '../components/SyncPanel';
import { useData, useSync, useTeam } from '../data/context';
import { extractCode, peekInviteCode, takeInviteCode } from '../invite';
import { CodeInput } from '../components/CodeInput';
import { suggestUsername } from '../data/username';

type Role = 'self' | 'employee' | 'manager';
type Step = 'welcome' | 'role' | 'name' | 'account' | 'rate' | 'join' | 'business' | 'sync' | 'login';

/**
 * First-run flow by how the app will be used:
 * - self: name → (optional) rate → "העבודה שלי" is created → optional account
 * - employee: name → account → join code (the employer comes from the business)
 * - manager: name → account → business (request, or open directly for the admin)
 */
export function Onboarding() {
  const { service } = useData();
  const { status, sync } = useSync();
  const team = useTeam();
  const { toast } = useDialogs();
  const [step, setStep] = useState<Step>(() => {
    // "I already have an account" on the landing page.
    if (localStorage.getItem('tc-start-login')) {
      localStorage.removeItem('tc-start-login');
      return 'login';
    }
    return 'welcome';
  });
  const [role, setRole] = useState<Role>('self');
  const [name, setName] = useState(service.settings().profileName);
  const [rate, setRate] = useState('');
  const [code, setCode] = useState(peekInviteCode);
  // The app was opened from an invite link (timeclock://join/<code>) during onboarding.
  useEffect(() => {
    const onInvite = () => {
      const c = peekInviteCode();
      if (c) setCode(c);
    };
    window.addEventListener('tc-invite', onInvite);
    return () => window.removeEventListener('tc-invite', onInvite);
  }, []);
  const [bizName, setBizName] = useState('');
  const [username, setUsername] = useState(() => suggestUsername(service.settings().profileName));
  const [userEdited, setUserEdited] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cloud = status.state !== 'disabled';
  const signedIn = cloud && status.state !== 'signed-out';
  const hasEmployers = service.employers().length > 0;

  const finish = () => service.updateSettings({ onboarded: true, role });

  // Signing in to an existing account that already has data completes onboarding.
  useEffect(() => {
    if (step !== 'login' || !signedIn) return;
    if (hasEmployers || service.settings().business) {
      void service.updateSettings({ onboarded: true });
      return;
    }
    // The system admin has nothing to set up.
    void team
      ?.isAdmin()
      .then((a) => {
        if (a) void service.updateSettings({ onboarded: true, isAdmin: true });
      })
      .catch(() => {});
  }, [step, signedIn, hasEmployers, service, team]);

  // After creating the account in the employee/manager paths, continue automatically.
  useEffect(() => {
    if (step === 'account' && signedIn) setStep(role === 'employee' ? 'join' : 'business');
  }, [step, signedIn, role]);

  const restore = async (file: File) => {
    try {
      await service.importBackup(JSON.parse(await file.text()));
      await service.updateSettings({ onboarded: true });
      toast('הנתונים שוחזרו');
    } catch (e) {
      toast(e instanceof SyntaxError ? 'הקובץ אינו JSON תקין' : (e as Error).message, 'error');
    }
  };

  const pickRole = (r: Role) => {
    setRole(r);
    setStep('name');
  };

  const onName = (v: string) => {
    setName(v);
    if (!userEdited) setUsername(suggestUsername(v));
  };

  const saveName = async () => {
    if (role !== 'self' && !name.trim()) return toast('יש להזין שם — הוא יוצג למעסיק / לעובדים', 'error');
    if (role === 'self') {
      await service.updateSettings({ profileName: name.trim() });
      return setStep('rate');
    }
    if (!cloud || !sync) return toast('הסנכרון לענן לא מוגדר — לא ניתן להתחבר', 'error');
    if (signedIn) {
      await service.updateSettings({ profileName: name.trim() });
      return setStep(role === 'employee' ? 'join' : 'business');
    }
    if (!username.trim()) return toast('יש לבחור שם משתמש', 'error');
    if (password.length < 6) return toast('הסיסמה חייבת להכיל לפחות 6 תווים', 'error');
    await run(async () => {
      await service.updateSettings({ profileName: name.trim() });
      if (await sync.signUp(username, password)) throw new Error('נדרש אישור מייל — יש לפנות למנהל המערכת');
      toast('החשבון נוצר');
      // The effect on `signedIn` continues to the next step.
      setStep('account');
    });
  };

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

  const saveSelf = () =>
    run(async () => {
      const r = rate ? Number(rate) : 0;
      if (!(r >= 0)) throw new Error('תעריף לא תקין');
      const e = await service.addEmployer({ name: 'העבודה שלי', rate: r });
      await service.updateSettings({ activeEmployerId: e.id });
      if (cloud && !signedIn) setStep('sync');
      else await finish();
    });

  const join = () =>
    run(async () => {
      if (!team) throw new Error('הסנכרון לענן לא מוגדר');
      const c = extractCode(code);
      if (!c) throw new Error('יש להזין את קוד ההצטרפות המלא (3 תווים ו־4 ספרות)');
      const b = await team.joinBusiness(c, name.trim());
      const r = rate ? Number(rate) : 0;
      const e = service.employers().find((x) => x.businessId === b.id) ?? (await service.addEmployer({ name: b.name, rate: r, businessId: b.id }));
      await service.updateSettings({ activeEmployerId: e.id });
      toast(`הצטרפת ל"${b.name}"`);
      takeInviteCode();
      await finish();
    });

  const openBusiness = () =>
    run(async () => {
      if (!team) throw new Error('הסנכרון לענן לא מוגדר');
      if (!bizName.trim()) throw new Error('יש להזין שם עסק');
      if (await team.isAdmin()) {
        const b = await team.createBusiness(bizName);
        await service.updateSettings({ business: { id: b.id, name: b.name, code: b.join_code } });
        toast('העסק נפתח');
      } else {
        await team.requestBusiness(bizName, name.trim());
        toast('הבקשה לפתיחת העסק נשלחה לאישור');
      }
      await finish();
    });

  // Employee / manager: name + account on one screen, then the code or the business.
  const withAccount = role !== 'self' && cloud && !signedIn;
  const total = 2;
  const index: Partial<Record<Step, number>> = { name: 0, rate: 1, account: 0, sync: 1, join: 1, business: 1 };
  const dots = (
    <div className="ob-dots">
      {Array.from({ length: total }, (_, k) => (
        <span key={k} className={k === (index[step] ?? 0) ? 'on' : ''} />
      ))}
    </div>
  );

  return (
    <div className="onboarding">
      {step === 'welcome' && (
        <div className="ob-step ob-welcome">
          <img src="icon.svg" alt="" className="ob-logo" />
          <h1>שעון נוכחות</h1>
          <p className="muted">רישום שעות עבודה פשוט, חישוב שכר ודוחות — לעובדים ולמנהלים.</p>
          {code && <p className="managed-note">קיבלת הזמנה להצטרף לעסק (קוד <b dir="ltr">{code}</b>).</p>}
          <button className="btn primary wide" onClick={() => (code ? pickRole('employee') : setStep('role'))}>
            בואו נתחיל <ArrowLeft size={18} />
          </button>
          {cloud && (
            <button className="btn wide ghost" onClick={() => setStep('login')}>
              יש לי כבר חשבון — התחברות
            </button>
          )}
          <button className="link" onClick={() => fileRef.current?.click()}>שחזור מקובץ גיבוי</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void restore(f);
            }}
          />
        </div>
      )}

      {step === 'role' && (
        <div className="ob-step">
          <h2>איך תשתמש באפליקציה?</h2>
          <p className="muted">אפשר להוסיף עוד אפשרויות בהמשך, בהגדרות.</p>
          <button className="role-card" onClick={() => pickRole('self')}>
            <span className="role-icon"><User size={22} /></span>
            <span><b>רושם שעות לעצמי</b><small>עצמאי, פרילנסר, או סתם מעקב אישי</small></span>
          </button>
          {cloud && (
            <button className="role-card" onClick={() => pickRole('employee')}>
              <span className="role-icon"><Briefcase size={22} /></span>
              <span><b>עובד בעסק</b><small>קיבלתי קוד הצטרפות מהמעסיק</small></span>
            </button>
          )}
          {cloud && (
            <button className="role-card" onClick={() => pickRole('manager')}>
              <span className="role-icon"><Building2 size={22} /></span>
              <span><b>מנהל עסק</b><small>רוצה לראות ולנהל את השעות של העובדים</small></span>
            </button>
          )}
          <button className="link" onClick={() => setStep('welcome')}>חזרה</button>
        </div>
      )}

      {step === 'name' && (
        <div className="ob-step">
          {dots}
          <h2>איך קוראים לך?</h2>
          <p className="muted">
            {role === 'self' ? 'השם יופיע בדוחות שתפיק.' : role === 'employee' ? 'השם יוצג למעסיק שלך.' : 'השם יוצג לעובדים שלך.'}
          </p>
          <input className="ob-input" value={name} onChange={(e) => onName(e.target.value)} placeholder="שם מלא" autoFocus />
          {withAccount && (
            <>
              <p className="muted small-text ob-account-note">ועוד שני פרטים להתחברות (כדי שתוכל להיכנס גם ממכשיר אחר):</p>
              <label className="ob-field">
                שם משתמש
                <input className="ob-input" dir="auto" autoCapitalize="none" spellCheck={false} autoComplete="username" value={username} onChange={(e) => { setUsername(e.target.value); setUserEdited(true); }} placeholder="בעברית או באנגלית" />
                <small className="muted">נוצר מהשם — אפשר לשנות. צריך להיות ייחודי.</small>
              </label>
              <label className="ob-field">
                סיסמה
                <input className="ob-input" type="password" dir="ltr" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="לפחות 6 תווים" />
              </label>
            </>
          )}
          <button className="btn primary wide" disabled={busy} onClick={saveName}>{busy ? '…' : withAccount ? 'יצירת חשבון והמשך' : 'המשך'}</button>
          {withAccount && <button className="link" onClick={() => setStep('login')}>יש לי כבר חשבון — התחברות</button>}
          <button className="link" onClick={() => setStep('role')}>חזרה</button>
        </div>
      )}

      {step === 'rate' && (
        <div className="ob-step">
          {dots}
          <h2>כמה אתה מרוויח לשעה?</h2>
          <p className="muted">אופציונלי — לחישוב שכר. אפשר לשנות בכל זמן, וגם להוסיף עבודות נוספות בהגדרות.</p>
          <input className="ob-input" type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="₪ לשעה (לא חובה)" />
          <button className="btn primary wide" disabled={busy} onClick={saveSelf}>המשך</button>
        </div>
      )}

      {step === 'account' && (
        <div className="ob-step">
          {dots}
          <h2>{role === 'employee' ? 'חשבון לסנכרון עם המעסיק' : 'חשבון מנהל'}</h2>
          <p className="muted">
            {role === 'employee' ? 'החשבון מחבר אותך לעסק, כך שהמעסיק יראה את השעות שתרשום.' : 'החשבון מאפשר לראות את העובדים מכל מכשיר.'}
          </p>
          <div className="card"><SyncPanel /></div>
          <button className="link" onClick={() => setStep('name')}>חזרה</button>
        </div>
      )}

      {step === 'join' && (
        <div className="ob-step">
          {dots}
          <h2>קוד הצטרפות</h2>
          <p className="muted">הזן את הקוד שקיבלת מהמעסיק. המעסיק יראה רק את השעות שתרשום אצלו.</p>
          <CodeInput value={code} onChange={setCode} autoFocus={!code} />
          <input className="ob-input" type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="תעריף לשעה (אם המעסיק לא קבע)" />
          <button className="btn primary wide" disabled={busy} onClick={join}>{busy ? '…' : 'הצטרפות'}</button>
        </div>
      )}

      {step === 'business' && (
        <div className="ob-step">
          {dots}
          <h2>שם העסק</h2>
          <p className="muted">פתיחת עסק מאושרת ע״י מנהל המערכת. לאחר האישור תקבל קוד הצטרפות לשלוח לעובדים.</p>
          <input className="ob-input" value={bizName} onChange={(e) => setBizName(e.target.value)} placeholder="למשל: קפה הפינה" autoFocus />
          <button className="btn primary wide" disabled={busy} onClick={openBusiness}>{busy ? '…' : 'המשך'}</button>
        </div>
      )}

      {step === 'sync' && (
        <div className="ob-step">
          {dots}
          <h2>לסנכרן בין מכשירים?</h2>
          <p className="muted">חשבון מאפשר לראות את אותן שעות בטלפון ובמחשב, ומגבה אותן בענן. אפשר גם אחר כך, בהגדרות.</p>
          <div className="card">{signedIn ? <p>מחובר ✓</p> : <SyncPanel />}</div>
          <button className={`btn wide ${signedIn ? 'primary' : 'ghost'}`} onClick={finish}>
            {signedIn ? 'סיום' : 'אחר כך'}
          </button>
        </div>
      )}

      {step === 'login' && (
        <div className="ob-step">
          <h2>התחברות</h2>
          <p className="muted">הנתונים מהחשבון ייטענו למכשיר הזה.</p>
          <div className="card"><SyncPanel /></div>
          {signedIn && !hasEmployers && !service.settings().business ? (
            <>
              <p className="muted">מחובר — עוד אין נתונים בחשבון.</p>
              <button className="btn primary wide" onClick={() => setStep('role')}>המשך להגדרה</button>
            </>
          ) : (
            <button className="link" onClick={() => setStep('welcome')}>חזרה</button>
          )}
        </div>
      )}
    </div>
  );
}
