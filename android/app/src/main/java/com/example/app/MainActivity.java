package com.example.app;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.webkit.WebBackForwardList;
import android.webkit.WebHistoryItem;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final long BACK_PRESS_INTERVAL_MS = 2000L;
    private static final int SIRAJ_SPLASH_BG = Color.parseColor("#022c22");
    private long lastBackPressTime = 0L;
    private Toast exitToast;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);

        getWindow().setBackgroundDrawable(new ColorDrawable(SIRAJ_SPLASH_BG));
        WebView initialWebView = getBridge() != null ? getBridge().getWebView() : null;
        if (initialWebView != null) {
            initialWebView.setBackgroundColor(SIRAJ_SPLASH_BG);
        }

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

    @Override
    public void onDestroy() {
        if (exitToast != null) {
            exitToast.cancel();
            exitToast = null;
        }
        super.onDestroy();
    }
}
