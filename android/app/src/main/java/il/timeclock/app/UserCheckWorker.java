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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Periodic background check for every signed-in user (no Firebase): new announcements
 * from the system admin or from the user's businesses become phone notifications.
 */
public class UserCheckWorker extends Worker {
    static final String CHANNEL = "announcements";
    private static final int NOTIF_BASE = 4000;

    public UserCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("timeclock_user", Context.MODE_PRIVATE);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = prefs(c);
        String url = p.getString("url", null);
        String key = p.getString("key", null);
        String user = p.getString("user", null);
        String token = p.getString("token", null);
        if (url == null || key == null || user == null || token == null) return Result.success();
        String since = p.getString("since", null);

        ensureChannel(c);
        try {
            JSONArray rows = fetch(url, key, user, token, since);
            String newest = since;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject r = rows.getJSONObject(i);
                String k = r.optString("key");
                notify(c, NOTIF_BASE + Math.abs(k.hashCode() % 1000), r.optString("title"), r.optString("message"));
                newest = r.optString("created_at", newest);
            }
            // First run: start from now, so old messages are not pushed.
            if (since == null && newest == null) newest = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", java.util.Locale.US).format(new java.util.Date());
            if (newest != null) p.edit().putString("since", newest).apply();
        } catch (Exception e) {
            return Result.retry();
        }
        return Result.success();
    }

    private static JSONArray fetch(String base, String key, String user, String token, String since) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(base + "/rest/v1/rpc/user_new_announcements").openConnection();
        con.setRequestMethod("POST");
        con.setConnectTimeout(15000);
        con.setReadTimeout(15000);
        con.setRequestProperty("apikey", key);
        con.setRequestProperty("Authorization", "Bearer " + key);
        con.setRequestProperty("Content-Type", "application/json");
        con.setDoOutput(true);
        JSONObject body = new JSONObject();
        body.put("p_user", user);
        body.put("p_token", token);
        body.put("p_since", since == null ? JSONObject.NULL : since);
        try (OutputStream os = con.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = con.getResponseCode();
        if (code != 200) throw new Exception("HTTP " + code);
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(con.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
        }
        String s = sb.toString().trim();
        return s.isEmpty() || s.equals("null") ? new JSONArray() : new JSONArray(s);
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "הודעות", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("הודעות ממנהל המערכת ומהעסקים שלך");
                nm.createNotificationChannel(ch);
            }
        }
    }

    private static void notify(Context c, int id, String title, String text) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra(TimeClockPlugin.EXTRA_ROUTE, "home");
        PendingIntent pi = PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_clock)
            .setColor(0xFF0F766E)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Notification permission not granted.
        }
    }
}
