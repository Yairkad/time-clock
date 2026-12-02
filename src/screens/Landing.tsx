import { BarChart3, Briefcase, Building2, Check, Clock, Copy, User, Download, MonitorDown, Share, SquarePlus, Users, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { appInviteLink, peekInviteCode } from '../invite';

/** The APK is published next to the web app (see .github/workflows/android.yml). */
const APK_HREF = './time-clock.apk';
const SEEN_KEY = 'tc-landing-seen';

type Device = 'android' | 'ios' | 'desktop';
function detect(): Device {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  // iPadOS reports itself as a Mac with touch.
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'desktop';
}

/** Running as an installed app (home-screen PWA). */
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export const landingSeen = () => localStorage.getItem(SEEN_KEY) === '1';

// The browser's install prompt fires once, early: keep it for the desktop button.
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallPrompt;
  listeners.forEach((l) => l());
});

const FEATURES = [
  { Icon: Clock, title: 'שעון בלחיצה', text: 'התחלה וסיום מהאפליקציה או מהווידג׳ט' },
  { Icon: Wallet, title: 'שכר מחושב', text: 'כולל תעריפים, הפסקות, שעות נוספות ושבת' },
  { Icon: BarChart3, title: 'דוחות', text: 'PDF ו־Excel בלחיצה, שליחה במייל או בוואטסאפ' },
  { Icon: Users, title: 'ניהול צוות', text: 'מי בעבודה, אישורים וסידור עבודה למנהלים' },
];

type Audience = 'self' | 'employee' | 'manager';

const AUDIENCES: { id: Audience; Icon: typeof Clock; label: string; lead: string; points: string[] }[] = [
  {
    id: 'self',
    Icon: User,
    label: 'רושם לעצמי',
    lead: 'עצמאים, פרילנסרים ומי שעובד בכמה מקומות',
    points: [
      'התחלה וסיום בלחיצה — גם מהווידג׳ט במסך הבית',
      'כמה מעסיקים, כל אחד בצבע ובתעריף משלו',
      'הפסקות, שעות נוספות (125% / 150%) ותוספת שבת',
      'צפי שכר לסוף החודש ותזכורת כששוכחים לסיים',
      'דוח PDF או Excel ושליחה למעסיק במייל או בוואטסאפ',
      'סנכרון בין הטלפון למחשב וגיבוי בענן',
    ],
  },
  {
    id: 'employee',
    Icon: Briefcase,
    label: 'עובד בעסק',
    lead: 'קיבלת קוד או קישור מהמעסיק',
    points: [
      'הצטרפות לעסק בקוד או בלחיצה על הקישור',
      'השעות מגיעות למנהל אוטומטית — בלי דוחות ידניים',
      'תיקון שעות נשלח לאישור המנהל, ורואים מה אושר',
      'סידור העבודה שלך והודעות מהמנהל, גם כהתראה',
      'השכר שלך מחושב לפי התעריף שהמנהל קבע',
      'פרטי חשבון להעברה מופיעים בדוח השכר',
    ],
  },
  {
    id: 'manager',
    Icon: Building2,
    label: 'מנהל עסק',
    lead: 'צוות קטן או בינוני, בלי שעון נוכחות יקר',
    points: [
      'מי בעבודה עכשיו, בזמן אמת',
      'אישור או דחייה של תיקוני שעות, ואישור חודש שנועל אותו',
      'תעריף ושעות נוספות לכל עובד',
      'סידור עבודה שבועי — מתוכנן מול בפועל, ומי לא הגיע',
      'דוח צוות וקובץ מפורט לשכר, עם פרטי חשבון',
      'הודעה לכל הצוות וקוד הצטרפות שאפשר להחליף',
    ],
  },
];

const STEPS = ['מתקינים (או ממשיכים בדפדפן)', 'בוחרים איך משתמשים: לעצמי, עובד או מנהל', 'מתחילים לרשום שעות — זהו'];

const FAQ: [string, string][] = [
  ['כמה זה עולה?', 'האפליקציה בחינם.'],
  ['מי רואה את השעות שלי?', 'רק את/ה. מעסיק שהצטרפת אליו רואה רק את השעות שנרשמות אצלו — לא עבודות אחרות.'],
  ['אפשר בלי חשבון?', 'כן, לרישום לעצמך. חשבון נדרש רק לסנכרון בין מכשירים ולעבודה עם עסק.'],
  ['יש לאייפון?', 'כן — מוסיפים את האתר למסך הבית, והוא עובד כמו אפליקציה.'],
];

/** First visit in a browser: what the app is, and one install button for this device. */
export function Landing({ onContinue }: { onContinue: () => void }) {
  const device = detect();
  const code = peekInviteCode();
  const [canPrompt, setCanPrompt] = useState(!!deferred);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [aud, setAud] = useState<Audience>(code ? 'employee' : 'self');
  const current = AUDIENCES.find((a) => a.id === aud)!;

  useEffect(() => {
    const l = () => setCanPrompt(true);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const proceed = () => {
    localStorage.setItem(SEEN_KEY, '1');
    onContinue();
  };

  const installDesktop = async () => {
    if (!deferred) return proceed();
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    setCanPrompt(false);
    if (outcome === 'accepted') proceed();
  };

  const copyCode = () => void navigator.clipboard?.writeText(code).then(() => setCopied(true));

  return (
    <div className="landing">
      <header className="ld-hero">
        <img src="icon.svg" alt="" className="ld-logo" />
        <h1>שעון נוכחות</h1>
        <p>רישום שעות עבודה, חישוב שכר ודוחות — לעובדים ולמנהלים. בחינם.</p>
        {device !== 'android' && <small className="muted">גרסה {__APP_VERSION__}</small>}
      </header>

      {code && (
        <div className="ld-invite">
          <b>הוזמנת להצטרף לעסק</b>
          <span>קוד ההצטרפות שלך: <b dir="ltr">{code}</b></span>
          <button className="btn small-btn" onClick={copyCode}><Copy size={15} /> {copied ? 'הועתק' : 'העתקה'}</button>
          {device === 'android' && (
            <>
              <a className="btn small-btn primary" href={appInviteLink(code)}>כבר מותקן? פתיחה באפליקציה</a>
              <small>אחרי התקנה: חוזרים להודעה ולוחצים שוב על הקישור — ההצטרפות תיפתח עם הקוד.</small>
            </>
          )}
        </div>
      )}

      <section className="ld-install">
        {device === 'android' && (
          <>
            <a className="btn primary ld-cta" href={APK_HREF} download="time-clock.apk" onClick={() => setDownloaded(true)}>
              <Download size={22} /> התקנה לאנדרואיד
            </a>
            <small className="muted ld-version">גרסה {__APP_VERSION__} · קובץ APK</small>
            <ol className={`ld-steps ${downloaded ? 'on' : ''}`}>
              <li>לוחצים על הכפתור — הקובץ יורד לטלפון.</li>
              <li>פותחים את הקובץ מההתראה או מתיקיית ההורדות.</li>
              <li>אם מופיעה אזהרה על "מקור לא ידוע": <b>הגדרות ← לאפשר ממקור זה</b>, וחוזרים אחורה.</li>
              <li>לוחצים <b>התקנה</b> — וזהו. מעכשיו האפליקציה מתעדכנת לבד.</li>
            </ol>
          </>
        )}

        {device === 'ios' && (
          <>
            <div className="ld-cta-note">באייפון מתקינים ישירות מהדפדפן (Safari), בלי חנות:</div>
            <ol className="ld-steps on">
              <li>לוחצים על כפתור השיתוף <Share size={16} className="ld-inline" /> בתחתית המסך.</li>
              <li>בוחרים <b>"הוסף למסך הבית"</b> <SquarePlus size={16} className="ld-inline" />.</li>
              <li>לוחצים <b>הוסף</b> — האייקון יופיע במסך הבית.</li>
            </ol>
          </>
        )}

        {device === 'desktop' && (
          <>
            <button className="btn primary ld-cta" onClick={installDesktop}>
              <MonitorDown size={22} /> {canPrompt ? 'התקנה במחשב' : 'פתיחת האפליקציה'}
            </button>
            {!canPrompt && <p className="muted small-text">אפשר גם להתקין דרך סמל ההתקנה בשורת הכתובת של Chrome או Edge.</p>}
            <p className="muted small-text">לטלפון אנדרואיד: לפתוח את הכתובת הזו בטלפון.</p>
          </>
        )}

        {(device !== 'desktop' || canPrompt) && (
          <button className="link ld-skip" onClick={proceed}>המשך בדפדפן בלי להתקין</button>
        )}
      </section>

      <section className="ld-features">
        {FEATURES.map(({ Icon, title, text }) => (
          <div className="ld-feature" key={title}>
            <span className="ld-ficon"><Icon size={22} /></span>
            <b>{title}</b>
            <small>{text}</small>
          </div>
        ))}
      </section>

      <section className="ld-section">
        <h2>מה אפשר לעשות?</h2>
        <div className="ld-tabs" role="tablist">
          {AUDIENCES.map(({ id, Icon, label }) => (
            <button key={id} role="tab" aria-selected={aud === id} className={aud === id ? 'on' : ''} onClick={() => setAud(id)}>
              <Icon size={18} /> {label}
            </button>
          ))}
        </div>
        <div className="ld-aud card" role="tabpanel">
          <small className="muted">{current.lead}</small>
          <ul>
            {current.points.map((p) => (
              <li key={p}><Check size={17} className="ld-check" /> {p}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="ld-section">
        <h2>איך מתחילים?</h2>
        <ol className="ld-how">
          {STEPS.map((s, i) => (
            <li key={s}><span>{i + 1}</span>{s}</li>
          ))}
        </ol>
      </section>

      <section className="ld-section">
        <h2>שאלות נפוצות</h2>
        {FAQ.map(([q, a]) => (
          <details key={q} className="ld-faq">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      <footer className="ld-footer">
        <button className="link" onClick={proceed}>{device === 'desktop' ? 'פתיחת האפליקציה בדפדפן' : 'המשך בדפדפן בלי להתקין'}</button>
        <small className="muted">שעון נוכחות · גרסה {__APP_VERSION__}</small>
      </footer>
    </div>
  );
}
