package il.timeclock.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Start/stop from the widget or the notification, without opening the app. */
public class ActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        long now = System.currentTimeMillis();
        if (TimeClockNative.ACTION_STOP.equals(action)) {
            if (TimeClockStore.activeStart(c) > 0) {
                TimeClockStore.addPending(c, "end", now, null);
                TimeClockStore.setActive(c, 0L, "");
            }
        } else if (TimeClockNative.ACTION_START.equals(action)) {
            String employerId = TimeClockStore.employerId(c);
            if (TimeClockStore.activeStart(c) <= 0 && employerId != null) {
                TimeClockStore.addPending(c, "start", now, employerId);
                TimeClockStore.setActive(c, now, TimeClockStore.employerName(c));
                TimeClockStore.setColors(c, TimeClockStore.employerColor(c), TimeClockStore.employerColor(c));
            }
        }
        TimeClockNative.refreshAll(c);
        TimeClockPlugin.notifyPendingActions();
    }
}
