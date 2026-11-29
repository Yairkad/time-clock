package il.timeclock.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** Home-screen widget: employer, live timer and a start/stop button. */
public class TimeClockWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        TimeClockNative.updateWidgets(context);
    }

    /** Called when the user resizes the widget: switch between full and compact layouts. */
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        TimeClockNative.updateWidgets(context);
    }
}
