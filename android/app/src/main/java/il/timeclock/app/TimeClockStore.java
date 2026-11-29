package il.timeclock.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** State mirrored from the web app so the widget and notification work without it. */
final class TimeClockStore {
    private static final String PREFS = "timeclock_native";

    private TimeClockStore() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String employerId(Context c) { return prefs(c).getString("employerId", null); }
    static String employerName(Context c) { return prefs(c).getString("employerName", ""); }
    static long activeStart(Context c) { return prefs(c).getLong("activeStart", 0L); }
    static String activeEmployerName(Context c) { return prefs(c).getString("activeEmployerName", ""); }
    static String employerColor(Context c) { return prefs(c).getString("employerColor", "#0F766E"); }
    static String activeEmployerColor(Context c) { return prefs(c).getString("activeEmployerColor", "#0F766E"); }

    static void setColors(Context c, String employerColor, String activeEmployerColor) {
        prefs(c).edit()
            .putString("employerColor", employerColor == null || employerColor.isEmpty() ? "#0F766E" : employerColor)
            .putString("activeEmployerColor", activeEmployerColor == null || activeEmployerColor.isEmpty() ? "#0F766E" : activeEmployerColor)
            .apply();
    }

    static void setState(Context c, String employerId, String employerName, long activeStart, String activeEmployerName) {
        prefs(c).edit()
            .putString("employerId", employerId)
            .putString("employerName", employerName == null ? "" : employerName)
            .putLong("activeStart", activeStart)
            .putString("activeEmployerName", activeEmployerName == null ? "" : activeEmployerName)
            .apply();
    }

    static void setActive(Context c, long activeStart, String activeEmployerName) {
        prefs(c).edit()
            .putLong("activeStart", activeStart)
            .putString("activeEmployerName", activeEmployerName == null ? "" : activeEmployerName)
            .apply();
    }

    /** Queue an action performed outside the app (widget / notification). */
    static synchronized void addPending(Context c, String type, long at, String employerId) {
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("pending", "[]"));
            JSONObject o = new JSONObject();
            o.put("type", type);
            o.put("at", at);
            if (employerId != null) o.put("employerId", employerId);
            arr.put(o);
            prefs(c).edit().putString("pending", arr.toString()).commit();
        } catch (JSONException ignored) {
        }
    }

    /** Returns and clears queued actions. */
    static synchronized JSONArray takePending(Context c) {
        JSONArray arr;
        try {
            arr = new JSONArray(prefs(c).getString("pending", "[]"));
        } catch (JSONException e) {
            arr = new JSONArray();
        }
        prefs(c).edit().putString("pending", "[]").commit();
        return arr;
    }
}
