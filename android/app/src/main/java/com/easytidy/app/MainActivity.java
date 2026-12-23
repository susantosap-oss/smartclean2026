package com.easytidy.app;

import android.graphics.Color;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.easytidy.app.plugins.FileCleanerPlugin;
import com.easytidy.app.plugins.DeviceInfoPlugin;
import com.easytidy.app.plugins.DuplicateFinderPlugin;
import com.easytidy.app.plugins.AppManagerPlugin;
import com.easytidy.app.plugins.SecurityPlugin;
import com.easytidy.app.plugins.AppUpdatePlugin;
import com.easytidy.app.plugins.BillingManagerPlugin;
import com.easytidy.app.security.TrialGuard;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileCleanerPlugin.class);
        registerPlugin(DeviceInfoPlugin.class);
        registerPlugin(DuplicateFinderPlugin.class);
        registerPlugin(AppManagerPlugin.class);
        registerPlugin(SecurityPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(BillingManagerPlugin.class);
        super.onCreate(savedInstanceState);

        if (TrialGuard.isExpired(this)) {
            blockExpiredTrial();
            return;
        }

        // Storage access is asked by the WebView's Welcome screen, which explains why first.
        setupBackButton();
        setupEdgeToEdgeInsets();
    }

    // Android 15+ (targetSdk 36) forces edge-to-edge, and CSS env(safe-area-inset-*)
    // isn't reliably supported by every OEM's System WebView (seen bottom-nav still
    // colliding with the gesture bar on ColorOS/Oppo even with viewport-fit=cover set).
    // Reading the real inset in px straight from the platform and pushing it into the
    // page as CSS custom properties works regardless of the WebView's own safe-area
    // support — this is the source of truth; env() in style.css is just a fallback for
    // the brief moment before this first fires.
    private void setupEdgeToEdgeInsets() {
        View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            // Measured after layout: the bottom inset only matters where the content actually
            // extends under the nav bar (edge-to-edge, Android 15+). On older Android (e.g.
            // Oppo A5s, 8.1) the nav bar sits below the content, and using the raw inset left
            // an extra empty band under the bottom nav.
            root.post(() -> applyBottomInsets(root, bars.top, bars.bottom));
            return insets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private void applyBottomInsets(View root, int topInset, int bottomInset) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        int bottomOverlap = bottomInset;
        if (webView != null && webView.getHeight() > 0) {
            int[] loc = new int[2];
            webView.getLocationInWindow(loc);
            int contentBottom = loc[1] + webView.getHeight();
            bottomOverlap = Math.max(0, Math.min(bottomInset, contentBottom - (root.getHeight() - bottomInset)));
        }
        float density = getResources().getDisplayMetrics().density;
        if (webView != null) {
            String js = "document.documentElement.style.setProperty('--safe-top', '" + Math.round(topInset / density) + "px');"
                      + "document.documentElement.style.setProperty('--safe-bottom', '" + Math.round(bottomOverlap / density) + "px');";
            webView.evaluateJavascript(js, null);
        }
    }

    // ─── 14-day beta-test trial enforcement (debugbetatest flavor only) ───────
    // Replaces the loaded webview with a plain native "expired" screen (no app
    // functionality reachable from here) and immediately requests the app's own
    // uninstall via the system confirmation dialog — the closest a normal signed APK can
    // get to "auto-delete" on a non-rooted device without being a device-owner/MDM app,
    // since Android never lets an app silently uninstall itself without that one user tap.
    // Re-checked on every onResume() too, so an already-running app gets shut out the
    // moment the deadline passes, not just on a fresh launch.
    // onCreate() and the onResume() that immediately follows it both call this before
    // finishAffinity() actually tears the activity down — guard so the uninstall dialog
    // isn't requested twice back-to-back on a single launch.
    private boolean trialBlockHandled = false;

    private void blockExpiredTrial() {
        if (trialBlockHandled) return;
        trialBlockHandled = true;
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().stopLoading();
            getBridge().getWebView().loadUrl("about:blank");
        }

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#1a1a1a"));
        int pad = (int) (32 * getResources().getDisplayMetrics().density);
        layout.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Masa uji coba telah berakhir");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);

        TextView body = new TextView(this);
        body.setText("Beta test build ini sudah melewati batas 14 hari dan tidak dapat "
                + "digunakan lagi. Aplikasi akan meminta untuk dihapus dari perangkat ini.");
        body.setTextColor(Color.LTGRAY);
        body.setTextSize(14);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, pad / 2, 0, 0);

        layout.addView(title);
        layout.addView(body);
        setContentView(layout);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                finishAffinity();
            }
        });

        requestSelfUninstall();
    }

    private void requestSelfUninstall() {
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE);
            intent.setData(Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Exception ignored) {
            // No Package Installer available to handle ACTION_DELETE — the block screen
            // above still keeps the app unusable even if the uninstall prompt can't show.
        }
        // Whether the tester confirms or cancels that system dialog, this process should
        // not keep running as a usable app — finish so the next launch re-triggers the
        // exact same block+prompt instead of leaving anything interactive on screen.
        finishAffinity();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (TrialGuard.isExpired(this)) {
            blockExpiredTrial();
            return;
        }
    }

    private void setupBackButton() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "window.handleBackButton && window.handleBackButton()", null);
                }
            }
        });
    }
}
