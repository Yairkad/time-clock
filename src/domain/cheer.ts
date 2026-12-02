/** Greeting by time of day and encouraging lines around the clock button. */

export type CheerState = 'before' | 'working' | 'near' | 'over' | 'done';

const LINES: Record<CheerState, string[]> = {
  before: [
    'יאללה, מתחילים? 🚀', 'יום חדש, הזדמנות חדשה', 'בהצלחה היום!', 'הכפתור מחכה לך 😉',
    'מוכנים להתחיל? קדימה!', 'היום הולך להיות יום טוב', 'צעד ראשון, ושאר היום יבוא לבד', 'כל התחלה היא חצי מהדרך',
    'קפה ביד? אפשר להתחיל ☕', 'עוד יום של עשייה מחכה', 'הזמן שלך שווה, בוא נרשום אותו', 'יום פרודוקטיבי מתחיל בלחיצה',
    'כוחות מלאים, יוצאים לדרך', 'הכי טוב להתחיל בזמן ⏰', 'יאללה, שיהיה יום מוצלח', 'הכול מוכן, רק נשאר להתחיל',
  ],
  working: [
    'וואו, איזו חריצות! 💪', 'כל הכבוד על ההשקעה', 'ממשיכים בכוח!', 'עבודה מצוינת, ככה ממשיכים',
    'כל שעה נחשבת ⏱️', 'איזה קצב יפה!', 'התמדה זה שם המשחק', 'אתם עושים את זה מצוין',
    'עוד שעה, עוד הישג', 'ההשקעה הזו משתלמת', 'אין עליכם! 🙌', 'מקצוענים אמיתיים',
    'הזמן טס כשעובדים טוב', 'רואים שאכפת לכם', 'שומרים על הקצב 🏃', 'יופי של עבודה',
    'כל דקה מתווספת לחשבון 💰', 'מרשים מאוד!', 'עוד קצת סבלנות, אתם בכיוון', 'ריכוז ונחישות, ככה זה נראה',
    'עבודה קשה תמיד משתלמת', 'גאווה לראות אתכם עובדים', 'לא לשכוח לשתות מים 💧', 'הפסקה קטנה? מגיע לכם',
  ],
  near: [
    'עוד קצת ומגיעים ליעד 🎯', 'הסוף כבר באופק!', 'הישורת האחרונה, קדימה', 'כמעט שם!',
    'עוד מאמץ קטן', 'היעד היומי בהישג יד', 'רק עוד קצת ומסיימים יום מלא', 'מתקרבים לקו הסיום 🏁',
  ],
  over: [
    'השלמת יום מלא, כל הכבוד! 🏆', 'שעות נוספות? אלופים! ⭐', 'עברתם את היעד, מרשים!', 'יום מלא ועוד בונוס',
    'מסירות אמיתית', 'היום שברתם שיא? 🔥', 'מעל ומעבר, כל הכבוד', 'אין ספק, יום עבודה רציני',
    'זה כבר יום של אלופים', 'לא לשכוח לנוח אחרי זה 😌',
  ],
  done: [
    'עבודה טובה היום 👏', 'סיימתם, מגיעה לכם מנוחה', 'עוד יום של עשייה, יפה מאוד', 'יום פרודוקטיבי מאחוריכם',
    'תודה על ההשקעה היום', 'זמן לנוח ולהטעין כוחות 🔋', 'סיום מכובד', 'הרווחתם את המנוחה',
    'נתראה בפעם הבאה 👋', 'הספקתם הרבה היום', 'יום עבודה הושלם בהצלחה ✅', 'תנו לעצמכם טפיחה על השכם',
    'כל הכבוד, אפשר להתנתק עכשיו', 'הערב שלכם, תהנו',
  ],
};

export const CHEER_COUNTS = Object.fromEntries(Object.entries(LINES).map(([k, v]) => [k, v.length])) as Record<CheerState, number>;

/** "בוקר טוב, דנה ☀️" — Friday afternoon to Saturday evening: שבת שלום; Saturday night / Sunday morning: שבוע טוב. */
export function greeting(name: string, now = new Date()): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  const h = now.getHours();
  const day = now.getDay(); // 0 = Sunday … 6 = Saturday
  let g: string;
  if ((day === 5 && h >= 14) || (day === 6 && h < 18)) g = 'שבת שלום';
  else if ((day === 6 && h >= 18) || (day === 0 && h >= 5 && h < 12)) g = 'שבוע טוב';
  else if (h >= 5 && h < 12) g = 'בוקר טוב';
  else if (h >= 12 && h < 16) g = 'צהריים טובים';
  else if (h >= 16 && h < 18) g = 'אחר הצהריים טובים';
  else if (h >= 18 && h < 22) g = 'ערב טוב';
  else g = 'לילה טוב';
  const icon = g === 'בוקר טוב' ? ' ☀️' : g === 'לילה טוב' ? ' 🌙' : '';
  return `${g}${first ? `, ${first}` : ''}${icon}`;
}

/** Which kind of line fits now. */
export function cheerState(o: { active: boolean; todayMs: number; targetMs: number }): CheerState {
  if (o.active) {
    if (o.todayMs >= o.targetMs) return 'over';
    if (o.todayMs >= o.targetMs * 0.75) return 'near';
    return 'working';
  }
  return o.todayMs > 0 ? 'done' : 'before';
}

/** Lines for a streak of work days (added to the pool when relevant). */
export function streakLines(streakDays: number, daysThisWeek: number): string[] {
  const out: string[] = [];
  if (streakDays >= 3) out.push(`${streakDays} ימים ברצף, יפה!`);
  if (daysThisWeek >= 5) out.push('שבוע עבודה מלא, כל הכבוד 🗓️');
  return out;
}

const BAG_KEY = 'tc-cheer-bag';

/**
 * The next line for a state, without repeats until the whole list was shown
 * (a shuffled "bag" per state, kept on the device).
 */
export function nextCheer(state: CheerState, extra: string[] = []): string {
  const pool = [...LINES[state], ...(state === 'working' || state === 'before' || state === 'done' ? extra : [])];
  let bags: Record<string, number[]> = {};
  try {
    bags = JSON.parse(localStorage.getItem(BAG_KEY) || '{}');
  } catch {
    /* fresh bags */
  }
  let bag = (bags[state] ?? []).filter((i) => i < pool.length);
  if (!bag.length) {
    bag = pool.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  const idx = bag.shift()!;
  bags[state] = bag;
  localStorage.setItem(BAG_KEY, JSON.stringify(bags));
  return pool[idx];
}
