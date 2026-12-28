package com.example.app.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SirajWidgetRefreshReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) {
            return;
        }
        SirajWidgetRenderer.updateAllWidgets(context);
        SirajWidgetScheduler.scheduleNextThreshold(context);
    }
}