package com.example.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
import com.example.app.R;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;

public final class SirajWidgetStore {
    private static final String PREFS_NAME = "siraj_widget_prefs";
    private static final String KEY_AUTH = "is_authenticated";
    private static final String KEY_STREAK = "streak";
    private static final String KEY_LONGEST = "longest_streak";
    private static final String KEY_TODAY_XP = "today_xp";
    private static final String KEY_DAILY_GOAL = "daily_goal_xp";
    private static final String KEY_FREEZE_COUNT = "freeze_count";
    private static final String KEY_COMPLETED_TODAY = "completed_today";
    private static final String KEY_FROZEN_TODAY = "frozen_today";
    private static final String KEY_DATE_KEY = "date_key";
    private static final String KEY_WEEKLY_MASK = "weekly_mask";
    private static final String KEY_PENDING_ROUTE = "pending_route";
    private static final String KEY_UPDATED_AT = "updated_at_ms";

    public enum State {
        SIGNED_OUT,
        COMPLETED,
        FROZEN,
        INACTIVE,
        CALM,
        WARNING,
        URGENT
    }

    public static final class Snapshot {
        public final State state;
        public final int streak;
        public final boolean[] weeklyDone;
        public final String[] weeklyLabels;
        public final int bgRes;
        public final int lanternRes;
        public final int iconRes;
        public final int pillRes;
        public final int pillTextColor;
        public final int brandTextColor;
        public final int accentTextColor;
        public final int todayDotRes;
        public final String streakCountText;
        public final String streakUnitText;
        public final String smallStatusText;
        public final String badgeText;
        public final String subtitleText;

        Snapshot(
            State state,
            int streak,
            boolean[] weeklyDone,
            String[] weeklyLabels,
            int bgRes,
            int lanternRes,
            int iconRes,
            int pillRes,
            int pillTextColor,
            int brandTextColor,
            int accentTextColor,
            int todayDotRes,
            String streakCountText,
            String streakUnitText,
            String smallStatusText,
            String badgeText,
            String subtitleText
        ) {
            this.state = state;
            this.streak = streak;
            this.weeklyDone = weeklyDone;
            this.weeklyLabels = weeklyLabels;
            this.bgRes = bgRes;
            this.lanternRes = lanternRes;
            this.iconRes = iconRes;
            this.pillRes = pillRes;
            this.pillTextColor = pillTextColor;
            this.brandTextColor = brandTextColor;
            this.accentTextColor = accentTextColor;
            this.todayDotRes = todayDotRes;
            this.streakCountText = streakCountText;
            this.streakUnitText = streakUnitText;
            this.smallStatusText = smallStatusText;
            this.badgeText = badgeText;
            this.subtitleText = subtitleText;
        }
    }

    private SirajWidgetStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveSyncedState(
        Context ctx,
        boolean isAuthenticated,
        int streak,
        int longestStreak,
        int todayXp,
        int dailyGoalXp,
        int freezeCount,
        boolean completedToday,
        boolean frozenToday,
        String dateKey,
        String weeklyMask
    ) {
        String safeDate = (dateKey != null && dateKey.matches("\\d{4}-\\d{2}-\\d{2}"))
            ? dateKey
            : todayLocalDateKey();
        String safeMask = normalizeMask(weeklyMask);
        prefs(ctx).edit()
            .putBoolean(KEY_AUTH, isAuthenticated)
            .putInt(KEY_STREAK, Math.max(0, streak))
            .putInt(KEY_LONGEST, Math.max(0, longestStreak))
            .putInt(KEY_TODAY_XP, Math.max(0, todayXp))
            .putInt(KEY_DAILY_GOAL, Math.max(1, dailyGoalXp))
            .putInt(KEY_FREEZE_COUNT, Math.max(0, freezeCount))
            .putBoolean(KEY_COMPLETED_TODAY, completedToday)
            .putBoolean(KEY_FROZEN_TODAY, frozenToday)
            .putString(KEY_DATE_KEY, safeDate)
            .putString(KEY_WEEKLY_MASK, safeMask)
            .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
            .apply();
    }

    public static void clearAuthState(Context ctx) {
        prefs(ctx).edit()
            .putBoolean(KEY_AUTH, false)
            .putInt(KEY_STREAK, 0)
            .putBoolean(KEY_COMPLETED_TODAY, false)
            .putBoolean(KEY_FROZEN_TODAY, false)
            .putString(KEY_WEEKLY_MASK, "0000000")
            .putString(KEY_DATE_KEY, todayLocalDateKey())
            .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
            .apply();
    }

    public static void savePendingRoute(Context ctx, String path) {
        if (path == null || !path.startsWith("/") || path.startsWith("//")) {
            return;
        }
        prefs(ctx).edit().putString(KEY_PENDING_ROUTE, path).apply();
    }

    public static String consumePendingRoute(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String route = p.getString(KEY_PENDING_ROUTE, null);
        if (route != null) {
            p.edit().remove(KEY_PENDING_ROUTE).apply();
        }
        return route;
    }

    public static Snapshot computeSnapshot(Context ctx) {
        SharedPreferences p = prefs(ctx);
        boolean isAuth = p.getBoolean(KEY_AUTH, false);
        int rawStreak = p.getInt(KEY_STREAK, 0);
        boolean rawDoneToday = p.getBoolean(KEY_COMPLETED_TODAY, false);
        boolean rawFrozenToday = p.getBoolean(KEY_FROZEN_TODAY, false);
        String syncedDate = p.getString(KEY_DATE_KEY, todayLocalDateKey());
        String rawMask = normalizeMask(p.getString(KEY_WEEKLY_MASK, "0000000"));

        Calendar now = Calendar.getInstance();
        String todayKey = formatDateKey(now);
        int hour = now.get(Calendar.HOUR_OF_DAY);
        long diffDays = daysBetween(syncedDate, todayKey);
        if (diffDays < 0) {
            diffDays = 0;
        }

        boolean doneToday = rawDoneToday;
        boolean frozenToday = rawFrozenToday;
        int effectiveStreak = rawStreak;
        String effectiveMask = rawMask;

        if (diffDays == 1) {
            doneToday = false;
            frozenToday = false;
            effectiveStreak = (rawDoneToday || rawFrozenToday) ? rawStreak : 0;
            effectiveMask = shiftMask(rawMask, 1);
        } else if (diffDays >= 2) {
            doneToday = false;
            frozenToday = false;
            effectiveStreak = 0;
            effectiveMask = shiftMask(rawMask, (int) Math.min(7, diffDays));
        }

        boolean[] weeklyDone = new boolean[7];
        String[] weeklyLabels = new String[7];
        for (int i = 0; i < 7; i++) {
            weeklyDone[i] = effectiveMask.charAt(i) == '1';
            Calendar dayCal = (Calendar) now.clone();
            dayCal.add(Calendar.DAY_OF_YEAR, i - 6);
            weeklyLabels[i] = arabicDayInitial(dayCal.get(Calendar.DAY_OF_WEEK));
        }
        if (doneToday) {
            weeklyDone[6] = true;
        }

        State state;
        if (!isAuth) {
            state = State.SIGNED_OUT;
        } else if (doneToday) {
            state = State.COMPLETED;
        } else if (frozenToday) {
            state = State.FROZEN;
        } else if (effectiveStreak <= 0) {
            state = State.INACTIVE;
        } else if (hour >= 21) {
            state = State.URGENT;
        } else if (hour >= 16) {
            state = State.WARNING;
        } else {
            state = State.CALM;
        }

        String countText = (state == State.SIGNED_OUT) ? "—" : String.valueOf(effectiveStreak);
        String unitText = (state == State.SIGNED_OUT) ? "سراج" : arabicStreakUnit(effectiveStreak);

        switch (state) {
            case COMPLETED:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_completed,
                    R.drawable.siraj_lantern_completed,
                    R.drawable.ic_widget_flame,
                    R.drawable.widget_pill_emerald,
                    0xFF6EE7B7, 0xFFF3D58D, 0xFFECFDF5,
                    R.drawable.widget_day_done,
                    countText, unitText,
                    "أُنير اليوم", "مُنجَز", "أحسنت! نُوِّر سراجك اليوم"
                );
            case FROZEN:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_frozen,
                    R.drawable.siraj_lantern_frozen,
                    R.drawable.ic_widget_shield,
                    R.drawable.widget_pill_blue,
                    0xFFBAE6FD, 0xFFBAE6FD, 0xFFE0F2FE,
                    R.drawable.widget_day_frozen,
                    countText, unitText,
                    "محمي اليوم", "محمي", "حُفظت سلسلتك اليوم بتجميد"
                );
            case WARNING:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_warning,
                    R.drawable.siraj_lantern_warning,
                    R.drawable.ic_widget_flame,
                    R.drawable.widget_pill_amber,
                    0xFFFDE68A, 0xFFF3D58D, 0xFFFEF3C7,
                    R.drawable.widget_day_pending,
                    countText, unitText,
                    "تبقّى القليل", "تذكير", "لا تدع سراجك ينطفئ اليوم"
                );
            case URGENT:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_urgent,
                    R.drawable.siraj_lantern_urgent,
                    R.drawable.ic_widget_flame,
                    R.drawable.widget_pill_red,
                    0xFFFECDD3, 0xFFFCA5A5, 0xFFFFE4E6,
                    R.drawable.widget_day_urgent,
                    countText, unitText,
                    "أدرِك يومك", "عاجل", "اقترب منتصف الليل — أدرِك وِردك"
                );
            case INACTIVE:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_inactive,
                    R.drawable.siraj_lantern_inactive,
                    R.drawable.ic_widget_spark,
                    R.drawable.widget_pill_teal,
                    0xFFF5E1A8, 0xFFEBD08A, 0xFFE6ECE8,
                    R.drawable.widget_day_pending,
                    countText, unitText,
                    "ابدأ اليوم", "بداية مباركة", "أنِر سراجك بدرس اليوم"
                );
            case SIGNED_OUT:
                return new Snapshot(
                    state, 0, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_inactive,
                    R.drawable.siraj_lantern_inactive,
                    R.drawable.ic_widget_spark,
                    R.drawable.widget_pill_slate,
                    0xFFEBD08A, 0xFFEBD08A, 0xFFE3EAE6,
                    R.drawable.widget_day_missed,
                    countText, unitText,
                    "افتح سراج", "دخول", "سجّل الدخول لمتابعة وِردك"
                );
            case CALM:
            default:
                return new Snapshot(
                    state, effectiveStreak, weeklyDone, weeklyLabels,
                    R.drawable.widget_bg_calm,
                    R.drawable.siraj_lantern_calm,
                    R.drawable.ic_widget_flame,
                    R.drawable.widget_pill_teal,
                    0xFFF5E1A8, 0xFFEBD08A, 0xFFE8F1EC,
                    R.drawable.widget_day_pending,
                    countText, unitText,
                    "وِرد اليوم", "جاهز", "جاهز لإتمام وِرد اليوم؟"
                );
        }
    }

    private static String normalizeMask(String mask) {
        if (mask == null || mask.length() != 7 || !mask.matches("[01]{7}")) {
            return "0000000";
        }
        return mask;
    }

    private static String shiftMask(String mask, int days) {
        if (days >= 7) {
            return "0000000";
        }
        StringBuilder sb = new StringBuilder(7);
        for (int i = days; i < 7; i++) {
            sb.append(mask.charAt(i));
        }
        while (sb.length() < 7) {
            sb.append('0');
        }
        return sb.toString();
    }

    private static String todayLocalDateKey() {
        return formatDateKey(Calendar.getInstance());
    }

    private static String formatDateKey(Calendar cal) {
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    private static long daysBetween(String fromKey, String toKey) {
        Long a = toUtcDayNumber(fromKey);
        Long b = toUtcDayNumber(toKey);
        if (a == null || b == null) {
            return 0;
        }
        return b - a;
    }

    private static Long toUtcDayNumber(String key) {
        if (key == null || !key.matches("\\d{4}-\\d{2}-\\d{2}")) {
            return null;
        }
        int y = Integer.parseInt(key.substring(0, 4));
        int m = Integer.parseInt(key.substring(5, 7));
        int d = Integer.parseInt(key.substring(8, 10));
        Calendar utc = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        utc.clear();
        utc.set(y, m - 1, d, 0, 0, 0);
        return utc.getTimeInMillis() / 86_400_000L;
    }

    private static String arabicDayInitial(int dayOfWeek) {
        switch (dayOfWeek) {
            case Calendar.SATURDAY: return "س";
            case Calendar.SUNDAY: return "ح";
            case Calendar.MONDAY: return "ن";
            case Calendar.TUESDAY: return "ث";
            case Calendar.WEDNESDAY: return "ر";
            case Calendar.THURSDAY: return "خ";
            case Calendar.FRIDAY: return "ج";
            default: return "·";
        }
    }

    private static String arabicStreakUnit(int streak) {
        if (streak <= 0) {
            return "أيام";
        }
        int mod100 = streak % 100;
        if (mod100 == 1) {
            return "يوم";
        }
        if (mod100 == 2) {
            return "يومان";
        }
        if (mod100 >= 3 && mod100 <= 10) {
            return "أيام";
        }
        return "يومًا";
    }
}