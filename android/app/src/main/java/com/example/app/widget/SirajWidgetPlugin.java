package com.example.app.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SirajWidget")
public class SirajWidgetPlugin extends Plugin {
    @PluginMethod
    public void syncState(PluginCall call) {
        Context ctx = getContext();
        boolean isAuth = Boolean.TRUE.equals(call.getBoolean("isAuthenticated", false));
        Integer streakObj = call.getInt("streak", 0);
        Integer longestObj = call.getInt("longestStreak", 0);
        Integer todayXpObj = call.getInt("todayXp", 0);
        Integer goalXpObj = call.getInt("dailyGoalXp", 50);
        Integer freezeObj = call.getInt("streakFreezeCount", 0);
        boolean completedToday = Boolean.TRUE.equals(call.getBoolean("completedToday", false));
        boolean frozenToday = Boolean.TRUE.equals(call.getBoolean("frozenToday", false));
        String dateKey = call.getString("dateKey", null);
        String weeklyMask = call.getString("weeklyMask", "0000000");

        if (isAuth) {
            SirajWidgetStore.saveSyncedState(
                ctx,
                true,
                streakObj != null ? streakObj : 0,
                longestObj != null ? longestObj : 0,
                todayXpObj != null ? todayXpObj : 0,
                goalXpObj != null ? goalXpObj : 50,
                freezeObj != null ? freezeObj : 0,
                completedToday,
                frozenToday,
                dateKey,
                weeklyMask
            );
            SirajWidgetScheduler.scheduleNextThreshold(ctx);
        } else {
            SirajWidgetStore.clearAuthState(ctx);
            SirajWidgetScheduler.cancelAll(ctx);
        }
        SirajWidgetRenderer.updateAllWidgets(ctx);

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearState(PluginCall call) {
        Context ctx = getContext();
        SirajWidgetStore.clearAuthState(ctx);
        SirajWidgetScheduler.cancelAll(ctx);
        SirajWidgetRenderer.updateAllWidgets(ctx);

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        int smallCount = SirajWidgetRenderer.getWidgetCount(ctx, SirajSmallWidgetProvider.class);
        int mediumCount = SirajWidgetRenderer.getWidgetCount(ctx, SirajMediumWidgetProvider.class);
        boolean canPin = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            canPin = mgr != null && mgr.isRequestPinAppWidgetSupported();
        }
        JSObject res = new JSObject();
        res.put("supported", true);
        res.put("canPin", canPin);
        res.put("smallCount", smallCount);
        res.put("mediumCount", mediumCount);
        res.put("totalCount", smallCount + mediumCount);
        call.resolve(res);
    }

    @PluginMethod
    public void requestPinWidget(PluginCall call) {
        Context ctx = getContext();
        String size = call.getString("size", "medium");
        Class<?> providerClass = "small".equals(size)
            ? SirajSmallWidgetProvider.class
            : SirajMediumWidgetProvider.class;

        boolean canPin = false;
        boolean requested = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            canPin = mgr != null && mgr.isRequestPinAppWidgetSupported();
            if (canPin) {
                ComponentName provider = new ComponentName(ctx, providerClass);
                requested = mgr.requestPinAppWidget(provider, null, null);
            }
        }

        JSObject res = new JSObject();
        res.put("supported", canPin);
        res.put("requested", requested);
        call.resolve(res);
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        String path = SirajWidgetStore.consumePendingRoute(getContext());
        JSObject res = new JSObject();
        res.put("path", path != null ? path : JSObject.NULL);
        call.resolve(res);
    }
}