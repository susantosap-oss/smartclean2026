package com.smartclean.app.plugins;

import android.Manifest;
import android.app.Activity;
import android.app.AppOpsManager;
import android.app.usage.StorageStats;
import android.app.usage.StorageStatsManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Process;
import android.os.UserHandle;
import android.os.storage.StorageManager;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@CapacitorPlugin(
    name = "AppManager",
    permissions = {
        // Android 6-10 only — Android 11+ uses All Files Access (MANAGE_EXTERNAL_STORAGE) instead.
        @Permission(alias = "storage", strings = {
            Manifest.permission.READ_EXTERNAL_STORAGE,
            Manifest.permission.WRITE_EXTERNAL_STORAGE
        })
    }
)
public class AppManagerPlugin extends Plugin {

    private static final String TAG = "AppManagerPlugin";
    private static final long SIX_MONTHS_MS  = 180L * 24 * 3600 * 1000;
    private static final long SEVEN_DAYS_MS  = 7L   * 24 * 3600 * 1000;
    private static final long LOOKBACK_MS    = 2L * 365 * 24 * 3600 * 1000; // how far back to query usage stats

    // ─── Scan apps unused for 6+ months ───────────────────────────────────────
    @PluginMethod
    public void scanUnusedApps(PluginCall call) {
        new Thread(() -> {
            try {
                PackageManager pm = getContext().getPackageManager();
                String selfPkg = getContext().getPackageName();
                long now = System.currentTimeMillis();

                Map<String, Long> lastUsedMap = buildLastUsedMap(now);

                StorageStatsManager ssm = null;
                StorageManager sm = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ssm = (StorageStatsManager) getContext().getSystemService(Context.STORAGE_STATS_SERVICE);
                    sm  = (StorageManager) getContext().getSystemService(Context.STORAGE_SERVICE);
                }

                List<ApplicationInfo> installed = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                JSArray apps = new JSArray();

                for (ApplicationInfo app : installed) {
                    if (app.packageName.equals(selfPkg)) continue;
                    if ((app.flags & ApplicationInfo.FLAG_SYSTEM) != 0) continue;
                    if (pm.getLaunchIntentForPackage(app.packageName) == null) continue; // skip non-launchable components

                    long installedMs = 0;
                    try { installedMs = pm.getPackageInfo(app.packageName, 0).firstInstallTime; } catch (Exception ignored) {}
                    if (installedMs > 0 && (now - installedMs) < SEVEN_DAYS_MS) continue; // give freshly installed apps a chance

                    Long lastUsed = lastUsedMap.get(app.packageName);
                    boolean neverUsed = (lastUsed == null || lastUsed == 0);
                    long sinceUse = neverUsed ? (now - installedMs) : (now - lastUsed);
                    if (sinceUse < SIX_MONTHS_MS) continue;

                    long size = getAppSize(app, ssm, sm);

                    JSObject item = new JSObject();
                    item.put("pkg",         app.packageName);
                    item.put("name",        pm.getApplicationLabel(app).toString());
                    item.put("iconBase64",  getAppIconBase64(pm, app));
                    item.put("sizeBytes",   size);
                    item.put("lastUsedMs",  neverUsed ? 0 : lastUsed);
                    item.put("installedMs", installedMs);
                    item.put("neverUsed",   neverUsed);
                    apps.put(item);
                }

                JSObject res = new JSObject();
                res.put("apps", apps);
                call.resolve(res);
            } catch (Exception e) {
                Log.e(TAG, "scanUnusedApps", e);
                call.reject("scanUnusedApps error: " + e.getMessage());
            }
        }).start();
    }

    // ─── Uninstall a single app (system confirmation dialog) ─────────────────
    // Unused App Cleaner is entirely Pro-locked (PRO_LOCKED_CARDS.unused blocks the
    // accordion in JS) — gated here too so calling this method directly (skipping the JS
    // gate) can't uninstall apps on a Free install.
    @PluginMethod
    public void uninstallApp(PluginCall call) {
        String pkg = call.getString("packageName");
        if (pkg == null || pkg.isEmpty()) {
            call.reject("packageName is required");
            return;
        }
        if (!new com.smartclean.app.security.EntitlementGuard(getContext()).isFeatureAllowed("unused", 1, null)) {
            call.reject("PRO_REQUIRED");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE);
            intent.setData(Uri.parse("package:" + pkg));
            startActivityForResult(call, intent, "uninstallResult");
        } catch (Exception e) {
            call.reject("Uninstall error: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void uninstallResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject res = new JSObject();
        res.put("resultCode", result.getResultCode());
        // ACTION_DELETE reports RESULT_OK when the app was actually uninstalled.
        res.put("success", result.getResultCode() == android.app.Activity.RESULT_OK);
        call.resolve(res);
    }

    // ─── Open network settings (for Private DNS ad-block setup) ──────────────
    @PluginMethod
    public void openNetworkSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_WIRELESS_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (Exception e) {
            try {
                getContext().startActivity(new Intent(Settings.ACTION_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                call.resolve();
            } catch (Exception e2) {
                call.reject("Could not open settings: " + e2.getMessage());
            }
        }
    }

    // ─── Open Settings → Storage (so user can clear all-app cache via OS) ────
    @PluginMethod
    public void openStorageSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (Exception e) {
            try {
                getContext().startActivity(new Intent(Settings.ACTION_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                call.resolve();
            } catch (Exception e2) {
                call.reject("Could not open storage settings: " + e2.getMessage());
            }
        }
    }

    // ─── Open Telegram (its own Storage Usage screen clears the cache we can't reach) ─
    @PluginMethod
    public void openTelegram(PluginCall call) {
        String[] pkgs = { "org.telegram.messenger", "org.telegram.messenger.web" };
        for (String pkg : pkgs) {
            Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) continue;
            try {
                getContext().startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                call.resolve();
                return;
            } catch (Exception ignored) { }
        }
        call.reject("NOT_INSTALLED");
    }

    // ─── Build flavor (prod vs internal unlocked-test) ────────────────────────
    // Tells the JS side whether this install is the real "prod" release build (real
    // users start on the Free tier) or the internal-only "unlocked" QA build (see
    // android/app/build.gradle productFlavors) — so a fresh install of the QA build
    // starts fully unlocked for testing without a real purchase/toggle needed, while
    // the actual release build always starts as a normal Free-tier install.
    @PluginMethod
    public void getBuildFlavor(PluginCall call) {
        JSObject res = new JSObject();
        res.put("isUnlockedTestBuild", com.smartclean.app.BuildConfig.IS_UNLOCKED_TEST_BUILD);
        res.put("isTimeLimitedBuild", com.smartclean.app.security.TrialGuard.isTimeLimited());
        res.put("trialExpiryTimestampMs", com.smartclean.app.security.TrialGuard.expiryTimestampMs());
        res.put("trialDaysRemaining", com.smartclean.app.security.TrialGuard.daysRemaining(getContext()));
        call.resolve(res);
    }

    // ─── Keep screen on during long scan/clean operations ─────────────────────
    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        Activity activity = getActivity();
        if (activity == null) { call.reject("Activity tidak tersedia"); return; }
        activity.runOnUiThread(() -> {
            if (enabled) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
        call.resolve();
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    private Map<String, Long> buildLastUsedMap(long now) {
        Map<String, Long> map = new HashMap<>();
        try {
            UsageStatsManager usm = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
            long begin = now - LOOKBACK_MS;
            List<UsageStats> statsList = usm.queryUsageStats(UsageStatsManager.INTERVAL_BEST, begin, now);
            if (statsList != null) {
                for (UsageStats us : statsList) {
                    Long prev = map.get(us.getPackageName());
                    if (prev == null || us.getLastTimeUsed() > prev) {
                        map.put(us.getPackageName(), us.getLastTimeUsed());
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "buildLastUsedMap (Usage Access permission likely not granted)", e);
        }
        return map;
    }

    private long getAppSize(ApplicationInfo app, StorageStatsManager ssm, StorageManager sm) {
        if (ssm != null && sm != null) {
            try {
                UUID uuid = sm.getUuidForPath(new File(app.sourceDir));
                UserHandle user = Process.myUserHandle();
                StorageStats stats = ssm.queryStatsForPackage(uuid, app.packageName, user);
                return stats.getAppBytes() + stats.getDataBytes() + stats.getCacheBytes();
            } catch (Exception ignored) {}
        }
        try { return new File(app.sourceDir).length(); } catch (Exception e) { return 0; }
    }

    private String getAppIconBase64(PackageManager pm, ApplicationInfo app) {
        try {
            Drawable d = pm.getApplicationIcon(app);
            int size = 96;
            Bitmap bmp;
            if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) {
                bmp = Bitmap.createScaledBitmap(((BitmapDrawable) d).getBitmap(), size, size, true);
            } else {
                bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                d.setBounds(0, 0, size, size);
                d.draw(canvas);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 90, baos);
            return "data:image/png;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    // ─── Permissions (asked from the Welcome screen / on demand, never on launch) ──
    // These used to fire straight from MainActivity on first launch — the user landed in
    // the Android "All files access" Settings screen, then "Usage access", before seeing a
    // single word from SmartClean. Now the WebView explains first and calls these.
    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("storage", hasStorageAccess());
        res.put("usage", hasUsageAccess());
        // Android 11+ grants storage on a Settings screen (a toggle), not a dialog — the
        // Welcome screen tells the user what to switch on there.
        res.put("storageViaSettings", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        call.resolve(res);
    }

    @PluginMethod
    public void requestStorageAccess(PluginCall call) {
        if (hasStorageAccess()) { resolveGranted(call, true); return; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            try {
                startActivityForResult(call, intent, "storageSettingsResult");
            } catch (Exception e) {
                try {
                    startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), "storageSettingsResult");
                } catch (Exception e2) {
                    resolveGranted(call, false);
                }
            }
        } else if (storageDialogBlocked()) {
            // "Don't ask again" was ticked earlier: Android silently refuses to show the dialog
            // now, so Continue would do nothing. App info is the only place left to grant it.
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            try {
                startActivityForResult(call, intent, "storageSettingsResult");
            } catch (Exception e) {
                resolveGranted(call, false);
            }
        } else {
            getContext().getSharedPreferences(PERM_PREFS, Context.MODE_PRIVATE)
                    .edit().putBoolean(KEY_STORAGE_ASKED, true).apply();
            requestPermissionForAlias("storage", call, "storagePermissionResult");
        }
    }

    private static final String PERM_PREFS = "sc_permissions";
    private static final String KEY_STORAGE_ASKED = "storage_asked";

    // Asked before + no rationale allowed = the user picked "Don't ask again".
    private boolean storageDialogBlocked() {
        boolean askedBefore = getContext().getSharedPreferences(PERM_PREFS, Context.MODE_PRIVATE)
                .getBoolean(KEY_STORAGE_ASKED, false);
        return askedBefore && !getActivity().shouldShowRequestPermissionRationale(
                Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    // Settings screens always come back RESULT_CANCELED — re-check the real state instead.
    @ActivityCallback
    private void storageSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        resolveGranted(call, hasStorageAccess());
    }

    @PermissionCallback
    private void storagePermissionResult(PluginCall call) {
        resolveGranted(call, hasStorageAccess());
    }

    @PluginMethod
    public void requestUsageAccess(PluginCall call) {
        if (hasUsageAccess()) { resolveGranted(call, true); return; }
        try {
            startActivityForResult(call, new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS), "usageSettingsResult");
        } catch (Exception e) {
            resolveGranted(call, false);
        }
    }

    @ActivityCallback
    private void usageSettingsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        resolveGranted(call, hasUsageAccess());
    }

    private void resolveGranted(PluginCall call, boolean granted) {
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    private boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return Environment.isExternalStorageManager();
        return getPermissionState("storage") == PermissionState.GRANTED;
    }

    private boolean hasUsageAccess() {
        try {
            AppOpsManager aom = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            int mode = aom.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }
}
