package com.smartclean.app.plugins;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.smartclean.app.BuildConfig;
import com.smartclean.app.MainActivity;
import com.smartclean.app.security.EntitlementGuard;
import com.smartclean.app.security.IntegrityGuard;
import com.smartclean.app.security.LicenseVerifier;
import com.smartclean.app.security.Obfuscated;

@CapacitorPlugin(name = "Security")
public class SecurityPlugin extends Plugin {

    // Obfuscated (see Obfuscated.java — a speed bump, not cryptography) placeholder
    // constants. Signature hash re-verified 2026-09-12 by pulling the actual installed
    // base.apk off a real test device (OPPO Reno 11 5G, versionCode 9) via `adb pull` +
    // `apksigner verify --print-certs` and using ITS reported cert SHA-256 directly —
    // the value previously copied by hand from the Play Console UI did not match this
    // ground truth and was firing signatureValid=false on every real install. Play
    // re-signs every release with this key, which is why the local debug/upload keystore
    // hash never matches either. The license key below is still an obviously-fake
    // placeholder string, not a real Play Console license key — must be replaced before
    // it protects anything.
    private static final String SIG_XOR_KEY = "obf_sig_key_2026";
    private static final String OBF_EXPECTED_SIGNATURE_SHA256_DEBUG =
            "Xldca0BTI2ZRVkllCnMID1lYVhtJWF9lLVBDaQIKc3NVW1VlNS9daV9fTxwIAwIMViFcbzdTIW1RIUFldggIcCpYIBxJXSJlKFdDGQEKd3BVWldlQ1pdayhfS2wIA3c=";

    private static final String LICENSE_XOR_KEY = "obf_lic_key_2026";
    private static final String OBF_PLACEHOLDER_LICENSE_PUBLIC_KEY =
            "PSc2Ey0qJgA8LC0XbWJ3dyM9JB4/LFVrNCkwHHd+YXMwKSMGMy8xECY6KRNzaW11ICw1ECAsPBIkKzwLe2pzYiYtKAA/LDcKOzo1FnF1fGUmLCE=";

    // ─── Entitlement mirror (see EntitlementGuard) ────────────────────────────
    // Release builds: Pro is granted only by BillingManagerPlugin from a real Play purchase,
    // never by JS — app.js lives as plain text in the APK and is trivial to patch. JS still
    // drives the flag on debug/unlocked test builds so QA can flip Free/Pro.
    @PluginMethod
    public void setEntitlement(PluginCall call) {
        EntitlementGuard guard = new EntitlementGuard(getContext());
        if (BuildConfig.DEBUG || BuildConfig.IS_UNLOCKED_TEST_BUILD) {
            guard.setPro(Boolean.TRUE.equals(call.getBoolean("isPro", false)));
        }
        boolean isPro = guard.isPro();
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).updateAdVisibility(isPro);
        }
        JSObject res = new JSObject();
        res.put("isPro", isPro);
        call.resolve(res);
    }

    private static Boolean officialSignature;

    /** Whether this install carries the Play App Signing certificate (cached per process). */
    public static synchronized boolean isOfficialSignature(android.content.Context context) {
        if (officialSignature == null) {
            officialSignature = IntegrityGuard.verifyAppSignature(
                    context, Obfuscated.decode(OBF_EXPECTED_SIGNATURE_SHA256_DEBUG, SIG_XOR_KEY));
        }
        return officialSignature;
    }

    /** Play Console license key, or null while the committed constant is still the placeholder. */
    public static String licensePublicKeyOrNull() {
        String key = Obfuscated.decode(OBF_PLACEHOLDER_LICENSE_PUBLIC_KEY, LICENSE_XOR_KEY);
        return key.startsWith("REPLACE_WITH") ? null : key;
    }

    @PluginMethod
    public void markFeatureUsed(PluginCall call) {
        String feature = call.getString("feature");
        if (feature != null) new EntitlementGuard(getContext()).markFeatureUsedToday(feature);
        call.resolve();
    }

    // ─── Tamper signals (see IntegrityGuard) ──────────────────────────────────
    // Reporting only — this plugin does not decide what happens with a "true" result here,
    // the caller does (and per this pass's scope, nothing in app.js currently acts on it
    // destructively; see DEVELOP.md for the enforcement-policy discussion). isDebugBuild/
    // isUnlockedTestBuild are included specifically so any future enforcement logic on the
    // JS side can trivially no-op during development instead of accidentally blocking it.
    @PluginMethod
    public void runIntegrityChecks(PluginCall call) {
        JSObject res = new JSObject();
        res.put("debuggerAttached", IntegrityGuard.isDebuggerAttached());
        res.put("emulator", IntegrityGuard.isRunningInEmulator());
        res.put("rooted", IntegrityGuard.isDeviceRooted());
        res.put("signatureValid", isOfficialSignature(getContext()));
        res.put("isDebugBuild", BuildConfig.DEBUG);
        res.put("isUnlockedTestBuild", BuildConfig.IS_UNLOCKED_TEST_BUILD);
        call.resolve(res);
    }

    // ─── Local Play Billing purchase signature verification (see LicenseVerifier) ─────
    // Not wired to any real purchase flow yet (no Billing library in this branch) — exists
    // so the utility is ready once one lands. Uses the (fake) placeholder license key above.
    @PluginMethod
    public void verifyPurchaseSignature(PluginCall call) {
        String signedData = call.getString("signedData");
        String signature = call.getString("signature");
        boolean valid = LicenseVerifier.verifyPurchaseSignature(
                signedData, signature, Obfuscated.decode(OBF_PLACEHOLDER_LICENSE_PUBLIC_KEY, LICENSE_XOR_KEY));
        JSObject res = new JSObject();
        res.put("valid", valid);
        call.resolve(res);
    }
}
