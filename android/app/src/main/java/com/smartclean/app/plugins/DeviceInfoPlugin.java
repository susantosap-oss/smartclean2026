package com.smartclean.app.plugins;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Environment;
import android.os.StatFs;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.ArrayList;

@CapacitorPlugin(name = "DeviceInfo")
public class DeviceInfoPlugin extends Plugin {

    private static final String TAG = "DeviceInfoPlugin";

    // ─── Storage Stats ────────────────────────────────────────────────────────
    @PluginMethod
    public void getStorageStats(PluginCall call) {
        new Thread(() -> {
            try {
                long intTotal = 0, intAvail = 0;

                // Method A: java.io.File.getTotalSpace / getUsableSpace
                // Uses statvfs() internally — different from StatFs class (statfs()).
                // getCacheDir() is guaranteed non-null and always exists.
                File cacheDir = getContext().getCacheDir();
                intTotal = cacheDir.getTotalSpace();
                intAvail = cacheDir.getUsableSpace();

                // Method B: StatFs fallback if File.space returned 0.
                if (intTotal == 0) {
                    java.util.ArrayList<String> paths = new java.util.ArrayList<>();
                    paths.add(cacheDir.getAbsolutePath());
                    try { paths.add(getContext().getFilesDir().getAbsolutePath()); } catch (Exception ignored) {}
                    paths.add("/data/user/0");
                    paths.add(Environment.getDataDirectory().getAbsolutePath());
                    File extDir = Environment.getExternalStorageDirectory();
                    if (extDir != null) paths.add(extDir.getAbsolutePath());

                    for (String path : paths) {
                        try {
                            StatFs stat = new StatFs(path);
                            long tot = stat.getBlockCountLong() * stat.getBlockSizeLong();
                            long av  = stat.getAvailableBlocksLong() * stat.getBlockSizeLong();
                            if (tot > intTotal) { intTotal = tot; intAvail = av; }
                        } catch (Exception ignored) {}
                    }
                }

                long intUsed = intTotal - intAvail;

                // SD card
                // getStorageVolumes()+getDirectory() was API 30-gated and getDirectory()
                // is unreliable on OEM skins (notably OPPO/ColorOS, where it returns null
                // without MANAGE_EXTERNAL_STORAGE) — causing removable cards to silently
                // read as "not detected". getExternalFilesDirs() is app-scoped, needs no
                // extra permission, and works down to API 19/21, so no SDK gate is needed.
                long sdTotal = 0, sdUsed = 0;
                try {
                    File[] extDirs = getContext().getExternalFilesDirs(null);
                    if (extDirs != null) {
                        for (File dir : extDirs) {
                            if (dir == null) continue;
                            if (!Environment.isExternalStorageRemovable(dir)) continue;
                            if (!Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState(dir))) continue;
                            try {
                                StatFs sdStat = new StatFs(dir.getPath());
                                long tot = sdStat.getBlockCountLong() * sdStat.getBlockSizeLong();
                                long avail = sdStat.getAvailableBlocksLong() * sdStat.getBlockSizeLong();
                                if (tot > sdTotal) {
                                    sdTotal = tot;
                                    sdUsed = tot - avail;
                                }
                            } catch (Exception ignored) {}
                        }
                    }
                } catch (Exception e) {
                    Log.e(TAG, "SD card detection error", e);
                }

                ActivityManager.MemoryInfo memInfo = new ActivityManager.MemoryInfo();
                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                am.getMemoryInfo(memInfo);

                JSObject res = new JSObject();
                res.put("internalTotal", intTotal);
                res.put("internalUsed",  intUsed);
                res.put("internalFree",  intAvail);
                res.put("sdTotal",       sdTotal);
                res.put("sdUsed",        sdUsed);
                res.put("ramTotal",      memInfo.totalMem);
                res.put("ramUsed",       memInfo.totalMem - memInfo.availMem);
                res.put("ramFree",       memInfo.availMem);
                call.resolve(res);
            } catch (Exception e) {
                Log.e(TAG, "getStorageStats", e);
                call.reject("Storage stats error: " + e.getMessage());
            }
        }).start();
    }

    // ─── Memory Stats ─────────────────────────────────────────────────────────
    @PluginMethod
    public void getMemoryStats(PluginCall call) {
        new Thread(() -> {
            try {
                ActivityManager.MemoryInfo memInfo = new ActivityManager.MemoryInfo();
                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                am.getMemoryInfo(memInfo);

                JSObject res = new JSObject();
                res.put("total",      memInfo.totalMem);
                res.put("used",       memInfo.totalMem - memInfo.availMem);
                res.put("free",       memInfo.availMem);
                res.put("threshold",  memInfo.threshold);
                res.put("lowMemory",  memInfo.lowMemory);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Memory stats error: " + e.getMessage());
            }
        }).start();
    }

    // ─── Battery Info ─────────────────────────────────────────────────────────
    @PluginMethod
    public void getBatteryInfo(PluginCall call) {
        try {
            android.content.IntentFilter ifilter = new android.content.IntentFilter(
                android.content.Intent.ACTION_BATTERY_CHANGED);
            android.content.Intent batteryStatus = getContext().registerReceiver(null, ifilter);

            int level   = batteryStatus != null ? batteryStatus.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) : -1;
            int scale   = batteryStatus != null ? batteryStatus.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1) : 100;
            int status  = batteryStatus != null ? batteryStatus.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1) : -1;
            int temp    = batteryStatus != null ? batteryStatus.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, 0) : 0;
            boolean charging = status == android.os.BatteryManager.BATTERY_STATUS_CHARGING
                            || status == android.os.BatteryManager.BATTERY_STATUS_FULL;
            int pct = scale > 0 ? (int)((level / (float) scale) * 100) : level;

            JSObject res = new JSObject();
            res.put("level",    pct);
            res.put("charging", charging);
            res.put("tempC",    temp / 10.0);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Battery error: " + e.getMessage());
        }
    }
}
