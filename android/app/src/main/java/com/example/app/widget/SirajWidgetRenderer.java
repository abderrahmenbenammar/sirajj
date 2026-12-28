package com.example.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import com.example.app.MainActivity;
import com.example.app.R;

public final class SirajWidgetRenderer {
    public static final String EXTRA_TARGET_PATH = "siraj_widget_target_path";
    private static final String DEFAULT_ROUTE = "/dashboard";

    private static final int[] DAY_DOT_IDS = new int[] {
        R.id.day_dot_0,
        R.id.day_dot_1,
        R.id.day_dot_2,
        R.id.day_dot_3,
        R.id.day_dot_4,
        R.id.day_dot_5,
        R.id.day_dot_6
    };

    private static final int[] DAY_LABEL_IDS = new int[] {
        R.id.day_label_0,
        R.id.day_label_1,
        R.id.day_label_2,
        R.id.day_label_3,
        R.id.day_label_4,
        R.id.day_label_5,
        R.id.day_label_6
    };

    private SirajWidgetRenderer() {}

    public static void updateAllWidgets(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        SirajWidgetStore.Snapshot snap = SirajWidgetStore.computeSnapshot(ctx);

        ComponentName smallComp = new ComponentName(ctx, SirajSmallWidgetProvider.class);
        int[] smallIds = mgr.getAppWidgetIds(smallComp);
        if (smallIds != null && smallIds.length > 0) {
            RemoteViews smallViews = buildSmallViews(ctx, snap);
            mgr.updateAppWidget(smallIds, smallViews);
        }

        ComponentName mediumComp = new ComponentName(ctx, SirajMediumWidgetProvider.class);
        int[] mediumIds = mgr.getAppWidgetIds(mediumComp);
        if (mediumIds != null && mediumIds.length > 0) {
            RemoteViews mediumViews = buildMediumViews(ctx, snap);
            mgr.updateAppWidget(mediumIds, mediumViews);
        }
    }

    public static boolean hasAnyWidget(Context ctx) {
        return getWidgetCount(ctx, SirajSmallWidgetProvider.class)
            + getWidgetCount(ctx, SirajMediumWidgetProvider.class) > 0;
    }

    public static int getWidgetCount(Context ctx, Class<?> providerClass) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, providerClass));
        return ids != null ? ids.length : 0;
    }

    private static RemoteViews buildSmallViews(Context ctx, SirajWidgetStore.Snapshot snap) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_siraj_small);
        views.setInt(R.id.widget_root, "setBackgroundResource", snap.bgRes);
        views.setTextViewText(R.id.widget_small_badge, snap.smallStatusText);
        views.setInt(R.id.widget_small_badge, "setBackgroundResource", snap.pillRes);
        views.setTextColor(R.id.widget_small_badge, snap.pillTextColor);
        views.setImageViewResource(R.id.widget_lantern, snap.lanternRes);
        views.setImageViewResource(R.id.widget_streak_icon, snap.iconRes);
        views.setTextViewText(R.id.widget_streak_count, snap.streakCountText);
        views.setTextViewText(R.id.widget_streak_unit, snap.streakUnitText);
        views.setOnClickPendingIntent(R.id.widget_root, buildLaunchIntent(ctx, 1101));
        return views;
    }

    private static RemoteViews buildMediumViews(Context ctx, SirajWidgetStore.Snapshot snap) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_siraj_medium);
        views.setInt(R.id.widget_root, "setBackgroundResource", snap.bgRes);
        views.setImageViewResource(R.id.widget_lantern, snap.lanternRes);
        views.setImageViewResource(R.id.widget_streak_icon, snap.iconRes);
        views.setTextViewText(R.id.widget_brand, "منصة سراج");
        views.setTextColor(R.id.widget_brand, snap.brandTextColor);
        views.setTextViewText(R.id.widget_streak_count, snap.streakCountText);
        views.setTextViewText(R.id.widget_streak_unit, snap.streakUnitText);
        views.setTextViewText(R.id.widget_badge, snap.badgeText);
        views.setInt(R.id.widget_badge, "setBackgroundResource", snap.pillRes);
        views.setTextColor(R.id.widget_badge, snap.pillTextColor);
        views.setTextViewText(R.id.widget_subtitle, snap.subtitleText);
        views.setTextColor(R.id.widget_subtitle, snap.accentTextColor);

        for (int i = 0; i < 7; i++) {
            int dotRes;
            if (snap.weeklyDone[i]) {
                dotRes = R.drawable.widget_day_done;
            } else if (i == 6) {
                dotRes = snap.todayDotRes;
            } else {
                dotRes = R.drawable.widget_day_missed;
            }
            views.setImageViewResource(DAY_DOT_IDS[i], dotRes);
            views.setTextViewText(DAY_LABEL_IDS[i], snap.weeklyLabels[i]);
            views.setTextColor(DAY_LABEL_IDS[i], i == 6 ? snap.brandTextColor : 0xFFC8D6CF);
        }

        views.setOnClickPendingIntent(R.id.widget_root, buildLaunchIntent(ctx, 1102));
        return views;
    }

    private static PendingIntent buildLaunchIntent(Context ctx, int requestCode) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra(EXTRA_TARGET_PATH, DEFAULT_ROUTE);
        return PendingIntent.getActivity(
            ctx,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}