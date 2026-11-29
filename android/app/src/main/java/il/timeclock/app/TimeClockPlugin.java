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

/** Bridge between the web app and the native widget / notification / sharing. */
@CapacitorPlugin(name = "TimeClock")
public class TimeClockPlugin extends Plugin {
    private static TimeClockPlugin instance;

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
