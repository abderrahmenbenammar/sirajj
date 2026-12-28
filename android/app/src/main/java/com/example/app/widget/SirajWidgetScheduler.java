package com.example.app.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.util.Calendar;

public final class SirajWidgetScheduler {
    public static final String ACTION_THRESHOLD_REFRESH = "com.example.app.widget.ACTION_THRESHOLD_REFRESH";
    private static final int ALARM_REQUEST_CODE = 1401;

    private SirajWidgetScheduler() {}

    public static void scheduleNextThreshold(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            return;
        }
        PendingIntent pi = buildPendingIntent(ctx);
        if (!SirajWidgetRenderer.hasAnyWidget(ctx)) {
            am.cancel(pi);
            return;
        }

        long triggerAtMs = computeNextThresholdMillis();
        am.cancel(pi);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC, triggerAtMs, pi);
        } else {
            am.set(AlarmManager.RTC, triggerAtMs, pi);
        }
    }

    public static void cancelAll(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            am.cancel(buildPendingIntent(ctx));
        }
    }

    private static long computeNextThresholdMillis() {
        Calendar now = Calendar.getInstance();
        long nowMs = now.getTimeInMillis();

        Calendar t16 = (Calendar) now.clone();
        t16.set(Calendar.HOUR_OF_DAY, 16);
        t16.set(Calendar.MINUTE, 0);
        t16.set(Calendar.SECOND, 5);
        t16.set(Calendar.MILLISECOND, 0);
        if (t16.getTimeInMillis() > nowMs + 1000L) {
            return t16.getTimeInMillis();
        }

        Calendar t21 = (Calendar) now.clone();
        t21.set(Calendar.HOUR_OF_DAY, 21);
        t21.set(Calendar.MINUTE, 0);
        t21.set(Calendar.SECOND, 5);
        t21.set(Calendar.MILLISECOND, 0);
        if (t21.getTimeInMillis() > nowMs + 1000L) {
            return t21.getTimeInMillis();
        }

        Calendar tNext = (Calendar) now.clone();
        tNext.add(Calendar.DAY_OF_YEAR, 1);
        tNext.set(Calendar.HOUR_OF_DAY, 0);
        tNext.set(Calendar.MINUTE, 0);
        tNext.set(Calendar.SECOND, 10);
        tNext.set(Calendar.MILLISECOND, 0);
        return tNext.getTimeInMillis();
    }

    private static PendingIntent buildPendingIntent(Context ctx) {
        Intent intent = new Intent(ctx, SirajWidgetRefreshReceiver.class);
        intent.setAction(ACTION_THRESHOLD_REFRESH);
        return PendingIntent.getBroadcast(
            ctx,
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}