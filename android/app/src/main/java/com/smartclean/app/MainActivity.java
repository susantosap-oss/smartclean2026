package com.smartclean.app;

import android.Manifest;
import android.app.AppOpsManager;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.coordinatorlayout.widget.CoordinatorLayout;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import com.smartclean.app.plugins.FileCleanerPlugin;
import com.smartclean.app.plugins.MemoryBoosterPlugin;
import com.smartclean.app.plugins.DuplicateFinderPlugin;
import com.smartclean.app.plugins.AppManagerPlugin;
import com.smartclean.app.plugins.SecurityPlugin;
import com.smartclean.app.plugins.AppUpdatePlugin;
import com.smartclean.app.plugins.BillingManagerPlugin;
import com.smartclean.app.security.EntitlementGuard;
import com.smartclean.app.security.TrialGuard;
import com.smartclean.app.service.NotificationService;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileCleanerPlugin.class);
        registerPlugin(MemoryBoosterPlugin.class);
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

        requestLegacyStoragePermission();
        setupBackButton();
        setupEdgeToEdgeInsets();
        setupAds();
    }

    // ─── AdMob (Free-tier banner) ──────────────────────────────────────────────
    // Real Ad Unit ID belongs only to the "prod" flavor's release build — every other
    // build (unlocked/debugbetatest, or any debug build) loads Google's official test
    // banner instead, so QA/beta devices never generate real ad impressions/clicks
    // against the live AdMob account (that pattern is what gets accounts flagged for
    // invalid traffic).
    private static final String TEST_BANNER_AD_UNIT_ID = "ca-app-pub-3940256099942544/6300978111";
    private static final String PROD_BANNER_AD_UNIT_ID = "ca-app-pub-2214589251385894/1508601284";

    private AdView adView;
    private ConsentInformation consentInformation;
    private boolean consentRequested = false;
    private boolean mobileAdsInitialized = false;
    private boolean adsWanted = false;
    // The AdView refreshes itself once loaded; this stops the 2-3 overlapping loadAd() calls
    // (setupAds, JS setEntitlement, consent callback) that every launch used to fire.
    private boolean bannerRequested = false;
    // Last UMP / banner failure, surfaced through the hidden diagnostics line in Advanced —
    // the only way to see why consent failed on a tester's phone without adb.
    private String consentError = "";
    private String adLoadError = "";

    private void setupAds() {
        // Built in code, not XML: an XML AdView without app:adUnitId paints AdMob's red
        // "Required XML attribute adUnitId was missing" box, and the unit ID differs per build.
        View webViewInLayout = findViewById(R.id.webview);
        if (webViewInLayout == null || !(webViewInLayout.getParent() instanceof CoordinatorLayout)) return;
        boolean useRealAds = !BuildConfig.DEBUG && !BuildConfig.IS_UNLOCKED_TEST_BUILD;
        adView = new AdView(this);
        adView.setAdSize(AdSize.BANNER);
        adView.setAdUnitId(useRealAds ? PROD_BANNER_AD_UNIT_ID : TEST_BANNER_AD_UNIT_ID);
        adView.setVisibility(View.GONE); // updateAdVisibility() reveals it for Free users
        CoordinatorLayout.LayoutParams lp = new CoordinatorLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        ((CoordinatorLayout) webViewInLayout.getParent()).addView(adView, lp);
        ViewCompat.requestApplyInsets(getWindow().getDecorView()); // picks up the bottom margin
        adView.setAdListener(new AdListener() {
            @Override public void onAdLoaded() { adLoadError = ""; }
            @Override public void onAdFailedToLoad(LoadAdError e) {
                bannerRequested = false; // let the next updateAdVisibility()/onResume path retry
                adLoadError = e.getCode() + " " + e.getMessage();
                Log.w("SmartCleanAds", "banner failed: " + adLoadError);
            }
        });
        consentInformation = UserMessagingPlatform.getConsentInformation(this);
        // Read the persisted native entitlement (EntitlementGuard) directly rather than
        // waiting for the WebView's JS to call setEntitlement() again on this launch —
        // avoids a Pro user seeing the banner flash visible for a moment before it hides.
        updateAdVisibility(new EntitlementGuard(this).isPro());
    }

    // Called by SecurityPlugin.setEntitlement() — the same single source of truth already
    // used to gate every other Free/Pro-locked feature — so the ad shows/hides in lockstep
    // with the rest of the app instead of drifting out of sync on its own logic.
    public void updateAdVisibility(boolean isPro) {
        if (adView == null) return;
        runOnUiThread(() -> {
            adsWanted = !isPro;
            if (isPro) {
                adView.setVisibility(View.GONE);
            } else {
                adView.setVisibility(View.VISIBLE);
                gatherConsent();
                loadBannerIfAllowed();
            }
        });
    }

    // ─── Ad consent (Google UMP — GDPR/EEA/UK/CH) ─────────────────────────────
    // AdMob requires consent from a Google-certified CMP before serving ads to users in the
    // EEA/UK/Switzerland. UMP decides by the device's location whether a form is needed —
    // outside those regions (e.g. Indonesia) no form is shown and canRequestAds() is true
    // immediately. Only Free users are asked: Pro never sees ads, so a consent prompt there
    // would just be friction. The form itself (text, languages) is configured in AdMob →
    // Privacy & messaging, not here.
    private void gatherConsent() {
        if (consentRequested || consentInformation == null) return;
        consentRequested = true;
        Log.i("SmartCleanAds", "consent: requesting info update");
        ConsentRequestParameters params = new ConsentRequestParameters.Builder().build();
        consentInformation.requestConsentInfoUpdate(this, params,
                () -> {
                    Log.i("SmartCleanAds", "consent: info ok, " + getAdDiagnostics());
                    UserMessagingPlatform.loadAndShowConsentFormIfRequired(this, formError -> {
                        if (formError != null) {
                            consentError = "form " + formError.getErrorCode() + " " + formError.getMessage();
                            consentRequested = false; // retry on the next onResume()
                        } else {
                            consentError = "";
                        }
                        Log.i("SmartCleanAds", "consent: form done, " + getAdDiagnostics());
                        pushPrivacyOptionsVisibility();
                        loadBannerIfAllowed();
                    });
                },
                requestError -> {
                    // e.g. no network yet on a cold start — without this, consent was never
                    // asked again until the app process was restarted.
                    consentError = "info " + requestError.getErrorCode() + " " + requestError.getMessage();
                    consentRequested = false;
                    Log.w("SmartCleanAds", "consent: info failed, " + getAdDiagnostics());
                    loadBannerIfAllowed();
                });
    }

    public String getAdDiagnostics() {
        if (consentInformation == null) return "ads not set up";
        return "consent=" + consentInformation.getConsentStatus()
                + " canRequestAds=" + consentInformation.canRequestAds()
                + " privacyOptions=" + consentInformation.getPrivacyOptionsRequirementStatus()
                + " adsWanted=" + adsWanted
                + " sdk=" + Build.VERSION.SDK_INT
                + (consentError.isEmpty() ? "" : " | consentErr: " + consentError)
                + (adLoadError.isEmpty() ? "" : " | adErr: " + adLoadError);
    }

    // Consent given on a previous launch lets the banner start right away, without waiting
    // for this launch's consent-info network round-trip.
    private void loadBannerIfAllowed() {
        if (!adsWanted || bannerRequested || consentInformation == null || !consentInformation.canRequestAds()) return;
        bannerRequested = true;
        if (!mobileAdsInitialized) {
            mobileAdsInitialized = true;
            MobileAds.initialize(this, status -> {});
        }
        adView.loadAd(new AdRequest.Builder().build());
    }

    // Users the consent form applies to must be able to change their choice later — the
    // "Ad privacy" row in Advanced is shown only when UMP says so.
    public boolean isPrivacyOptionsRequired() {
        return consentInformation != null
                && consentInformation.getPrivacyOptionsRequirementStatus()
                   == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
    }

    public void showPrivacyOptions(Runnable onDismissed) {
        runOnUiThread(() -> UserMessagingPlatform.showPrivacyOptionsForm(this, formError -> {
            loadBannerIfAllowed();
            onDismissed.run();
        }));
    }

    private void pushPrivacyOptionsVisibility() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        String js = "window.setAdPrivacyRowVisible && window.setAdPrivacyRowVisible(" + isPrivacyOptionsRequired() + ");";
        webView.post(() -> webView.evaluateJavascript(js, null));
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
            // an extra empty band under the bottom nav and floated the ad banner above its slot.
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
        // Keep the banner above the gesture/nav bar, inside the slot the CSS reserves
        // (--ad-h = 56px + --safe-bottom).
        if (adView != null && adView.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
            ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) adView.getLayoutParams();
            if (mlp.bottomMargin != bottomOverlap) {
                mlp.bottomMargin = bottomOverlap;
                adView.setLayoutParams(mlp);
            }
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

    // Each special-access Settings screen is attempted at most ONCE per app process
    // (tracked by these flags), not re-launched on every resume — otherwise a user who
    // opens the screen and presses back without granting would get bounced straight back
    // into it forever. onResume() (rather than onCreate()) is what lets the two prompts
    // run in sequence: the first attempt below returns before touching the second, so
    // the second one only fires on the NEXT resume — i.e. after the user has actually
    // come back from the first Settings screen — instead of both launching back-to-back
    // from onCreate() with no time for the first to appear (confirmed on-device:
    // AppManageExternalStorageActivity took over UsageAccessSettingsActivity ~80ms after
    // it started, fighting for focus).
    private boolean manageStoragePromptShown = false;
    private boolean usageAccessPromptShown   = false;

    @Override
    public void onResume() {
        super.onResume();
        if (TrialGuard.isExpired(this)) {
            blockExpiredTrial();
            return;
        }
        NotificationService.requestRebindAsync(this);
        if (adsWanted) {
            gatherConsent();        // no-op unless the last consent attempt failed
            loadBannerIfAllowed();  // no-op unless the last banner load failed
        }
        if (!manageStoragePromptShown) {
            manageStoragePromptShown = true;
            if (!requestManageStoragePermission()) return; // Settings screen just launched — sequence the next one on the following resume
        }
        if (!usageAccessPromptShown) {
            usageAccessPromptShown = true;
            requestUsageAccessPermission();
        }
        if (adView != null) adView.resume();
    }

    @Override
    public void onPause() {
        if (adView != null) adView.pause();
        super.onPause();
    }

    @Override
    public void onDestroy() {
        if (adView != null) adView.destroy();
        super.onDestroy();
    }

    // Android 6-10 (API 23-29) gate raw filesystem access (Environment.getExternalStorageDirectory())
    // behind the dangerous READ/WRITE_EXTERNAL_STORAGE runtime permission. Without this request the
    // permission stays denied by default, so every scan under external storage (temp files, WhatsApp
    // database backups, junk/ads, orphaned app data) silently returns 0 and "Clean Now" can't delete
    // anything either. Android 11+ uses MANAGE_EXTERNAL_STORAGE instead (requestManageStoragePermission).
    private static final int STORAGE_PERMISSION_REQUEST_CODE = 1001;

    private void requestLegacyStoragePermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return;
        boolean readGranted = ContextCompat.checkSelfPermission(this,
                Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        boolean writeGranted = ContextCompat.checkSelfPermission(this,
                Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        if (!readGranted || !writeGranted) {
            ActivityCompat.requestPermissions(this, new String[]{
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
            }, STORAGE_PERMISSION_REQUEST_CODE);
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

    // Returns true once granted (or not applicable below API 30) so onResume() knows it's
    // safe to move on to the next permission check instead of firing both at once.
    private boolean requestManageStoragePermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return true;
        if (android.os.Environment.isExternalStorageManager()) return true;
        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
        intent.setData(Uri.parse("package:" + getPackageName()));
        try { startActivity(intent); } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
        }
        return false;
    }

    private void requestUsageAccessPermission() {
        try {
            AppOpsManager aom = (AppOpsManager) getSystemService(APP_OPS_SERVICE);
            int mode = aom.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    android.os.Process.myUid(), getPackageName());
            if (mode != AppOpsManager.MODE_ALLOWED) {
                startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
            }
        } catch (Exception ignored) {}
    }
}
