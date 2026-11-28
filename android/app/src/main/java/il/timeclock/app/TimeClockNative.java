package il.timeclock.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Renders the "at work" notification and the home-screen widget from the stored state. */
final class TimeClockNative {
    static final String CHANNEL = "active-entry";
    static final int NOTIFICATION_ID = 2001;
    static final String ACTION_START = "il.timeclock.app.START";
    static final String ACTION_STOP = "il.timeclock.app.STOP";

    private TimeClockNative() {}

    static void refreshAll(Context c) {
        updateNotification(c);
        updateWidgets(c);
    }

    private static String timeLabel(long ms) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(ms));
    }

    private static PendingIntent openAppIntent(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent actionIntent(Context c, String action, int requestCode) {
        Intent i = new Intent(c, ActionReceiver.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "רישום פעיל", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("מוצג כל עוד יש רישום שעות פתוח");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    static void updateNotification(Context c) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        long start = TimeClockStore.activeStart(c);
        if (start <= 0) {
            nm.cancel(NOTIFICATION_ID);
            return;
        }
        ensureChannel(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_clock)
            .setColor(0xFF0F766E)
            .setContentTitle("בעבודה — " + TimeClockStore.activeEmployerName(c))
            .setContentText("מ־" + timeLabel(start))
            .setWhen(start)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setContentIntent(openAppIntent(c))
            .addAction(0, "סיום", actionIntent(c, ACTION_STOP, 11));
        try {
            nm.notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException ignored) {
            // Notification permission not granted.
        }
    }

    static void updateWidgets(Context c) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(c, TimeClockWidget.class));
        if (ids == null || ids.length == 0) return;
        long start = TimeClockStore.activeStart(c);
        boolean active = start > 0;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_timeclock);
        v.setTextViewText(R.id.widget_employer, active ? TimeClockStore.activeEmployerName(c) : TimeClockStore.employerName(c));
        if (active) {
            long base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - start);
            v.setChronometer(R.id.widget_timer, base, null, true);
            v.setViewVisibility(R.id.widget_timer, View.VISIBLE);
            v.setViewVisibility(R.id.widget_idle, View.GONE);
            v.setTextViewText(R.id.widget_since, "מ־" + timeLabel(start));
            v.setViewVisibility(R.id.widget_since, View.VISIBLE);
            v.setTextViewText(R.id.widget_button, "סיום");
            v.setInt(R.id.widget_button, "setBackgroundResource", R.drawable.widget_btn_stop);
            v.setOnClickPendingIntent(R.id.widget_button, actionIntent(c, ACTION_STOP, 21));
        } else {
            v.setChronometer(R.id.widget_timer, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.widget_timer, View.GONE);
            v.setViewVisibility(R.id.widget_idle, View.VISIBLE);
            v.setViewVisibility(R.id.widget_since, View.GONE);
            v.setTextViewText(R.id.widget_button, "התחלה");
            v.setInt(R.id.widget_button, "setBackgroundResource", R.drawable.widget_btn_start);
            v.setOnClickPendingIntent(R.id.widget_button, actionIntent(c, ACTION_START, 22));
        }
        v.setOnClickPendingIntent(R.id.widget_root, openAppIntent(c));
        mgr.updateAppWidget(ids, v);
    }
}
