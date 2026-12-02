import { BarChart3, Briefcase, ChevronLeft, ChevronRight, Globe, Info, LogIn, Building2, Check, Clock, Copy, User, Download, MonitorDown, Share, SquarePlus, Users, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const l = () => setCanPrompt(true);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const proceed = () => {
    localStorage.setItem(SEEN_KEY, '1');
    onContinue();
  };
  // Straight to the sign-in screen of the app.
  const login = () => {
    localStorage.setItem('tc-start-login', '1');
    proceed();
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

  // Sections fade in as they scroll into view.
  useEffect(() => {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) return els.forEach((e) => e.classList.add('in'));
    const io = new IntersectionObserver((entries) => entries.forEach((en) => en.isIntersecting && en.target.classList.add('in')), { threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  // Only an invite highlights a card (the employee one).
  const highlight: Audience | null = code ? 'employee' : null;
  // Phone: the plan cards are an endless carousel. The track is [last, ...cards, first]:
  // landing on an edge copy jumps silently to the real card, so the arrows never stop.
  const N = AUDIENCES.length;
  const TRACK = [N - 1, ...AUDIENCES.map((_, i) => i), 0];
  const [plan, setPlan] = useState(1);
  const plansRef = useRef<HTMLDivElement>(null);
  const posRef = useRef(2); // position in TRACK; 2 = the middle card
  const centerOn = (pos: number, smooth: boolean) => {
    const box = plansRef.current;
    const card = box?.children[pos] as HTMLElement | undefined;
    if (!card || !box) return;
    const delta = card.getBoundingClientRect().left + card.offsetWidth / 2 - (box.getBoundingClientRect().left + box.clientWidth / 2);
    box.scrollBy({ left: delta, behavior: smooth ? 'smooth' : 'auto' });
    posRef.current = pos;
  };
  const nearestPos = () => {
    const box = plansRef.current;
    if (!box) return posRef.current;
    const mid = box.getBoundingClientRect().left + box.clientWidth / 2;
    let best = 0;
    let dist = Infinity;
    Array.from(box.children).forEach((c, i) => {
      const r = (c as HTMLElement).getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - mid);
      if (d < dist) [dist, best] = [d, i];
    });
    return best;
  };
  /** From an edge copy to the same card in the real range, without animation. */
  const unwrap = (pos: number) => {
    if (pos === 0) centerOn(N, false);
    else if (pos === N + 1) centerOn(1, false);
    return pos === 0 ? N : pos === N + 1 ? 1 : pos;
  };
  const step = (dir: 1 | -1) => centerOn(unwrap(nearestPos()) + dir, true);
  const goPlan = (i: number) => {
    unwrap(nearestPos());
    centerOn(i + 1, true);
  };
  const resizing = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPlansScroll = () => {
    if (resizing.current) return;
    const pos = nearestPos();
    posRef.current = pos;
    setPlan(TRACK[pos]);
    // When the scroll comes to rest on an edge copy, move to the real card.
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => unwrap(nearestPos()), 140);
  };
  useEffect(() => {
    // Opened from the app's settings: start at the top of the page.
    window.scrollTo(0, 0);
    if (window.matchMedia('(max-width: 799px)').matches) centerOn(2, false);
    // Rotating the phone (or any resize) keeps the current card centered.
    let t: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      resizing.current = true;
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        centerOn(posRef.current, false);
        requestAnimationFrame(() => requestAnimationFrame(() => (resizing.current = false)));
      }, 150);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startCta = (label: string, cls = '') =>
    device === 'android' ? (
      <a className={`l2-btn ${cls}`} href={APK_HREF} download="time-clock.apk" onClick={() => setHelp(true)}>{label}</a>
    ) : (
      <button className={`l2-btn ${cls}`} onClick={device === 'desktop' ? installDesktop : proceed}>{label}</button>
    );

  return (
    <div className="landing2">
      <section className="l2-hero">
        <span className="l2-blob b1" /><span className="l2-blob b2" /><span className="l2-blob b3" />
        <div className="l2-wrap l2-hero-grid">
          <div className="l2-hero-text">
            <div className="l2-brand"><img src="icon.svg" alt="" /> שעון נוכחות</div>
            <h1>השעות שלך.<br /><span>בלחיצה אחת.</span></h1>
            <p>רישום שעות, חישוב שכר ודוחות — לעצמאים, לעובדים ולמנהלי עסקים. בחינם.</p>

            {code && (
              <div className="l2-invite">
                <b>🎉 הוזמנת להצטרף לעסק</b>
                <span>קוד ההצטרפות: <b dir="ltr" className="l2-code">{code}</b></span>
                <div className="l2-invite-actions">
                  <button className="l2-btn ghost small" onClick={copyCode}><Copy size={15} /> {copied ? 'הועתק' : 'העתקה'}</button>
                  {device === 'android' && <a className="l2-btn ghost small" href={appInviteLink(code)}>כבר מותקן? פתיחה באפליקציה</a>}
                </div>
              </div>
            )}

            <div className="l2-install" id="install">
              {device === 'android' && (
                <>
                  <div className="l2-split">
                    <a className="l2-split-main" href={APK_HREF} download="time-clock.apk" onClick={() => setHelp(true)}>
                      <Download size={22} /> התקנה לאנדרואיד
                    </a>
                    <button className={`l2-split-info ${help ? 'on' : ''}`} aria-label="איך מתקינים?" aria-expanded={help} onClick={() => setHelp((h) => !h)}>
                      <Info size={19} />
                      <span>עזרה<br />בהתקנה</span>
                    </button>
                  </div>
                  <small className="l2-ver">גרסה {__APP_VERSION__} · קובץ APK · מתעדכן לבד</small>
                  {help && (
                    <div className="l2-steps">
                      <b>איך מתקינים?</b>
                      <ol>
                        <li>לוחצים על הכפתור — הקובץ יורד לטלפון.</li>
                        <li>פותחים אותו מההתראה או מתיקיית ההורדות.</li>
                        <li>באזהרת "מקור לא ידוע": <b>הגדרות ← לאפשר ממקור זה</b>, וחוזרים.</li>
                        <li>לוחצים <b>התקנה</b> — וזהו.</li>
                      </ol>
                    </div>
                  )}
                </>
              )}
              {device === 'ios' && (
                <div className="l2-steps open">
                  <b>באייפון מתקינים מ־Safari, בלי חנות:</b>
                  <ol>
                    <li>כפתור השיתוף <Share size={16} className="ld-inline" /> בתחתית המסך</li>
                    <li><b>"הוסף למסך הבית"</b> <SquarePlus size={16} className="ld-inline" /></li>
                    <li><b>הוסף</b> — והאייקון במסך הבית</li>
                  </ol>
                  <small className="l2-ver">גרסה {__APP_VERSION__}</small>
                </div>
              )}
              {device === 'desktop' && (
                <>
                  <button className="l2-btn white big" onClick={installDesktop}>
                    <MonitorDown size={22} /> {canPrompt ? 'התקנה במחשב' : 'פתיחת האפליקציה'}
                  </button>
                  <small className="l2-ver">גרסה {__APP_VERSION__} · לאנדרואיד: לפתוח את הכתובת הזו בטלפון</small>
                </>
              )}
              <div className="l2-secondary">
                {(device !== 'desktop' || canPrompt) && (
                  <button className="l2-btn ghost" onClick={proceed}><Globe size={17} /> המשך בדפדפן</button>
                )}
                <button className="l2-btn ghost" onClick={login}><LogIn size={17} /> כניסה לחשבון</button>
              </div>
            </div>
          </div>

          <div className="l2-phone" aria-hidden="true">
            <div className="l2-screen">
              <div className="l2-greet">בוקר טוב, דנה ☀️</div>
              <div className="l2-emp"><i /> קפה הפינה</div>
              <div className="l2-ring"><small>התחלת ב־08:02</small><b>03:41:17</b><small>היום 3:41 מתוך 9:00</small></div>
              <div className="l2-wage">שכר מצטבר: <b>₪166.03</b></div>
              <div className="l2-stop">סיום</div>
              <div className="l2-cheer">וואו, איזו חריצות! 💪</div>
            </div>
          </div>
        </div>
      </section>

      <section className="l2-wrap l2-features reveal">
        {FEATURES.map(({ Icon, title, text }, i) => (
          <div className={`l2-feature c${i + 1}`} key={title}>
            <span className="l2-ficon"><Icon size={22} /></span>
            <b>{title}</b>
            <small>{text}</small>
          </div>
        ))}
      </section>

      <section className="l2-wrap l2-section reveal">
        <h2>בחרו איך אתם משתמשים</h2>
        <p className="l2-sub">כל האפשרויות כלולות — בחינם, בלי הגבלה</p>
        <div className="l2-carousel">
        <button className="l2-arrow prev" aria-label="הכרטיס הקודם" onClick={() => step(-1)}>
          <ChevronRight size={22} />
        </button>
        <button className="l2-arrow next" aria-label="הכרטיס הבא" onClick={() => step(1)}>
          <ChevronLeft size={22} />
        </button>
        <div className="l2-plans" ref={plansRef} onScroll={onPlansScroll}>
          {TRACK.map((ai, pos) => {
            const { id, Icon, label, lead, points } = AUDIENCES[ai];
            const copy = pos === 0 || pos === N + 1;
            return (
              <div key={`${id}-${pos}`} className={`l2-plan p-${id} ${id === highlight ? 'hot' : ''} ${copy ? 'l2-copy' : ''}`} aria-hidden={copy || undefined}>
                {id === highlight && <span className="l2-badge">ההזמנה שלך</span>}
                <span className="l2-picon"><Icon size={24} /></span>
                <h3>{label}</h3>
                <small className="l2-lead">{lead}</small>
                <div className="l2-price">חינם</div>
                <ul>
                  {points.map((p) => <li key={p}><Check size={16} className="l2-check" /> {p}</li>)}
                </ul>
                {startCta(id === 'manager' ? 'לפתוח עסק' : id === 'employee' ? 'להצטרף לעסק' : 'להתחיל לרשום', id === highlight ? 'grad' : 'outline')}
              </div>
            );
          })}
        </div>
        </div>
        <div className="l2-dots">
          {AUDIENCES.map((a, i) => <button key={a.id} aria-label={a.label} className={i === plan ? 'on' : ''} onClick={() => goPlan(i)} />)}
        </div>
      </section>

      <section className="l2-wrap l2-section reveal">
        <h2>איך מתחילים?</h2>
        <ol className="l2-how">
          {STEPS.map((st, i) => <li key={st}><span>{i + 1}</span>{st}</li>)}
        </ol>
      </section>

      <section className="l2-wrap l2-section reveal">
        <h2>שאלות נפוצות</h2>
        <div className="l2-faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="l2-final reveal">
        <h2>מוכנים להתחיל?</h2>
        {device === 'android' && (
          <>
            <p>התקנה של דקה, ומתחילים לרשום שעות.</p>
            <a className="l2-btn white big" href={APK_HREF} download="time-clock.apk" onClick={() => setHelp(true)}>
              <Download size={22} /> התקנה לאנדרואיד
            </a>
          </>
        )}
        {device === 'ios' && (
          <>
            <p>מוסיפים למסך הבית מ־Safari, ומתחילים לרשום שעות:</p>
            <span className="l2-final-ios">
              שיתוף <Share size={16} /> ← "הוסף למסך הבית" <SquarePlus size={16} /> ← הוסף
            </span>
          </>
        )}
        {device === 'desktop' && (
          <>
            <p>פותחים, בוחרים איך משתמשים, ומתחילים לרשום שעות.</p>
            <button className="l2-btn white big" onClick={installDesktop}>
              <MonitorDown size={22} /> {canPrompt ? 'התקנה במחשב' : 'פתיחת האפליקציה'}
            </button>
          </>
        )}
      </section>

      <footer className="l2-footer">
        <small>שעון נוכחות · גרסה {__APP_VERSION__}</small>
      </footer>
    </div>
  );
}
