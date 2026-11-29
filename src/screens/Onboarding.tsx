import { ArrowLeft, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDialogs } from '../components/Dialogs';
import { SyncPanel } from '../components/SyncPanel';
import { useData, useSync } from '../data/context';
import { EMPLOYER_COLORS } from '../data/service';

type Step = 'welcome' | 'name' | 'employer' | 'sync' | 'login';

/** First-run flow: name → first employer → optional account. "Login" path restores an existing account. */
export function Onboarding() {
  const { service } = useData();
  const { status } = useSync();
  const { toast } = useDialogs();
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState(service.settings().profileName);
  const [empName, setEmpName] = useState('');
  const [rate, setRate] = useState('');
  const [color, setColor] = useState(EMPLOYER_COLORS[0]);
  const cloud = status.state !== 'disabled';
  const signedIn = cloud && status.state !== 'signed-out';
  const hasEmployers = service.employers().length > 0;

  const finish = () => service.updateSettings({ onboarded: true });
  const fileRef = useRef<HTMLInputElement>(null);

  const restore = async (file: File) => {
    try {
      await service.importBackup(JSON.parse(await file.text()));
      await finish();
      toast('הנתונים שוחזרו');
    } catch (e) {
      toast(e instanceof SyntaxError ? 'הקובץ אינו JSON תקין' : (e as Error).message, 'error');
    }
  };

  // Signing in to an existing account that already has employers completes onboarding.
  useEffect(() => {
    if (step === 'login' && signedIn && hasEmployers) void finish();
  }, [step, signedIn, hasEmployers]);

  const saveName = async () => {
    await service.updateSettings({ profileName: name.trim() });
    setStep('employer');
  };

  const saveEmployer = async () => {
    const r = Number(rate);
    if (!empName.trim()) return toast('יש להזין שם מעסיק', 'error');
    if (!rate || !(r >= 0)) return toast('יש להזין תעריף שעתי', 'error');
    await service.addEmployer({ name: empName, rate: r, color });
    if (cloud && !signedIn) setStep('sync');
    else await finish();
  };

  const dots = (i: number) => (
    <div className="ob-dots">
      {[0, 1, 2].map((k) => (
        <span key={k} className={k === i ? 'on' : ''} />
      ))}
    </div>
  );

  return (
    <div className="onboarding">
      {step === 'welcome' && (
        <div className="ob-step ob-welcome">
          <img src="icon.svg" alt="" className="ob-logo" />
          <h1>שעון נוכחות</h1>
          <p className="muted">רישום שעות עבודה פשוט, לכמה מעסיקים, עם חישוב שכר ודוחות.</p>
          <button className="btn primary wide" onClick={() => setStep('name')}>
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

      {step === 'name' && (
        <div className="ob-step">
          {dots(0)}
          <h2>איך קוראים לך?</h2>
          <p className="muted">השם יופיע כ"עובד" בדוחות שתפיק.</p>
          <input className="ob-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="שם מלא" autoFocus />
          <button className="btn primary wide" onClick={saveName}>המשך</button>
          <button className="link" onClick={() => setStep('employer')}>דילוג</button>
        </div>
      )}

      {step === 'employer' && (
        <div className="ob-step">
          {dots(1)}
          <h2>איפה אתה עובד?</h2>
          <p className="muted">אפשר להוסיף עוד מעסיקים בהמשך, בהגדרות.</p>
          <div className="form">
            <label>
              שם המעסיק / העסק
              <input value={empName} onChange={(e) => setEmpName(e.target.value)} autoFocus />
            </label>
            <label>
              תעריף שעתי (₪)
              <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
            </label>
            <div>
              <div className="field-label">צבע</div>
              <div className="swatches">
                {EMPLOYER_COLORS.slice(0, 6).map((c) => (
                  <button key={c} className={`swatch-btn ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setColor(c)}>
                    {c === color && <Check size={16} color="#fff" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <button className="btn primary wide" onClick={saveEmployer}>המשך</button>
          <button className="link" onClick={() => (cloud && !signedIn ? setStep('sync') : void finish())}>
            דילוג (למשל, מנהל שלא רושם שעות לעצמו)
          </button>
        </div>
      )}

      {step === 'sync' && (
        <div className="ob-step">
          {dots(2)}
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
          <div className="card">
            <SyncPanel />
          </div>
          {signedIn && !hasEmployers && <p className="muted">מחובר — אין עדיין מעסיקים בחשבון.</p>}
          {signedIn && !hasEmployers ? (
            <button className="btn primary wide" onClick={() => setStep('name')}>המשך להגדרה</button>
          ) : (
            <button className="link" onClick={() => setStep('welcome')}>חזרה</button>
          )}
        </div>
      )}
    </div>
  );
}
