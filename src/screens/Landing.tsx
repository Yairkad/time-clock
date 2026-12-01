import { BarChart3, Clock, Copy, Download, MonitorDown, Share, SquarePlus, Users, Wallet } from 'lucide-react';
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

/** First visit in a browser: what the app is, and one install button for this device. */
export function Landing({ onContinue }: { onContinue: () => void }) {
  const device = detect();
  const code = peekInviteCode();
  const [canPrompt, setCanPrompt] = useState(!!deferred);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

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
    </div>
  );
}
