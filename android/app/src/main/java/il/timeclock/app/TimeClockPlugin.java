package il.timeclock.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.File;
import java.util.concurrent.TimeUnit;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

/** Bridge between the web app and the native widget / notification / sharing. */
@CapacitorPlugin(name = "TimeClock")
public class TimeClockPlugin extends Plugin {
    static final String EXTRA_ROUTE = "tc_route";
    private static TimeClockPlugin instance;
    /** Screen to open, set when the app is launched from a notification. */
    private static String pendingRoute;

    /** Called by MainActivity for launch/new intents. */
    static void handleIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra(EXTRA_ROUTE);
        if (route == null) return;
        intent.removeExtra(EXTRA_ROUTE);
        pendingRoute = route;
        TimeClockPlugin p = instance;
        if (p != null && p.getBridge() != null) {
            p.getBridge().executeOnMainThread(() -> {
                JSObject o = new JSObject();
                o.put("route", route);
                p.notifyListeners("route", o);
            });
        }
    }

    @PluginMethod
    public void takeLaunchRoute(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("route", pendingRoute);
        pendingRoute = null;
        call.resolve(ret);
    }

    /** Background check for every signed-in user: new announcements become notifications. */
    @PluginMethod
    public void setUserWatch(PluginCall call) {
        String user = call.getString("user");
        if (user == null) {
            UserCheckWorker.prefs(getContext()).edit().clear().apply();
            WorkManager.getInstance(getContext()).cancelUniqueWork("tc-user-check");
            call.resolve();
            return;
        }
        android.content.SharedPreferences p = UserCheckWorker.prefs(getContext());
        // Another account on this device starts from now.
        if (!user.equals(p.getString("user", null))) p.edit().remove("since").apply();
        p.edit()
            .putString("url", call.getString("url"))
            .putString("key", call.getString("key"))
            .putString("user", user)
            .putString("token", call.getString("token"))
            .apply();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(UserCheckWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork("tc-user-check", ExistingPeriodicWorkPolicy.KEEP, req);
        call.resolve();
    }

    /** Manager background check: store connection details and schedule the periodic worker. */
    @PluginMethod
    public void setManagerWatch(PluginCall call) {
        String business = call.getString("business");
        if (business == null) {
            ManagerCheckWorker.prefs(getContext()).edit().clear().apply();
            WorkManager.getInstance(getContext()).cancelUniqueWork("tc-manager-check");
            call.resolve();
            return;
        }
        ManagerCheckWorker.prefs(getContext()).edit()
            .putString("url", call.getString("url"))
            .putString("key", call.getString("key"))
            .putString("business", business)
            .putString("token", call.getString("token"))
            .apply();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(ManagerCheckWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork("tc-manager-check", ExistingPeriodicWorkPolicy.KEEP, req);
        call.resolve();
    }

    @Override
    public void load() {
        instance = this;
    }

    /** Called by ActionReceiver: tells a running app to pick up queued actions now. */
    static void notifyPendingActions() {
        TimeClockPlugin p = instance;
        if (p != null && p.getBridge() != null) {
            p.getBridge().executeOnMainThread(() -> p.notifyListeners("actions", new JSObject()));
        }
    }

    @PluginMethod
    public void setState(PluginCall call) {
        // Epoch ms arrives as a Long, which PluginCall.getDouble() does not accept; read any number.
        long start = call.getData().optLong("activeStart", 0L);
        TimeClockStore.setState(
            getContext(),
            call.getString("employerId"),
            call.getString("employerName", ""),
            start,
            call.getString("activeEmployerName", "")
        );
        TimeClockStore.setColors(getContext(), call.getString("employerColor"), call.getString("activeEmployerColor"));
        TimeClockNative.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takePendingActions(PluginCall call) {
        JSONArray arr = TimeClockStore.takePending(getContext());
        JSObject ret = new JSObject();
        try {
            ret.put("actions", new JSArray(arr.toString()));
        } catch (Exception e) {
            ret.put("actions", new JSArray());
        }
        call.resolve(ret);
    }

    /** Sends a file to the employer by email or WhatsApp. */
    @PluginMethod
    public void sendReport(PluginCall call) {
        String target = call.getString("target", "email");
        String to = call.getString("to", "");
        String subject = call.getString("subject", "");
        String text = call.getString("text", "");
        String path = call.getString("path");
        if (path == null) {
            call.reject("missing path");
            return;
        }
        try {
            String filePath = path.startsWith("file:") ? Uri.parse(path).getPath() : path;
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", new File(filePath));
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/pdf");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if ("whatsapp".equals(target)) {
                send.putExtra("jid", to + "@s.whatsapp.net");
                if (!startWithPackage(send, "com.whatsapp") && !startWithPackage(send, "com.whatsapp.w4b")) {
                    call.reject("WhatsApp is not installed");
                    return;
                }
            } else {
                send.putExtra(Intent.EXTRA_EMAIL, new String[] { to });
                send.putExtra(Intent.EXTRA_SUBJECT, subject);
                // Restrict the chooser to email apps.
                send.setSelector(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")));
                getActivity().startActivity(Intent.createChooser(send, "שליחת דוח"));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    private boolean startWithPackage(Intent base, String pkg) {
        Intent i = new Intent(base);
        i.setPackage(pkg);
        try {
            getActivity().startActivity(i);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        }
    }
}
