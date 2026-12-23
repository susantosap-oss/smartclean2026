package com.easytidy.app.plugins;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;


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

    // ─── Build flavor (prod vs internal unlocked-test) ────────────────────────
    // Tells the JS side whether this install is the real "prod" release build (real
    // users start on the Free tier) or the internal-only "unlocked" QA build (see
    // android/app/build.gradle productFlavors) — so a fresh install of the QA build
    // starts fully unlocked for testing without a real purchase/toggle needed, while
    // the actual release build always starts as a normal Free-tier install.
    @PluginMethod
    public void getBuildFlavor(PluginCall call) {
        JSObject res = new JSObject();
        res.put("isUnlockedTestBuild", com.easytidy.app.BuildConfig.IS_UNLOCKED_TEST_BUILD);
        res.put("isTimeLimitedBuild", com.easytidy.app.security.TrialGuard.isTimeLimited());
        res.put("trialExpiryTimestampMs", com.easytidy.app.security.TrialGuard.expiryTimestampMs());
        res.put("trialDaysRemaining", com.easytidy.app.security.TrialGuard.daysRemaining(getContext()));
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

    // ─── Permissions (asked from the Welcome screen / on demand, never on launch) ──
    // These used to fire straight from MainActivity on first launch — the user landed in
    // the Android "All files access" Settings screen, then "Usage access", before seeing a
    // single word from EasyTidy. Now the WebView explains first and calls these.
    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("storage", hasStorageAccess());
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

    private void resolveGranted(PluginCall call, boolean granted) {
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    private boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return Environment.isExternalStorageManager();
        return getPermissionState("storage") == PermissionState.GRANTED;
    }
}
