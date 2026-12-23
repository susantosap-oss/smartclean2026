package com.easytidy.app.plugins;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.easytidy.app.BuildConfig;
import com.easytidy.app.security.EntitlementGuard;
import com.easytidy.app.security.IntegrityGuard;
import com.easytidy.app.security.LicenseVerifier;
import com.easytidy.app.security.Obfuscated;

@CapacitorPlugin(name = "Security")
public class SecurityPlugin extends Plugin {

    // Obfuscated (see Obfuscated.java — a speed bump, not cryptography) constants. The signature hashes are
    // EasyTidy's two Play certificates, comma-separated. 4F:C4… is what Android 16 reports for the
    // Play install (read from the installed base.apk with apksigner, 2026-12-23); E1:16… is the one
    // shown in Play Console, present in the same APK in a separate signing block. Play re-signs
    // every release, so local debug/upload builds never match. Verify on a real Play install.
    // The license key below is the real Play Console one
    // for EasyTidy (Monetization setup → Licensing), set 2026-12-23 — public by design, it can only
    // verify Google's purchase signatures, not forge them.
    private static final String SIG_XOR_KEY = "obf_sig_key_2026";
    private static final String OBF_EXPECTED_SIGNATURES_SHA256 =
            "WyRcHEdTVmtRU05lAHYIdFZYVGdJKFFlW1xDG3MKdHVVW1FlN1pdailfOx0IBQMMVidcG0ZTUh1RVT1ldAcIdCxYU2ZJKyNlLSRDbQYKB3VVICRlQ1pdbS1fP2cIB3YaKlNcbkVTJm9RVU5lCnYIcC1YVWZJK15lLSdDHXEKdAdVJlVlNlxdZylfT20IBQoMKVpcbkJTIR5RIEllCggIdV1YVh1JKyVlWSRDbAoKAHBVV1BlQS9dai5fSm4IBnA=";

    private static final String LICENSE_XOR_KEY = "obf_lic_key_2026";
    private static final String OBF_LICENSE_PUBLIC_KEY =
            "IisvHSUDIhEpAhIuWltbcVYVVh0tOCYZKiQ2HHNhCnciKy8dLw4oHCo0PB5DVRlvWgwHbBobUg4MPQgTaARnXl8QBRFaLCw7KBw1FVpUVQUhMDJ0WBMlKBoVNWZRZnFRNwlNBy88CGcYAislX0RCAB4NITAGERooPTMzaXoDcHo8MVBuKgZVKR8tNSgFRWReFToCHDUAEhk4Dh4VY2YdVwIbVR5YOSY6WFQ7EXBEXlgsMwQxHQcyLgchCDJxA0BdV1ogLAobCW0HCDdte3FkcxoINSU2LAoJHRI8OXVVXkZXDAUMPyRXFlo3DBpBG1odCyMEMAE+GjMzKjoOWVYdXDcwIRQ5AgY3KSMvb1ZIdQIHMycbJy4IMjsCP25DdGdEGzoPPCsHSG09VEwUYmpKT1ZaVB0uIg8YDgYqK0NWXlc6NwIsWFohJxIvPy4AaEoBFQVfJyY/ED0RMEoLfUlmBz8qV25bPgEqI1U4MkR4cAEgJy5vWy4MZjMEOjVbBUd+JBUvGy04Ih0=";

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
        JSObject res = new JSObject();
        res.put("isPro", isPro);
        call.resolve(res);
    }

    private static Boolean officialSignature;

    /** Whether this install carries the Play App Signing certificate (cached per process). */
    public static synchronized boolean isOfficialSignature(android.content.Context context) {
        if (officialSignature == null) {
            officialSignature = IntegrityGuard.verifyAppSignature(
                    context, Obfuscated.decode(OBF_EXPECTED_SIGNATURES_SHA256, SIG_XOR_KEY));
        }
        return officialSignature;
    }

    /** Play Console license key, or null if the constant is ever reset to a placeholder. */
    public static String licensePublicKeyOrNull() {
        String key = Obfuscated.decode(OBF_LICENSE_PUBLIC_KEY, LICENSE_XOR_KEY);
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
    // Live purchases are verified natively in BillingManagerPlugin.isGenuine(); this JS-facing
    // method just exposes the same check.
    @PluginMethod
    public void verifyPurchaseSignature(PluginCall call) {
        String signedData = call.getString("signedData");
        String signature = call.getString("signature");
        boolean valid = LicenseVerifier.verifyPurchaseSignature(
                signedData, signature, Obfuscated.decode(OBF_LICENSE_PUBLIC_KEY, LICENSE_XOR_KEY));
        JSObject res = new JSObject();
        res.put("valid", valid);
        call.resolve(res);
    }
}
