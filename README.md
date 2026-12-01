# שעון נוכחות — Multi-Employer

מערכת אישית לניהול שעות עבודה למספר מעבידים. Offline-First, PWA (ובהמשך APK דרך Capacitor + סנכרון Supabase).

## כתובות
- אתר (PWA): https://yairkad.github.io/time-clock/
- APK: https://github.com/Yairkad/time-clock/releases/latest

## הרצה
```bash
npm install
npm run dev      # פיתוח
npm test         # בדיקות יחידה
npm run build    # בנייה ל-dist/ (כולל Service Worker)
```

## מבנה
```
src/domain/     טיפוסים וחישובים טהורים (משך, שכר, חצות, חפיפות, תעריף היסטורי, תקופות)
src/data/       DataAdapter (ממשק) ← LocalAdapter (IndexedDB) ; TimeClockService (כללים עסקיים)
src/screens/    ראשי, יומן, דוחות, מעבידים, הגדרות
src/export/     PDF / XLSX / CSV (UTF-8 BOM)
```
הממשק עובד רק מול `TimeClockService`/`DataAdapter`, כך שסנכרון ענן יתווסף כמימוש נוסף של ה-Adapter.
לכל רשומה: `id` (UUID), `createdAt`, `updatedAt`, `deleted` (מחיקה רכה) — בסיס ל-Last-Write-Wins בסנכרון.

## ענן (Supabase)
1. להריץ ב-SQL Editor לפי הסדר: `supabase/schema.sql`, `manager-phase1.sql`, `manager-phase2.sql`, `manager-phase3.sql`, `manager-phase4.sql` (בשורה האחרונה של phase4: שם המשתמש של מנהל המערכת), `manager-phase5.sql` … `manager-phase10.sql` (לפי המספר). כולם בטוחים להרצה חוזרת.
2. להגדיר את ה-Publishable key ב-`src/config.ts` (או `VITE_SUPABASE_KEY` בזמן build).
3. Authentication → Sign In / Providers → Email: לכבות את "Confirm email".
   ההתחברות היא בשם משתמש + סיסמה; שם המשתמש ממופה לכתובת פנימית `user@timeclock.local` (לא נשלחים מיילים).
   איפוס סיסמה: מ-Dashboard → Authentication → Users.

סנכרון: כל שינוי נשמר מקומית ונכנס לתור; התור נדחף לענן כשיש חיבור, ושינויים מהענן נמשכים
לפי `server_updated_at` (+ Realtime לעדכון מיידי). התנגשויות: הגרסה עם `updated_at` המאוחר גוברת (נאכף גם בשרת).

## גרסאות ו-APK
GitHub Actions בונה APK לבדיקה בכל push (בלי לפרסם). כדי לפרסם גרסה (אפליקציה + אתר יחד): להעלות את `version` ב-`package.json` (למשל 0.2.0) ולדחוף —
אם אין עדיין תגית `v0.2.0`, נבנה APK חתום ומתפרסם ב-GitHub Releases, והאפליקציה מציעה לעדכן.
מפתח החתימה נשמר ב-Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).

## גרסת מנהל
עסקים וצוותים: מנהל (באישור מנהל המערכת) פותח עסק ומקבל קוד; עובדים מצטרפים בקוד. המנהל רואה בזמן אמת מי בעבודה,
שעות ושכר לכל עובד, מאשר/דוחה/מתקן שינויים ידניים, קובע תעריפים, מאשר (נועל) חודשים ומפיק דוח צוות.
התראות למנהל באנדרואיד בלי Firebase: בדיקה ברקע (~15 דק') + תזכורת חודשית. פרטים: `docs/manager-plan.md`.

## שלבים
1. ✅ PWA מקומית מלאה
2. ✅ Supabase: התחברות שם משתמש+סיסמה, סנכרון, RLS (ממתין למפתח)
3. ✅ APK (Capacitor), התראות, עדכונים דרך GitHub Releases
