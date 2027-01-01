package com.example.app;

import android.Manifest;
import android.animation.Animator;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.util.Locale;
import com.example.app.widget.SirajWidgetPlugin;
import com.example.app.update.SirajUpdatePlugin;
import com.example.app.widget.SirajWidgetRenderer;
import com.example.app.widget.SirajWidgetStore;
import android.content.pm.PackageManager;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.PathInterpolator;
import android.webkit.WebBackForwardList;
import android.webkit.WebHistoryItem;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final long BACK_PRESS_INTERVAL_MS = 2000L;
    private static final long MIN_SPLASH_MS = 950L;
    private static final long MAX_SPLASH_MS = 9000L;
    private static final long ERROR_DISMISS_DELAY_MS = 600L;
    private static final long SPLASH_FADE_MS = 420L;
    private static final long PERMISSIONS_DELAY_MS = 250L;
    private static final String STARTUP_PREFS_NAME = "siraj_startup_prefs";
    private static final String KEY_STARTUP_PERMS_REQUESTED = "startup_permissions_requested_v1";

    private ActivityResultLauncher<String[]> startupPermissionLauncher;
    private boolean pendingStartupPermissions = false;
    private boolean startupPermissionsAttempted = false;
    private static final int SIRAJ_SPLASH_BG = Color.parseColor("#022c22");

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<Animator> splashAnimators = new ArrayList<>();

    private long lastBackPressTime = 0L;
    private long splashStartTime = 0L;
    private boolean splashDismissed = false;
    private boolean dismissScheduled = false;

    private Toast exitToast;
    private FrameLayout splashOverlay;
    private FrameLayout cornerLayer;
    private FrameLayout medallionGroup;
    private LinearLayout titleBlock;
    private Runnable readyPollRunnable;
    private Runnable maxTimeoutRunnable;
    private Runnable dismissActionRunnable;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setOnExitAnimationListener(splashScreenView -> splashScreenView.remove());
        registerPlugin(SirajWidgetPlugin.class);
        registerPlugin(SirajUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        handleWidgetLaunchIntent(getIntent(), false);
        handleDeepLinkIntent(getIntent(), false);

        initStartupPermissionLauncher();

        getWindow().setBackgroundDrawable(new ColorDrawable(SIRAJ_SPLASH_BG));
        WebView initialWebView = getBridge() != null ? getBridge().getWebView() : null;
        if (initialWebView != null) {
            initialWebView.setBackgroundColor(SIRAJ_SPLASH_BG);
        }

        setupNativeSplashOverlay();
        registerSplashDismissTriggers();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (canNavigateBack(webView)) {
                    lastBackPressTime = 0L;
                    webView.goBack();
                    return;
                }

                long now = System.currentTimeMillis();
                if (now - lastBackPressTime <= BACK_PRESS_INTERVAL_MS) {
                    if (exitToast != null) {
                        exitToast.cancel();
                    }
                    finish();
                } else {
                    lastBackPressTime = now;
                    if (exitToast != null) {
                        exitToast.cancel();
                    }
                    exitToast = Toast.makeText(
                        MainActivity.this,
                        "اضغط مرة أخرى للخروج من التطبيق",
                        Toast.LENGTH_SHORT
                    );
                    exitToast.show();
                }
            }
        });
    }

    private void setupNativeSplashOverlay() {
        splashStartTime = System.currentTimeMillis();
        final Context ctx = this;
        DisplayMetrics dm = getResources().getDisplayMetrics();

        // Full-bleed root overlay whose edges match SIRAJ_SPLASH_BG (#022c22) seamlessly
        splashOverlay = new FrameLayout(ctx);
        splashOverlay.setClickable(true);
        splashOverlay.setFocusable(true);
        splashOverlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);

        GradientDrawable bg = new GradientDrawable();
        bg.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        bg.setColors(new int[] {
            Color.parseColor("#0b6349"),
            Color.parseColor("#053e2f"),
            SIRAJ_SPLASH_BG,
            SIRAJ_SPLASH_BG
        });
        bg.setGradientCenter(0.5f, 0.44f);
        bg.setGradientRadius(Math.max(dm.widthPixels * 0.95f, dm.heightPixels * 0.44f));
        splashOverlay.setBackground(bg);

        // 1. Slowly rotating double 8-point geometric rosette
        RosetteView rosetteView = new RosetteView(ctx);
        rosetteView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        int rosetteSize = Math.min(dp(ctx, 360), (int) (dm.widthPixels * 0.92f));
        FrameLayout.LayoutParams rosetteLp = new FrameLayout.LayoutParams(rosetteSize, rosetteSize, Gravity.CENTER);
        rosetteView.setTranslationY(-dp(ctx, 36));
        splashOverlay.addView(rosetteView, rosetteLp);

        // 2. Architectural golden corner frames respecting system bars / cutouts
        cornerLayer = new FrameLayout(ctx);
        cornerLayer.setAlpha(0f);
        cornerLayer.addView(buildCornerBracket(ctx, 24, 1, Color.argb(135, 230, 199, 109), true, true),
            new FrameLayout.LayoutParams(dp(ctx, 24), dp(ctx, 24), Gravity.TOP | Gravity.RIGHT));
        cornerLayer.addView(buildCornerBracket(ctx, 24, 1, Color.argb(135, 230, 199, 109), true, false),
            new FrameLayout.LayoutParams(dp(ctx, 24), dp(ctx, 24), Gravity.TOP | Gravity.LEFT));
        cornerLayer.addView(buildCornerBracket(ctx, 24, 1, Color.argb(135, 230, 199, 109), false, true),
            new FrameLayout.LayoutParams(dp(ctx, 24), dp(ctx, 24), Gravity.BOTTOM | Gravity.RIGHT));
        cornerLayer.addView(buildCornerBracket(ctx, 24, 1, Color.argb(135, 230, 199, 109), false, false),
            new FrameLayout.LayoutParams(dp(ctx, 24), dp(ctx, 24), Gravity.BOTTOM | Gravity.LEFT));
        splashOverlay.addView(cornerLayer, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        ViewCompat.setOnApplyWindowInsetsListener(cornerLayer, (v, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            v.setPadding(
                bars.left + dp(ctx, 18),
                bars.top + dp(ctx, 18),
                bars.right + dp(ctx, 18),
                bars.bottom + dp(ctx, 18)
            );
            return insets;
        });

        // 3. Medallion group — starts at exact vertical center matching Android 12+ splash icon
        medallionGroup = new FrameLayout(ctx);
        int groupSize = dp(ctx, 248);
        splashOverlay.addView(medallionGroup, new FrameLayout.LayoutParams(groupSize, groupSize, Gravity.CENTER));

        // Outer emerald ambient halo
        View haloView = new View(ctx);
        GradientDrawable haloBg = new GradientDrawable();
        haloBg.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        haloBg.setColors(new int[] {
            Color.argb(120, 16, 185, 129),
            Color.argb(56, 6, 95, 70),
            Color.argb(0, 2, 44, 34)
        });
        haloBg.setGradientRadius(dp(ctx, 124));
        haloView.setBackground(haloBg);
        haloView.setAlpha(0.65f);
        medallionGroup.addView(haloView, new FrameLayout.LayoutParams(groupSize, groupSize, Gravity.CENTER));

        // Warm amber-gold inner glow evoking the lit lantern ("سراج")
        View warmCoreView = new View(ctx);
        GradientDrawable warmBg = new GradientDrawable();
        warmBg.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        warmBg.setColors(new int[] {
            Color.argb(95, 245, 215, 142),
            Color.argb(32, 212, 175, 55),
            Color.argb(0, 212, 175, 55)
        });
        warmBg.setGradientRadius(dp(ctx, 94));
        warmCoreView.setBackground(warmBg);
        warmCoreView.setAlpha(0.55f);
        medallionGroup.addView(warmCoreView, new FrameLayout.LayoutParams(dp(ctx, 188), dp(ctx, 188), Gravity.CENTER));

        // Static champagne-gold hairline ring
        StaticRingView staticRingView = new StaticRingView(ctx);
        medallionGroup.addView(staticRingView, new FrameLayout.LayoutParams(dp(ctx, 176), dp(ctx, 176), Gravity.CENTER));

        // Rotating dual gold + emerald orbital arcs
        OrbitRingView orbitView = new OrbitRingView(ctx);
        orbitView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        medallionGroup.addView(orbitView, new FrameLayout.LayoutParams(dp(ctx, 176), dp(ctx, 176), Gravity.CENTER));

        // Dark emerald glass bezel hugging the pearl medallion
        View bezelView = new View(ctx);
        GradientDrawable bezelBg = new GradientDrawable();
        bezelBg.setShape(GradientDrawable.OVAL);
        bezelBg.setColor(Color.argb(226, 2, 44, 34));
        bezelBg.setStroke(Math.max(1, dp(ctx, 1)), Color.argb(145, 237, 208, 123));
        bezelView.setBackground(bezelBg);
        medallionGroup.addView(bezelView, new FrameLayout.LayoutParams(dp(ctx, 144), dp(ctx, 144), Gravity.CENTER));

        // Genuine Siraj pearl medallion logo
        ImageView logoView = new ImageView(ctx);
        logoView.setImageResource(R.drawable.splash_icon);
        logoView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        medallionGroup.addView(logoView, new FrameLayout.LayoutParams(dp(ctx, 148), dp(ctx, 148), Gravity.CENTER));

        // 4. Title + ornamental gold divider + subtitle + sleek GPU shimmer progress bar
        titleBlock = new LinearLayout(ctx);
        titleBlock.setOrientation(LinearLayout.VERTICAL);
        titleBlock.setGravity(Gravity.CENTER_HORIZONTAL);
        titleBlock.setAlpha(0f);
        titleBlock.setTranslationY(dp(ctx, 120));

        TextView titleView = new TextView(ctx);
        titleView.setText("سراج");
        titleView.setTextColor(Color.parseColor("#f7fcf9"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 40f);
        titleView.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        titleView.setGravity(Gravity.CENTER);
        titleView.setIncludeFontPadding(false);
        titleView.setShadowLayer(dp(ctx, 8), 0f, dp(ctx, 2), Color.argb(115, 16, 185, 129));
        titleBlock.addView(titleView, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // Symmetrical LTR ornamental gold divider
        LinearLayout divider = new LinearLayout(ctx);
        divider.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        divider.setOrientation(LinearLayout.HORIZONTAL);
        divider.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams dividerLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        dividerLp.topMargin = dp(ctx, 12);

        divider.addView(buildFadeLine(ctx, 56, 1.5f, new int[] {
            Color.argb(0, 230, 199, 109),
            Color.argb(150, 230, 199, 109),
            Color.argb(250, 245, 215, 142)
        }));
        divider.addView(buildSpacer(ctx, 7));
        divider.addView(buildDiamond(ctx, 3.5f, Color.argb(215, 237, 208, 123)));
        divider.addView(buildSpacer(ctx, 7));
        divider.addView(buildDiamond(ctx, 7f, Color.parseColor("#f5d78e")));
        divider.addView(buildSpacer(ctx, 7));
        divider.addView(buildDiamond(ctx, 3.5f, Color.argb(215, 237, 208, 123)));
        divider.addView(buildSpacer(ctx, 7));
        divider.addView(buildFadeLine(ctx, 56, 1.5f, new int[] {
            Color.argb(250, 245, 215, 142),
            Color.argb(150, 230, 199, 109),
            Color.argb(0, 230, 199, 109)
        }));
        titleBlock.addView(divider, dividerLp);

        TextView subtitleView = new TextView(ctx);
        subtitleView.setText("أكاديمية التعليم الإسلامي");
        subtitleView.setTextColor(Color.parseColor("#d8f1e5"));
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        subtitleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        subtitleView.setGravity(Gravity.CENTER);
        subtitleView.setShadowLayer(dp(ctx, 5), 0f, dp(ctx, 1), Color.argb(95, 0, 0, 0));
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(ctx, 12);
        titleBlock.addView(subtitleView, subLp);

        // Sleek indeterminate shimmer rail (pure GPU translationX)
        FrameLayout progressTrack = new FrameLayout(ctx);
        progressTrack.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        GradientDrawable trackBg = new GradientDrawable();
        trackBg.setShape(GradientDrawable.RECTANGLE);
        trackBg.setCornerRadius(dp(ctx, 2));
        trackBg.setColor(Color.argb(42, 255, 255, 255));
        progressTrack.setBackground(trackBg);
        progressTrack.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
        progressTrack.setClipToOutline(true);

        LinearLayout.LayoutParams trackLp = new LinearLayout.LayoutParams(dp(ctx, 168), dp(ctx, 3));
        trackLp.topMargin = dp(ctx, 26);

        View shimmerPill = new View(ctx);
        GradientDrawable pillBg = new GradientDrawable(
            GradientDrawable.Orientation.LEFT_RIGHT,
            new int[] {
                Color.argb(0, 52, 211, 153),
                Color.parseColor("#34d399"),
                Color.parseColor("#f5d78e"),
                Color.argb(0, 245, 215, 142)
            }
        );
        pillBg.setCornerRadius(dp(ctx, 2));
        shimmerPill.setBackground(pillBg);
        progressTrack.addView(shimmerPill, new FrameLayout.LayoutParams(
            dp(ctx, 64),
            dp(ctx, 3),
            Gravity.LEFT | Gravity.CENTER_VERTICAL
        ));
        titleBlock.addView(progressTrack, trackLp);

        splashOverlay.addView(titleBlock, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        ));

        ViewGroup contentRoot = findViewById(android.R.id.content);
        contentRoot.addView(splashOverlay, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        ViewCompat.requestApplyInsets(cornerLayer);

        // Smooth entrance choreography (no jump from Android 12+ centered splash icon)
        PathInterpolator easeOutQuint = new PathInterpolator(0.22f, 1f, 0.36f, 1f);
        medallionGroup.animate()
            .translationY(-dp(ctx, 68))
            .setStartDelay(80L)
            .setDuration(500L)
            .setInterpolator(easeOutQuint)
            .start();

        titleBlock.animate()
            .alpha(1f)
            .translationY(dp(ctx, 102))
            .setStartDelay(130L)
            .setDuration(480L)
            .setInterpolator(easeOutQuint)
            .start();

        cornerLayer.animate()
            .alpha(0.58f)
            .setStartDelay(120L)
            .setDuration(520L)
            .setInterpolator(easeOutQuint)
            .start();

        // Hardware-accelerated continuous ambient animations
        startInfiniteAnimator(createLinearSpin(rosetteView, 38000L));
        startInfiniteAnimator(createLinearSpin(orbitView, 3000L));
        startInfiniteAnimator(createPulse(haloView, View.SCALE_X, 0.92f, 1.07f, 1900L));
        startInfiniteAnimator(createPulse(haloView, View.SCALE_Y, 0.92f, 1.07f, 1900L));
        startInfiniteAnimator(createPulse(haloView, View.ALPHA, 0.48f, 0.95f, 1900L));
        startInfiniteAnimator(createPulse(warmCoreView, View.SCALE_X, 0.94f, 1.09f, 1650L));
        startInfiniteAnimator(createPulse(warmCoreView, View.SCALE_Y, 0.94f, 1.09f, 1650L));
        startInfiniteAnimator(createPulse(warmCoreView, View.ALPHA, 0.35f, 0.85f, 1650L));

        ObjectAnimator shimmerAnim = ObjectAnimator.ofFloat(
            shimmerPill,
            View.TRANSLATION_X,
            dp(ctx, 104),
            0f
        );
        shimmerAnim.setDuration(1080L);
        shimmerAnim.setRepeatCount(ValueAnimator.INFINITE);
        shimmerAnim.setRepeatMode(ValueAnimator.REVERSE);
        shimmerAnim.setInterpolator(new AccelerateDecelerateInterpolator());
        startInfiniteAnimator(shimmerAnim);
    }

    private void registerSplashDismissTriggers() {
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView webView) {
                    if (webView != null && isRealAppUrl(webView.getUrl())) {
                        scheduleDismissWhenFrameReady(webView, 160L);
                    }
                }

                @Override
                public void onReceivedError(WebView webView) {
                    scheduleDismissAfterMinDelay(ERROR_DISMISS_DELAY_MS);
                }
            });
        }

        // Fast readiness poller so we fade out right after real DOM content paints
        // instead of waiting for slow trailing analytics or off-screen images.
        readyPollRunnable = new Runnable() {
            @Override
            public void run() {
                if (splashDismissed || dismissScheduled || isFinishing() || isDestroyed()) {
                    return;
                }
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null && isRealAppUrl(wv.getUrl()) && wv.getProgress() >= 80) {
                    wv.evaluateJavascript(
                        "(function(){try{return document.readyState==='complete'||(document.readyState==='interactive'&&document.body&&document.body.innerText&&document.body.innerText.trim().length>20);}catch(e){return false;}})()",
                        value -> {
                            if ("true".equals(value)) {
                                scheduleDismissWhenFrameReady(wv, 120L);
                            }
                        }
                    );
                }
                mainHandler.postDelayed(this, 220L);
            }
        };
        mainHandler.postDelayed(readyPollRunnable, MIN_SPLASH_MS);

        // Hard safety timeout so the user is never stuck behind the splash screen
        maxTimeoutRunnable = this::dismissSplashOverlay;
        mainHandler.postDelayed(maxTimeoutRunnable, MAX_SPLASH_MS);
    }

    private boolean isRealAppUrl(String url) {
        return url != null
            && !url.isEmpty()
            && !"about:blank".equals(url)
            && !url.startsWith("data:")
            && !url.startsWith("chrome-error:");
    }

    private void scheduleDismissWhenFrameReady(final WebView webView, final long extraDelayMs) {
        mainHandler.post(() -> {
            if (splashDismissed || dismissScheduled || isFinishing() || isDestroyed()) {
                return;
            }
            dismissScheduled = true;
            if (readyPollRunnable != null) {
                mainHandler.removeCallbacks(readyPollRunnable);
            }

            long elapsed = System.currentTimeMillis() - splashStartTime;
            long waitMs = Math.max(extraDelayMs, MIN_SPLASH_MS - elapsed);

            dismissActionRunnable = () -> {
                if (splashDismissed || isFinishing() || isDestroyed()) {
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && webView != null) {
                    final Runnable fallback = this::dismissSplashOverlay;
                    mainHandler.postDelayed(fallback, 380L);
                    webView.postVisualStateCallback(System.nanoTime(), new WebView.VisualStateCallback() {
                        @Override
                        public void onComplete(long requestId) {
                            mainHandler.removeCallbacks(fallback);
                            dismissSplashOverlay();
                        }
                    });
                } else {
                    dismissSplashOverlay();
                }
            };
            mainHandler.postDelayed(dismissActionRunnable, waitMs);
        });
    }

    private void scheduleDismissAfterMinDelay(final long delayMs) {
        mainHandler.post(() -> {
            if (splashDismissed || dismissScheduled || isFinishing() || isDestroyed()) {
                return;
            }
            dismissScheduled = true;
            if (readyPollRunnable != null) {
                mainHandler.removeCallbacks(readyPollRunnable);
            }
            long elapsed = System.currentTimeMillis() - splashStartTime;
            long waitMs = Math.max(delayMs, MIN_SPLASH_MS - elapsed);
            dismissActionRunnable = this::dismissSplashOverlay;
            mainHandler.postDelayed(dismissActionRunnable, waitMs);
        });
    }

    private void dismissSplashOverlay() {
        mainHandler.post(() -> {
            if (splashDismissed || splashOverlay == null) {
                return;
            }
            splashDismissed = true;
            if (readyPollRunnable != null) {
                mainHandler.removeCallbacks(readyPollRunnable);
            }
            if (maxTimeoutRunnable != null) {
                mainHandler.removeCallbacks(maxTimeoutRunnable);
            }
            if (dismissActionRunnable != null) {
                mainHandler.removeCallbacks(dismissActionRunnable);
            }

            final FrameLayout overlay = splashOverlay;
            overlay.setClickable(false);
            overlay.setFocusable(false);
            overlay.animate()
                .alpha(0f)
                .scaleX(1.035f)
                .scaleY(1.035f)
                .setDuration(SPLASH_FADE_MS)
                .setInterpolator(new PathInterpolator(0.22f, 1f, 0.36f, 1f))
                .withEndAction(() -> {
                    stopSplashAnimators();
                    ViewGroup parent = (ViewGroup) overlay.getParent();
                    if (parent != null) {
                        parent.removeView(overlay);
                    }
                    splashOverlay = null;
                    scheduleStartupPermissionRequest();
                })
                .start();
        });
    }

    private void startInfiniteAnimator(Animator animator) {
        splashAnimators.add(animator);
        animator.start();
    }

    private void stopSplashAnimators() {
        for (Animator animator : splashAnimators) {
            animator.cancel();
        }
        splashAnimators.clear();
    }

    private static ObjectAnimator createLinearSpin(View target, long durationMs) {
        ObjectAnimator spin = ObjectAnimator.ofFloat(target, View.ROTATION, 0f, 360f);
        spin.setDuration(durationMs);
        spin.setRepeatCount(ValueAnimator.INFINITE);
        spin.setInterpolator(new LinearInterpolator());
        return spin;
    }

    private static ObjectAnimator createPulse(
        View target,
        android.util.Property<View, Float> prop,
        float fromVal,
        float toVal,
        long durationMs
    ) {
        ObjectAnimator anim = ObjectAnimator.ofFloat(target, prop, fromVal, toVal);
        anim.setDuration(durationMs);
        anim.setRepeatCount(ValueAnimator.INFINITE);
        anim.setRepeatMode(ValueAnimator.REVERSE);
        anim.setInterpolator(new AccelerateDecelerateInterpolator());
        return anim;
    }

    private static View buildCornerBracket(
        Context ctx,
        int sizeDp,
        int thicknessDp,
        int color,
        boolean isTop,
        boolean isRight
    ) {
        FrameLayout box = new FrameLayout(ctx);
        int thickPx = Math.max(1, dp(ctx, thicknessDp));
        View horiz = new View(ctx);
        horiz.setBackgroundColor(color);
        box.addView(horiz, new FrameLayout.LayoutParams(
            dp(ctx, sizeDp),
            thickPx,
            (isTop ? Gravity.TOP : Gravity.BOTTOM) | (isRight ? Gravity.RIGHT : Gravity.LEFT)
        ));
        View vert = new View(ctx);
        vert.setBackgroundColor(color);
        box.addView(vert, new FrameLayout.LayoutParams(
            thickPx,
            dp(ctx, sizeDp),
            (isTop ? Gravity.TOP : Gravity.BOTTOM) | (isRight ? Gravity.RIGHT : Gravity.LEFT)
        ));
        return box;
    }

    private static View buildFadeLine(Context ctx, int widthDp, float heightDp, int[] colors) {
        View line = new View(ctx);
        GradientDrawable gd = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, colors);
        gd.setCornerRadius(dp(ctx, 1));
        line.setBackground(gd);
        line.setLayoutParams(new LinearLayout.LayoutParams(dp(ctx, widthDp), Math.max(1, dpf(ctx, heightDp))));
        return line;
    }

    private static View buildDiamond(Context ctx, float sizeDp, int color) {
        View diamond = new View(ctx);
        diamond.setBackgroundColor(color);
        diamond.setRotation(45f);
        int px = Math.max(2, dpf(ctx, sizeDp));
        diamond.setLayoutParams(new LinearLayout.LayoutParams(px, px));
        return diamond;
    }

    private static View buildSpacer(Context ctx, int widthDp) {
        View spacer = new View(ctx);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(dp(ctx, widthDp), 1));
        return spacer;
    }

    private static int dp(Context ctx, int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            ctx.getResources().getDisplayMetrics()
        ));
    }

    private static int dpf(Context ctx, float value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            ctx.getResources().getDisplayMetrics()
        ));
    }

    private static final class RosetteView extends View {
        private final Paint goldPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint emeraldPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint dashedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF squareRect = new RectF();
        private float cx;
        private float cy;
        private float outerR;
        private float innerR;
        private float cornerR;

        RosetteView(Context context) {
            super(context);
            goldPaint.setStyle(Paint.Style.STROKE);
            goldPaint.setColor(Color.argb(40, 232, 200, 108));
            goldPaint.setStrokeWidth(Math.max(1f, dpf(context, 0.9f)));

            emeraldPaint.setStyle(Paint.Style.STROKE);
            emeraldPaint.setColor(Color.argb(30, 110, 231, 183));
            emeraldPaint.setStrokeWidth(Math.max(1f, dpf(context, 0.8f)));

            dashedPaint.setStyle(Paint.Style.STROKE);
            dashedPaint.setColor(Color.argb(26, 110, 231, 183));
            dashedPaint.setStrokeWidth(Math.max(1f, dpf(context, 0.9f)));
            float dash = Math.max(2f, dpf(context, 2.5f));
            float gap = Math.max(4f, dpf(context, 8f));
            dashedPaint.setPathEffect(new DashPathEffect(new float[] { dash, gap }, 0f));

            cornerR = dpf(context, 3f);
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            cx = w / 2f;
            cy = h / 2f;
            float base = Math.min(w, h);
            float halfSide = base * 0.285f;
            squareRect.set(cx - halfSide, cy - halfSide, cx + halfSide, cy + halfSide);
            innerR = base * 0.395f;
            outerR = base * 0.455f;
        }

        @Override
        protected void onDraw(Canvas canvas) {
            canvas.drawRoundRect(squareRect, cornerR, cornerR, goldPaint);
            canvas.save();
            canvas.rotate(45f, cx, cy);
            canvas.drawRoundRect(squareRect, cornerR, cornerR, goldPaint);
            canvas.restore();
            canvas.drawCircle(cx, cy, innerR, emeraldPaint);
            canvas.drawCircle(cx, cy, outerR, dashedPaint);
        }
    }

    private static final class StaticRingView extends View {
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float cx;
        private float cy;
        private float radius;

        StaticRingView(Context context) {
            super(context);
            ringPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setColor(Color.argb(86, 237, 208, 123));
            ringPaint.setStrokeWidth(Math.max(1f, dpf(context, 1.1f)));
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            cx = w / 2f;
            cy = h / 2f;
            radius = Math.min(w, h) * 0.4545f;
        }

        @Override
        protected void onDraw(Canvas canvas) {
            canvas.drawCircle(cx, cy, radius, ringPaint);
        }
    }

    private static final class OrbitRingView extends View {
        private final Paint goldArc = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint emeraldArc = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcRect = new RectF();

        OrbitRingView(Context context) {
            super(context);
            goldArc.setStyle(Paint.Style.STROKE);
            goldArc.setStrokeCap(Paint.Cap.ROUND);
            goldArc.setColor(Color.parseColor("#edd07b"));
            goldArc.setStrokeWidth(Math.max(2f, dpf(context, 2.4f)));

            emeraldArc.setStyle(Paint.Style.STROKE);
            emeraldArc.setStrokeCap(Paint.Cap.ROUND);
            emeraldArc.setColor(Color.argb(198, 110, 231, 183));
            emeraldArc.setStrokeWidth(Math.max(1.5f, dpf(context, 1.8f)));
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            float cx = w / 2f;
            float cy = h / 2f;
            float r = Math.min(w, h) * 0.4545f;
            arcRect.set(cx - r, cy - r, cx + r, cy + r);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            canvas.drawArc(arcRect, -90f, 88f, false, goldArc);
            canvas.drawArc(arcRect, 90f, 52f, false, emeraldArc);
        }
    }

    private boolean canNavigateBack(WebView webView) {
        if (webView == null || !webView.canGoBack()) {
            return false;
        }
        WebBackForwardList history = webView.copyBackForwardList();
        int prevIndex = history.getCurrentIndex() - 1;
        if (prevIndex < 0) {
            return false;
        }
        WebHistoryItem prevItem = history.getItemAtIndex(prevIndex);
        if (prevItem == null) {
            return false;
        }
        String prevUrl = prevItem.getUrl();
        return prevUrl != null && !prevUrl.isEmpty() && !"about:blank".equals(prevUrl);
    }

    private void initStartupPermissionLauncher() {
        startupPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            result -> notifyWebPermissionsDone()
        );
    }

    private void scheduleStartupPermissionRequest() {
        mainHandler.postDelayed(this::tryLaunchStartupPermissions, PERMISSIONS_DELAY_MS);
    }

    private List<String> buildMissingStartupPermissions() {
        List<String> missing = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                missing.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.RECORD_AUDIO);
        }
        return missing;
    }

    private void tryLaunchStartupPermissions() {
        if (startupPermissionsAttempted || isFinishing() || isDestroyed() || splashOverlay != null) {
            return;
        }
        if (!getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED) || !hasWindowFocus()) {
            pendingStartupPermissions = true;
            return;
        }

        SharedPreferences prefs = getSharedPreferences(STARTUP_PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_STARTUP_PERMS_REQUESTED, false)) {
            pendingStartupPermissions = false;
            startupPermissionsAttempted = true;
            return;
        }

        List<String> missing = buildMissingStartupPermissions();
        if (missing.isEmpty()) {
            prefs.edit().putBoolean(KEY_STARTUP_PERMS_REQUESTED, true).apply();
            pendingStartupPermissions = false;
            startupPermissionsAttempted = true;
            notifyWebPermissionsDone();
            return;
        }

        pendingStartupPermissions = false;
        startupPermissionsAttempted = true;
        prefs.edit().putBoolean(KEY_STARTUP_PERMS_REQUESTED, true).apply();
        startupPermissionLauncher.launch(missing.toArray(new String[0]));
    }

    private void notifyWebPermissionsDone() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            return;
        }
        boolean notifGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        boolean micGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        final String js = "window.dispatchEvent(new CustomEvent('siraj:native-permissions-done',{detail:{notifications:"
            + notifGranted + ",microphone:" + micGranted + "}}));";
        mainHandler.post(() -> {
            if (!isFinishing() && !isDestroyed()) {
                wv.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && pendingStartupPermissions && !startupPermissionsAttempted) {
            mainHandler.postDelayed(this::tryLaunchStartupPermissions, 200L);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetLaunchIntent(intent, true);
        handleDeepLinkIntent(intent, true);
    }

    private void handleWidgetLaunchIntent(Intent intent, boolean dispatchToWeb) {
        if (intent == null) {
            return;
        }
        String target = intent.getStringExtra(SirajWidgetRenderer.EXTRA_TARGET_PATH);
        if (target == null || !target.startsWith("/") || target.startsWith("//")) {
            return;
        }
        intent.removeExtra(SirajWidgetRenderer.EXTRA_TARGET_PATH);
        SirajWidgetStore.savePendingRoute(this, target);
        if (dispatchToWeb) {
            final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv != null) {
                final String safePath = target.replace("\\", "\\\\").replace("'", "\\'");
                final String js = "window.dispatchEvent(new CustomEvent('siraj:widget-navigate',{detail:{path:'"
                    + safePath + "'}}));";
                mainHandler.post(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        wv.evaluateJavascript(js, null);
                    }
                });
            }
        }
    }

    private void handleDeepLinkIntent(Intent intent, boolean isWarmStart) {
        String targetUrl = extractAllowedAppLinkUrl(intent);
        if (targetUrl == null) {
            return;
        }
        // Prevent replaying the same deep link if the activity is recreated
        intent.setData(null);

        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            return;
        }
        mainHandler.post(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            if (!isWarmStart) {
                wv.stopLoading();
            }
            wv.loadUrl(targetUrl);
        });
    }

    private String extractAllowedAppLinkUrl(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return null;
        }
        Uri uri = intent.getData();
        if (uri == null) {
            return null;
        }
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || !"https".equalsIgnoreCase(scheme)) {
            return null;
        }
        String lowerHost = host.toLowerCase(Locale.ROOT);
        if (!"www.syraj.me".equals(lowerHost) && !"syraj.me".equals(lowerHost)) {
            return null;
        }
        String encodedPath = uri.getEncodedPath();
        if (encodedPath == null || encodedPath.isEmpty()) {
            encodedPath = "/";
        }
        if (!encodedPath.startsWith("/") || encodedPath.startsWith("//") || encodedPath.contains("\\")) {
            return null;
        }
        String decodedPath = uri.getPath();
        String checkPath = (decodedPath == null || decodedPath.isEmpty() ? "/" : decodedPath).toLowerCase(Locale.ROOT);
        if (checkPath.equals("/downloads") || checkPath.startsWith("/downloads/")
            || checkPath.equals("/api") || checkPath.startsWith("/api/")
            || checkPath.equals("/.well-known") || checkPath.startsWith("/.well-known/")
            || checkPath.equals("/offline") || checkPath.startsWith("/offline/")
            || checkPath.equals("/install-ios") || checkPath.startsWith("/install-ios/")) {
            return null;
        }
        StringBuilder normalized = new StringBuilder("https://www.syraj.me");
        normalized.append(encodedPath);
        String query = uri.getEncodedQuery();
        if (query != null && !query.isEmpty()) {
            normalized.append('?').append(query);
        }
        String fragment = uri.getEncodedFragment();
        if (fragment != null && !fragment.isEmpty()) {
            normalized.append('#').append(fragment);
        }
        return normalized.toString();
    }
    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        stopSplashAnimators();
        if (splashOverlay != null) {
            splashOverlay.animate().cancel();
            splashOverlay = null;
        }
        if (medallionGroup != null) {
            medallionGroup.animate().cancel();
            medallionGroup = null;
        }
        if (titleBlock != null) {
            titleBlock.animate().cancel();
            titleBlock = null;
        }
        if (cornerLayer != null) {
            cornerLayer.animate().cancel();
            cornerLayer = null;
        }
        if (exitToast != null) {
            exitToast.cancel();
            exitToast = null;
        }
        super.onDestroy();
    }
}
