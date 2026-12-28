package com.example.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

public class SirajMediumWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        SirajWidgetRenderer.updateAllWidgets(context);
        SirajWidgetScheduler.scheduleNextThreshold(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        SirajWidgetRenderer.updateAllWidgets(context);
    }

    @Override
    public void onEnabled(Context context) {
        SirajWidgetScheduler.scheduleNextThreshold(context);
    }

    @Override
    public void onDisabled(Context context) {
        SirajWidgetScheduler.scheduleNextThreshold(context);
    }
}