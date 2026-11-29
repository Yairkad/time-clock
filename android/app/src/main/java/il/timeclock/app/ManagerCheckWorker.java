package il.timeclock.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;

/**
 * Periodic background check for managers (no Firebase): asks the server how many
 * employee changes await approval and notifies when the number grows. On the first
 * days of a month it also reminds that last month's report is ready.
 */
public class ManagerCheckWorker extends Worker {
    static final String CHANNEL = "manager";
    private static final int NOTIF_PENDING = 3001;
    private static final int NOTIF_REPORT = 3002;
    private static final String[] MONTHS = {
        "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"
    };

    public ManagerCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("timeclock_manager", Context.MODE_PRIVATE);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = prefs(c);
        String url = p.getString("url", null);
        String key = p.getString("key", null);
        String business = p.getString("business", null);
        String token = p.getString("token", null);
        if (url == null || key == null || business == null || token == null) return Result.success();

        ensureChannel(c);
        try {
            int count = fetchPending(url, key, business, token);
            int last = p.getInt("lastPending", 0);
            if (count > last) {
                notify(c, NOTIF_PENDING, count == 1 ? "שינוי אחד ממתין לאישורך" : count + " שינויים ממתינים לאישורך",
                    "עובדים הוסיפו או שינו שעות. לחיצה לבדיקה.", "team");
            } else if (count == 0) {
                NotificationManagerCompat.from(c).cancel(NOTIF_PENDING);
            }
            p.edit().putInt("lastPending", Math.max(0, count)).apply();
        } catch (Exception e) {
            return Result.retry();
        }

        // Monthly report reminder (first 3 days of a month, once per month).
        Calendar cal = Calendar.getInstance();
        String monthKey = cal.get(Calendar.YEAR) + "-" + cal.get(Calendar.MONTH);
        if (cal.get(Calendar.DAY_OF_MONTH) <= 3 && !monthKey.equals(p.getString("reportMonth", ""))) {
            Calendar prev = Calendar.getInstance();
            prev.add(Calendar.MONTH, -1);
            notify(c, NOTIF_REPORT, "הדוח של " + MONTHS[prev.get(Calendar.MONTH)] + " מוכן",
                "לחיצה לפתיחת דוח הצוות.", "team");
            p.edit().putString("reportMonth", monthKey).apply();
        }
        return Result.success();
    }

    private static int fetchPending(String base, String key, String business, String token) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(base + "/rest/v1/rpc/business_pending_count").openConnection();
        con.setRequestMethod("POST");
        con.setConnectTimeout(15000);
        con.setReadTimeout(15000);
        con.setRequestProperty("apikey", key);
        con.setRequestProperty("Authorization", "Bearer " + key);
        con.setRequestProperty("Content-Type", "application/json");
        con.setDoOutput(true);
        String body = "{\"p_business\":\"" + business + "\",\"p_token\":\"" + token + "\"}";
        try (OutputStream os = con.getOutputStream()) {
            os.write(body.getBytes(StandardCharsets.UTF_8));
        }
        int code = con.getResponseCode();
        if (code != 200) throw new Exception("HTTP " + code);
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(con.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
        }
        String s = sb.toString().trim();
        if (s.isEmpty() || s.equals("null")) return 0;
        return Integer.parseInt(s);
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "מנהל: אישורים ודוחות", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("שינויים של עובדים שממתינים לאישור, ודוח חודשי");
                nm.createNotificationChannel(ch);
            }
        }
    }

    private static void notify(Context c, int id, String title, String text, String route) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra(TimeClockPlugin.EXTRA_ROUTE, route);
        PendingIntent pi = PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_clock)
            .setColor(0xFF0F766E)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Notification permission not granted.
        }
    }
}
