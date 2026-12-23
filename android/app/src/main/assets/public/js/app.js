'use strict';

// ── Capacitor plugin headers ──
// Custom Java plugins are not in capacitor.plugins.json so the bridge routing
// layer doesn't know about them. Declare them here so nativePromise() is used.
if (window.Capacitor) {
  const _ph = window.Capacitor.PluginHeaders || [];
  const _pm = n => n.map(name => ({ name, rtype: 'promise' }));
  _ph.push(
    { name: 'DeviceInfo',       methods: _pm(['getStorageStats','getMemoryStats','getBatteryInfo']) },
    { name: 'FileCleaner',      methods: _pm(['scanJunkFiles','cleanJunkFiles','deleteFiles','scanWAMedia','scanCameraMedia','clearNotifications','requestNotificationAccess','scanRecentlyDeleted','cleanRecentlyDeleted','scanBigFiles','scanApkFiles','scanEmptyFolders','scanDownloadOld','scanScreenRecordings','scanTelegramMedia']) },
    { name: 'DuplicateFinder',  methods: _pm(['scanDuplicates','deleteFiles']) },
    { name: 'AppManager',       methods: _pm(['getPermissionStatus','requestStorageAccess','requestUsageAccess','scanUnusedApps','uninstallApp','openStorageSettings','openTelegram','setKeepScreenOn','getBuildFlavor']) },
    { name: 'Security',         methods: _pm(['setEntitlement','appReady','markFeatureUsed','runIntegrityChecks','verifyPurchaseSignature']) },
    { name: 'AppUpdate',        methods: _pm(['checkForUpdate','startUpdate','completeUpdate']) },
    { name: 'BillingManager',   methods: _pm(['getProStatus','getProductDetails','purchasePro','restorePurchases']) },
  );
  window.Capacitor.PluginHeaders = _ph;
}

// ── Capacitor plugin registration ──
const { registerPlugin } = window.Capacitor || {};
const FileCleaner   = registerPlugin ? registerPlugin('FileCleaner')   : null;
const DeviceInfo    = registerPlugin ? registerPlugin('DeviceInfo') : null;
const DupFinder     = registerPlugin ? registerPlugin('DuplicateFinder') : null;
const AppManager    = registerPlugin ? registerPlugin('AppManager')    : null;
const Security      = registerPlugin ? registerPlugin('Security')     : null;
const AppPlugin     = registerPlugin ? registerPlugin('App') : null;
const AppUpdate     = registerPlugin ? registerPlugin('AppUpdate') : null;
const BillingManager = registerPlugin ? registerPlugin('BillingManager') : null;
let scanProgressActive = false;
let cleanProgressActive = false;
if (FileCleaner) {
  FileCleaner.addListener('scanProgress', (data) => {
    if (data.stage === 'wa') { updateWAScanButtonProgress(data.percent); return; }
    if (!scanProgressActive) return;
    updateScanRingProgress(data.percent);
  });
  FileCleaner.addListener('cleanProgress', (data) => {
    if (!cleanProgressActive) return;
    updateCleanProgressPopup(data.percent);
  });
}
// WhatsApp media scan can recurse a large "Sent"/"Statuses" history with no other
// feedback while running — show live percent on the button so it never reads as stuck.
function updateWAScanButtonProgress(percent) {
  const btn = document.getElementById('btnScanWA');
  if (!btn || !btn.disabled) return;
  const p = Math.max(0, Math.min(100, percent));
  btn.textContent = `${t('scanningEllipsis')} ${p}%`;
}
function updateScanRingProgress(percent) {
  const p = Math.max(0, Math.min(100, percent));
  setRingProgress(document.getElementById('cleanRingArc'), p / 100);
  document.getElementById('cleanSize').textContent = p + '%';
}
function updateCleanProgressPopup(percent) {
  const p = Math.max(0, Math.min(100, percent));
  const offset = 314 - (314 * p / 100);
  document.getElementById('cleanProgressArc').style.strokeDashoffset = offset;
  document.getElementById('cleanProgressPercent').textContent = p + '%';
}
function showCleanProgressPopup() {
  updateCleanProgressPopup(0);
  document.getElementById('cleanProgressModal').classList.remove('hidden');
}
function hideCleanProgressPopup() {
  document.getElementById('cleanProgressModal').classList.add('hidden');
}

// ════════════════════════════════════════
//  PRO / FREEMIUM GATING
//  Full Free/Pro spec: DEVELOP.md Phase 2. SmartClean ships as ONE app with this real
//  Free/Pro split built in, backed by real Google Play Billing (BillingManagerPlugin,
//  one-time non-consumable product "smartclean_pro") — purchasePro()/restorePro() below
//  call it directly. localStorage (PRO_CACHE_KEY) is just an instant-paint cache so the
//  UI doesn't flash Free on every launch; refreshProStatus() in init() re-syncs it
//  against the real Play Store purchase state (source of truth) shortly after.
//  Separately, android/app/build.gradle's "unlocked" flavor is an INTERNAL-ONLY QA build
//  (distinct app name/icon/package, never distributed) that starts fully unlocked —
//  see resolveInitialIsPro() below, which is the only thing that flavor changes.
// ════════════════════════════════════════
const PRO_FALLBACK_PRICE = 'Rp 49.999'; // shown until getProductDetails() resolves the real Play Console price
const PRO_CACHE_KEY = 'sc_is_pro';
const _proCached = localStorage.getItem(PRO_CACHE_KEY);
let isPro = _proCached === '1'; // real default (false) until resolveInitialIsPro() runs in init()

function setProState(pro) {
  isPro = !!pro;
  localStorage.setItem(PRO_CACHE_KEY, isPro ? '1' : '0');
  document.body.classList.toggle('is-pro', isPro);
  // Mirror to the native EntitlementGuard so Pro-gated plugin methods (deleteFiles,
  // scanTelegramMedia, uninstallApp, cleanRecentlyDeleted) stay in sync even though the
  // actual decision authority now lives natively, not just in this JS flag.
  if (Security) Security.setEntitlement({ isPro }).catch(() => {});
  const upgradeEntry = document.getElementById('btnUpgradeEntry');
  if (upgradeEntry) upgradeEntry.classList.toggle('hidden', isPro);

  // WhatsApp Cleaner — "1 Bulan Terakhir" (most aggressive filter) is Pro-only
  const waOpt1 = document.querySelector('#waMonths option[value="1"]');
  if (waOpt1) waOpt1.disabled = !isPro;

  // Duplicate Finder — free tier locked to "Hanya Foto" scope
  document.querySelectorAll('input[name="dupScope"]').forEach(r => {
    r.disabled = !isPro && r.value !== 'photos';
  });
  if (!isPro) {
    const photosRadio = document.querySelector('input[name="dupScope"][value="photos"]');
    if (photosRadio) photosRadio.checked = true;
  }
  // Re-render an already-scanned list so caps/locks apply immediately after a state change
  if (typeof dupGroups !== 'undefined' && dupGroups.length) renderDupGroups();
}

// Only overrides isPro when no explicit choice has been cached yet (first launch of THIS
// install) — a later manual switch (PRO badge tap → Free, Restore Purchase → Pro, see
// testBuildSwitchToFree) always wins from then on, so the testing toggle stays usable.
async function isUnlockedTestBuild() {
  if (!AppManager) return false;
  try {
    const info = await AppManager.getBuildFlavor();
    return !!(info && info.isUnlockedTestBuild);
  } catch (e) { return false; }
}

async function resolveInitialIsPro() {
  if (_proCached !== null) return isPro;
  if (!AppManager) return isPro;
  return isUnlockedTestBuild();
}

// QA helper: on the unlocked test build only, tapping the header PRO badge drops to Free so
// the Free-tier UI can be checked; Restore Purchase (see restorePro) switches back to Pro.
window.testBuildSwitchToFree = async function() {
  if (!(await isUnlockedTestBuild())) return;
  setProState(false);
  toast(t('toastTestSwitchedFree'));
};

window.openUpgradeModal = function(reason) {
  const modal = document.getElementById('upgradeModal');
  document.getElementById('upgradeReason').textContent =
    reason || t('upgradeDefaultReason');
  modal.classList.remove('hidden');
};
window.closeUpgradeModal = function() {
  document.getElementById('upgradeModal').classList.add('hidden');
};

// A delete reaching the native EntitlementGuard rejection should be rare in normal use
// (the JS-side gate already blocks it first) — this only fires when something bypassed
// the JS check, so surfacing the upgrade modal instead of a raw error is just a UX nicety,
// not the primary defense.
function handleDeleteRejection(e, fallbackReason) {
  if (e && String(e.message).includes('PRO_REQUIRED')) {
    openUpgradeModal(fallbackReason);
  } else {
    toast(t('deleteErrorPrefix') + (e && e.message), 'error');
  }
}

// Gate helper for Pro-exclusive actions — returns true if allowed to proceed,
// otherwise opens the upsell modal and returns false.
function requirePro(reason) {
  if (isPro) return true;
  openUpgradeModal(reason);
  return false;
}

// Free-tier daily-limit helper (Clean Now — 1x/day on Free).
function checkDailyLimit(key, reason) {
  if (isPro) return true;
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(`sc_daily_${key}`) === today) {
    openUpgradeModal(reason);
    return false;
  }
  return true;
}
function markDailyUsed(key) {
  if (isPro) return;
  const today = new Date().toISOString().slice(0, 10);
  localStorage.setItem(`sc_daily_${key}`, today);
}

// Re-syncs isPro against the real Play Store purchase state — the localStorage cache
// (PRO_CACHE_KEY) already gave an instant best-guess before this resolves, so this only
// needs to correct it, not gate the initial render. Fire-and-forget from init(), same
// pattern as runIntegrityCheckSoftWarning()/showTrialBadge().
async function refreshProStatus() {
  if (!BillingManager) return; // browser preview / sideloaded build — keep cached state
  // The unlocked test package isn't on Play, so Billing always reports "not owned" for it —
  // letting that through would silently revoke the build's default Pro state on every launch.
  if (await isUnlockedTestBuild()) return;
  try {
    const res = await BillingManager.getProStatus();
    setProState(res.isPro);
  } catch (e) { /* keep cached state */ }
}

// Loads the real formatted price from Play Console (falls back to the hardcoded
// PRO_FALLBACK_PRICE already in the DOM/i18n strings if the plugin or the "smartclean_pro"
// product isn't available yet — e.g. not created/activated in Play Console).
async function loadProProduct() {
  if (!BillingManager) return;
  const priceEl = document.getElementById('upgradePrice');
  const buyBtn  = document.getElementById('btnUpgradeBuy');
  try {
    proProduct = await BillingManager.getProductDetails();
    if (priceEl) priceEl.textContent = proProduct.formattedPrice;
    if (buyBtn)  buyBtn.textContent  = `${t('upgradeBuyPrefix')} ${proProduct.formattedPrice}`;
  } catch (e) { /* keep the PRO_FALLBACK_PRICE already shown */ }
}
let proProduct = null;

window.purchasePro = async function() {
  if (!BillingManager) {
    toast(t('purchaseUnavailable'), 'error');
    return;
  }
  const btn = document.getElementById('btnUpgradeBuy');
  const originalLabel = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = t('purchaseProcessing'); }
  try {
    const res = await BillingManager.purchasePro();
    setProState(res.isPro !== false);
    closeUpgradeModal();
    toast(t('toastProActivated'));
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (!msg.toLowerCase().includes('cancel')) {
      toast(t('purchaseFailedPrefix') + msg, 'error');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = originalLabel || t('upgradeBuyLabel'); }
  }
};
window.restorePro = async function() {
  if (!BillingManager) return;
  if (await isUnlockedTestBuild()) {
    setProState(true);
    toast(t('toastRestoreSuccess'));
    return;
  }
  try {
    const res = await BillingManager.restorePurchases();
    setProState(res.isPro);
    toast(res.isPro ? t('toastRestoreSuccess') : t('toastRestoreNotFound'));
  } catch (e) {
    toast(t('purchaseFailedPrefix') + e.message, 'error');
  }
};

// ════════════════════════════════════════
//  I18N — Bahasa Indonesia / English
//  Every user-facing string in this file and in index.html goes through t(key, vars)
//  (JS) or a [data-i18n] attribute (static HTML). To add a new translatable string:
//    HTML: give the element `data-i18n="myKey"` and put its Indonesian text as the
//          element's literal content (that's what shows before applyStaticI18n() runs,
//          and what falls back to `key` is missing) — then add `myKey` to both I18N.id
//          and I18N.en below. If the string sits next to a non-translatable badge
//          (e.g. .pro-lock), give the translatable text its OWN inline element/span
//          instead of putting data-i18n on the parent — textContent replacement would
//          otherwise wipe out the badge.
//    JS:   replace the literal string with t('myKey') (or t('myKey', {n: 5}) for one
//          with a {n}-style placeholder) and add the key to both dictionaries.
// ════════════════════════════════════════
// Only overrides the default when no explicit choice has been saved yet — matches the
// isPro/build-flavor precedent above (resolveInitialIsPro()): a prior toggle, from either
// the header button or the Advanced-tab language row, always wins after that.
function detectDefaultLang() {
  const sysLang = (navigator.language || (navigator.languages && navigator.languages[0]) || '').toLowerCase();
  return sysLang.startsWith('id') ? 'id' : 'en';
}
const LANG_CACHE_KEY = 'sc_lang';
const _langCached = localStorage.getItem(LANG_CACHE_KEY);
let currentLang = _langCached === 'en' || _langCached === 'id' ? _langCached : detectDefaultLang();

const I18N = {
  id: {
    // ── Splash / shell ──
    splashSub: 'Pembersih Penyimpanan HP',
    scanInfoText: 'Kecepatan proses scan tergantung kepada kapasitas Internal Storage dan banyaknya file junk yang di-scan.',
    adBannerPlaceholder: 'Iklan',
    // ── Privacy Policy gate (first launch) ──
    privacyTitle: 'Kebijakan Privasi',
    privacySub: 'Mohon baca & setujui sebelum melanjutkan',
    privacyWebLink: '🔗 Baca versi lengkap di web',
    privacyCheckLabel: 'Saya sudah membaca dan menyetujui Kebijakan Privasi di atas',
    privacyDecline: 'Tolak & Keluar',
    privacyAccept: 'Setuju & Lanjutkan',
    privacyLoadError: 'Kebijakan Privasi tidak dapat dimuat saat ini. Silakan hubungi ads.dev26@gmail.com.',
    privacyMustAccept: 'Anda perlu menyetujui Kebijakan Privasi untuk menggunakan aplikasi ini.',
    privacyClose: 'Tutup',
    // ── Welcome / permission explainer ──
    welcomeTitle: 'Selamat datang di SmartClean',
    welcomeBody: 'SmartClean membutuhkan izin penyimpanan untuk menemukan file sampah. File Anda dipindai di HP ini dan tidak diunggah. Versi gratis menampilkan iklan Google AdMob.',
    welcomeSettingsHint: 'Di layar berikutnya, aktifkan "Izinkan akses untuk mengelola semua file", lalu tekan Kembali.',
    welcomeContinue: 'Lanjutkan',
    welcomeLater: 'Nanti saja',
    welcomeLegalPrefix: 'Dengan menekan Lanjutkan, Anda menyetujui',
    welcomePrivacyLink: 'Kebijakan Privasi',
    storageAccessTitle: '📁 Izin Penyimpanan',
    storageAccessBody: 'SmartClean perlu izin penyimpanan untuk membaca file di HP Anda. Tanpa izin ini, scan tidak dapat dilakukan. File diproses di HP Anda dan tidak diunggah.',
    toastStorageNeeded: 'Izin penyimpanan diperlukan untuk scan ini.',
    storageNeededCard: 'Belum ada yang di-scan, karena izin penyimpanan belum aktif.',
    btnStorageAllow: 'Aktifkan Izin',
    cleanLabelIdle: 'Belum di-scan',
    usageAccessTitle: '📊 Izin Akses Penggunaan',
    usageAccessBody: 'Untuk melihat aplikasi yang jarang dipakai, SmartClean perlu izin "Akses penggunaan". Di layar berikutnya, pilih SmartClean lalu aktifkan. Data penggunaan diproses di HP Anda.',
    // ── Nav ──
    navClean: 'Clean', navStorage: 'Storage', navBattery: 'Battery', navAdvanced: 'Advanced',
    // ── App language row (Advanced tab) ──
    appLanguageLabel: 'Bahasa Aplikasi',
    adPrivacyLabel: 'Privasi Iklan', adPrivacyManage: 'Kelola',
    internalStorageLabel: 'Internal Storage', sdCardLabel: 'SD Card', ramMemoryLabel: 'RAM Memory',
    // ── Common / reused across many cards ──
    selectAll: 'Select All',
    scanningEllipsis: '⏳ Scanning…',
    deleteSelected: '🗑 Delete Selected',
    tapMinSelect: 'Pilih minimal 1 item',
    tapSelectFile: 'Pilih file dulu',
    scanErrorPrefix: 'Scan error: ',
    deleteErrorPrefix: 'Delete error: ',
    toastDeletePartial: '{count} item dihapus, {failed} gagal dihapus.',
    toastTrashNotCleaned: 'Tidak ada item yang berhasil dihapus.',
    toastTrashPartial: '{size} dihapus, {left} tidak dapat dihapus.',
    integrityWarning: '⚠️ Perangkat atau instalasi ini terdeteksi tidak standar (root/emulator/debugger/signature tidak cocok).',
    proLockPro: '🔒 PRO',
    proLock1PerDay: '🔒 1 file/hari',
    proLockPlain: '🔒',
    // ── Clean section ──
    cleanLabelDefault: 'Junk Found',
    cleanLabelScanning: 'Scanning…',
    btnScanJunkDefault: '🔍 Scan Junk',
    btnCleanNowDefault: '🧹 Clean Now',
    btnCleanNowBusy: '⏳ Cleaning…',
    modalNotifTitle: '🔔 Izin Notifikasi Belum Aktif',
    modalNotifBody: 'SmartClean belum dapat membaca notifikasi.\n\nTap OK untuk membuka Settings dan aktifkan "Notification Access" untuk SmartClean.',
    toastScanDone: 'Scan selesai! Ditemukan {size} junk.',
    modalConfirmCleanTitle: 'Konfirmasi Clean',
    modalConfirmCleanBody: 'Hapus {size} dari: {names}?',
    detailTotalFilesCleaned: 'Total files cleaned',
    toastCleanFailedPrefix: 'Clean gagal: ',
    dailyLimitClean: 'Clean Now di versi Free dibatasi 1x per hari. Upgrade ke Pro untuk clean tanpa batas.',
    cleanItemTmpTitle: 'Temporary Files', cleanItemTmpSub: 'tmp · temp · thumbs',
    cleanItemMsgTitle: 'WA Database (.crypt14)', cleanItemMsgSub: 'Sisakan file terbaru',
    cleanItemJunkTitle: 'Junk & Ad Files', cleanItemJunkSub: 'ads · cache · residual',
    cleanItemNotifTitle: 'Notifications', cleanItemNotifSub: 'Hapus notifikasi tersisa',
    notifCountLabel: '{count} notifikasi',
    // ── Recently Deleted ──
    advTitleTrash: 'Recently Deleted',
    advSubTrash: 'Foto, video & file di sampah sistem',
    systemTrash: 'Sampah Sistem',
    btnScanTrashDefault: 'Scan Recently Deleted',
    btnCleanTrashDefault: '🧹 Hapus Permanen',
    toastTrashFound: 'Recently Deleted: {size}',
    trashEmpty: 'Sampah sistem kosong',
    trashSubWithItems: '{count} item di sampah · {size}',
    dailyReasonTrashPro: 'Menghapus Recently Deleted secara permanen adalah fitur Pro.',
    modalTrashDeleteTitle: '🗑️ Hapus Permanen',
    modalTrashDeleteBody: 'Hapus {size} dari sampah sistem secara permanen?\n\nFile tidak bisa dikembalikan setelah ini.',
    btnTrashDeleting: '⏳ Menghapus…',
    detailTrashCleaned: 'Recently Deleted dibersihkan',
    detailStorageFreed: 'Storage dibebaskan',
    detailStatus: 'Status',
    statusPermanentlyDeleted: 'Permanen dihapus',
    toastTrashCleaned: '✅ Recently Deleted berhasil dibersihkan!',
    toastFailedPrefix: 'Gagal: ',
    // ── In-app update ──
    updateAvailableToast: '⬇️ Update baru sedang diunduh di latar belakang…',
    updateReadyTitle: 'Update Siap Dipasang',
    updateReadyBody: 'Versi terbaru sudah selesai diunduh. Restart aplikasi sekarang untuk memasangnya?',
    // ── Storage section ──
    sdCardNotDetected: 'Tidak terdeteksi',
    storagePctUsedSuffix: '% terpakai',
    ramUsedTotalSuffix: ' used / {total} total — {pct}%',
    // ── Battery section ──
    batteryChecking: 'Checking…',
    batteryCharging: '⚡ Sedang charging',
    batteryNotCharging: '🔋 Tidak charging',
    subtitleInternalMemory: 'RAM',
    labelTotalRam: 'Total RAM', labelUsedRam: 'Used RAM', labelFreeRam: 'Free RAM',
    // ── Advanced — groups ──
    groupSocialMedia: 'Social Media Cleaner',
    groupDeepCleaner: 'Deep Cleaner',
    // ── WhatsApp Cleaner ──
    advTitleWA: 'WhatsApp Cleaner',
    advSubWA: 'WhatsApp & WhatsApp Business',
    tabVideo: 'Video', tabPhoto: 'Foto', tabDocument: 'Dokumen', tabAudio: 'Audio', tabScreenshot: 'Screenshot',
    filterKeep: 'Sisakan',
    filter3Months: '3 Bulan Terakhir', filter6Months: '6 Bulan Terakhir', filter1MonthPro: '1 Bulan Terakhir (🔒 Pro)', filter1Month: '1 Bulan Terakhir',
    btnScanWADefault: '🔍 Scan WhatsApp',
    dailyReasonWADocAudio: 'WhatsApp Cleaner untuk Dokumen & Audio adalah fitur Pro. Versi Free hanya Video & Foto.',
    emptyNoOldFiles: 'Tidak ada file lama',
    subOldFilesCount: '{count} file lama · {size}',
    toastWAFound: 'Ditemukan {count} file lama · {kept} file disisakan',
    toastWAScanErrorPrefix: 'WA scan error: ',
    modalDeleteWATitle: 'Hapus File WA',
    modalDeleteWABody: 'Hapus {count} file WhatsApp ({size})?',
    detailFilesDeleted: 'File dihapus',
    detailSource: 'Sumber',
    sourceWAMedia: 'WhatsApp Media',
    toastWADeleted: '✅ {size} WhatsApp media dihapus!',
    // ── Telegram Cleaner ──
    headerUpgrade: 'Upgrade',
    toastTestSwitchedFree: 'Mode Free (test build). Restore Purchase untuk kembali ke Pro.',
    advTitleTelegram: 'Telegram Cleaner',
    advSubTelegram: 'Media Telegram + panduan cache',
    btnScanTgDefault: '🔍 Scan Telegram',
    tgCacheTitle: '💡 Cache Telegram jauh lebih besar dari yang bisa di-scan',
    tgCacheBody: 'Android tidak mengizinkan aplikasi lain membaca cache Telegram. Bersihkan langsung dari Telegram:',
    tgCacheStep1: 'Buka <b>Settings → Data and Storage</b>',
    tgCacheStep2: 'Tap <b>Storage Usage → Clear Cache</b>',
    btnOpenTelegram: '✈️ Buka Telegram',
    toastTgNotInstalled: 'Telegram tidak terpasang di HP ini',
    toastTgFound: 'Ditemukan {count} file lama',
    toastTgScanErrorPrefix: 'Telegram scan error: ',
    modalDeleteTgTitle: 'Hapus File Telegram',
    modalDeleteTgBody: 'Hapus {count} file Telegram ({size})?',
    sourceTelegramMedia: 'Telegram Media',
    toastTgDeleted: '✅ {size} Telegram media dihapus!',
    // ── Camera / Gallery Cleaner ──
    advTitleCamera: 'Camera & Gallery Cleaner',
    advSubCamera: 'Foto & Video lama',
    dailyReasonCameraPro: 'Camera & Gallery Cleaner adalah fitur Pro.',
    dailyReasonUnusedPro: 'Unused App Cleaner adalah fitur Pro.',
    btnScanCamDefault: '🔍 Scan Camera Roll',
    toastCamFound: '{count} file lama ditemukan',
    modalDeleteCamTitle: 'Hapus File Kamera',
    modalDeleteCamBody: 'Hapus {count} file ({size})?',
    detailCamDeleted: 'File kamera dihapus',
    detailOlderThan: 'Lebih dari',
    monthsAgoSuffix: ' bulan lalu',
    toastCamDeleted: '✅ {size} foto/video lama dihapus!',
    // ── Duplicate Finder ──
    advTitleDup: 'Duplicate Finder',
    advSubDup: 'Temukan & hapus duplikat',
    dupScopeAll: 'Semua Storage', dupScopePhotos: 'Hanya Foto', dupScopeVideos: 'Hanya Video',
    btnScanDupDefault: '🔍 Scan Duplicates',
    dupHashing: 'Hashing files…',
    dupCollecting: 'Mengumpulkan file ({pct}%)…',
    dupHashingPct: 'Menghitung hash MD5 ({pct}%)…',
    dupComparing: 'Membandingkan ({pct}%)…',
    emptyNoDuplicates: 'Tidak ada duplikat ditemukan',
    toastDupFound: '{count} grup duplikat · ~{size} dapat dihapus',
    subDupGroupsFound: '{count} grup duplikat ditemukan',
    unitFilesIdentical: ' file identik',
    dupLockedGroups: '🔒 {count} grup duplikat lainnya',
    dailyReasonDupHidden: 'Lihat & hapus semua grup duplikat — bukan cuma {cap} pertama — adalah fitur Pro.',
    labelPro: 'Pro',
    btnAutoSelectDefault: 'Auto Select',
    toastAutoSelected: '{count} file dipilih otomatis · {size}',
    btnDeleteDuplicatesDefault: '🗑 Delete Duplicates',
    modalDeleteDupTitle: 'Hapus Duplikat',
    modalDeleteDupBody: 'Hapus {count} file duplikat ({size})?',
    detailDupDeleted: 'Duplikat dihapus',
    detailOriginalFiles: 'File asli',
    statusIntact: 'Intact (disimpan)',
    toastDupDeleted: '✅ {size} duplikat dihapus!',
    // ── Big File Cleaner ──
    advTitleBigFile: 'Big File Cleaner',
    advSubBigFile: 'File > 100MB',
    btnScanBigFileDefault: '🔍 Scan File Besar',
    dailyReasonBigFile: 'Versi Free bisa hapus 1 file besar per hari. Upgrade ke Pro untuk hapus semua sekaligus, tanpa batas.',
    emptyNoBigFiles: 'Tidak ada file > 100MB',
    subFilesCountSize: '{count} file · {size}',
    toastFoundItemsSize: 'Ditemukan {count} item · {size}',
    modalDeleteBigFileTitle: 'Hapus File Besar',
    modalDeleteBigFileBody: 'Hapus {count} file ({size})?',
    detailBigFileDeleted: 'File besar dihapus',
    toastBigFileDeleted: '✅ {size} file besar dihapus!',
    // ── APK Installer Cleaner ──
    advTitleApk: 'APK Installer Cleaner',
    advSubApk: 'File installer (.apk)',
    btnScanApkDefault: '🔍 Scan File APK',
    dailyReasonApkPro: 'Menghapus file APK installer adalah fitur Pro. Scan tetap gratis.',
    emptyNoApk: 'Tidak ada file APK ditemukan',
    subApkCountSize: '{count} APK · {size}',
    modalDeleteApkTitle: 'Hapus File APK',
    modalDeleteApkBody: 'Hapus {count} file APK installer ({size})?',
    detailApkDeleted: 'APK dihapus',
    toastApkDeleted: '✅ {size} file APK dihapus!',
    // ── Empty Folder Cleanup ──
    advTitleEmptyFolder: 'Empty Folder Cleanup',
    advSubEmptyFolder: 'Folder kosong',
    btnScanEmptyFolderDefault: '🔍 Scan Folder Kosong',
    emptyNoEmptyFolders: 'Tidak ada folder kosong',
    subEmptyFolderCount: '{count} folder kosong',
    modalDeleteEmptyFolderTitle: 'Hapus Folder Kosong',
    modalDeleteEmptyFolderBody: 'Hapus {count} folder kosong?',
    detailEmptyFolderDeleted: 'Folder kosong dihapus',
    statusNeater: 'Lebih rapi',
    toastEmptyFolderDeleted: '✅ {count} folder kosong dihapus!',
    // ── Download Folder Cleanup ──
    advTitleDownload: 'Download Folder Cleanup',
    advSubDownload: 'File > 90 hari',
    downloadDesc: 'Scan file di folder Download yang berumur lebih dari 90 hari.',
    btnScanDownloadDefault: '🔍 Scan Download',
    dailyReasonDownload: 'Versi Free bisa hapus 1 file Download per hari. Upgrade ke Pro untuk hapus semua sekaligus, tanpa batas.',
    emptyNoDownloadOld: 'Tidak ada file lama di folder Download',
    modalDeleteDownloadTitle: 'Hapus File Download Lama',
    modalDeleteDownloadBody: 'Hapus {count} file Download berumur > 90 hari ({size})?',
    detailDownloadDeleted: 'File Download dihapus',
    toastDownloadDeleted: '✅ {size} file Download lama dihapus!',
    // ── Screen Recording Cleanup ──
    advTitleScreenRec: 'Screen Recording Cleanup',
    advSubScreenRec: 'Rekaman layar',
    btnScanScreenRecDefault: '🔍 Scan Screen Recording',
    dailyReasonScreenRecPro: 'Menghapus Screen Recording adalah fitur Pro. Scan tetap gratis.',
    emptyNoScreenRec: 'Tidak ada rekaman layar ditemukan',
    subScreenRecCountSize: '{count} rekaman · {size}',
    modalDeleteScreenRecTitle: 'Hapus Screen Recording',
    modalDeleteScreenRecBody: 'Hapus {count} rekaman layar ({size})?',
    detailScreenRecDeleted: 'Rekaman dihapus',
    toastScreenRecDeleted: '✅ {size} rekaman layar dihapus!',
    // ── Unused App Cleaner ──
    advTitleUnused: 'Unused App Cleaner',
    advSubUnused: 'App tidak dipakai > 6 bulan',
    btnScanUnusedDefault: '🔍 Scan Aplikasi Jarang Dipakai',
    neverUsed: 'Tidak ada catatan pemakaian',
    toastUsageNeeded: 'Izin Akses penggunaan diperlukan untuk scan ini.',
    daysAgoSuffix: ' hari lalu',
    monthsAgoSuffixShort: ' bulan lalu',
    yearsAgoSuffix: ' tahun lalu',
    toastUnusedFound: 'Ditemukan {count} aplikasi jarang dipakai',
    toastAllAppsUsed: 'Semua aplikasi masih aktif dipakai',
    emptyAllAppsActive: 'Semua aplikasi masih aktif dipakai 👍',
    subAppsCountSize: '{count} app · {size}',
    btnUninstallSelectedDefault: '🗑 Uninstall Terpilih',
    toastSelectMinApp: 'Pilih minimal 1 aplikasi',
    modalUninstallTitle: 'Uninstall Aplikasi',
    modalUninstallBody: 'Uninstall {count} aplikasi: {names}?\n\nSistem Android akan meminta konfirmasi terpisah untuk tiap aplikasi.',
    toastUninstallResult: '{done}/{total} aplikasi berhasil di-uninstall',
    toastUninstallErrorPrefix: 'Uninstall error: ',
    // ── System Cache Cleaner ──
    advTitleSysCache: 'Buka Pengaturan Penyimpanan',
    advSubSysCache: 'Pengaturan bawaan Android',
    sysCacheDesc: 'SmartClean tidak dapat menghapus cache aplikasi lain, karena Android tidak mengizinkannya. Tombol ini hanya membuka pengaturan penyimpanan bawaan HP, tempat Anda bisa mengelolanya sendiri.',
    btnOpenBuiltinCleaner: '⚙️ Buka Pengaturan',
    toastOpenSettingsManualStorage: 'Buka Settings → Storage atau Phone Manager secara manual',
    toastOpenStorageSettingsFailedPrefix: 'Tidak bisa membuka Storage Settings: ',
    // ── Modal generic ──
    modalOk: 'OK', modalUnderstood: 'Mengerti', modalCancel: 'Cancel',
    // ── Storage mismatch info ──
    storageMismatchTitle: 'ℹ️ Kenapa Angka Storage Bisa Beda?',
    storageMismatchBody: 'Angka di SmartClean diambil langsung dari sistem Android (kapasitas nyata partisi penyimpanan), bukan dari kemasan HP.\n\n• Kapasitas "256GB" di kemasan selalu lebih besar dari kapasitas terpakai sebenarnya (hitungan desimal vs biner + ruang sistem) — ini normal di semua HP Android, bukan cuma di SmartClean.\n\n• Aplikasi cleaner bawaan HP (System Clean/Phone Manager) kadang menghitung partisi lain (system/vendor) yang tidak bisa dibersihkan siapa pun, jadi angkanya bisa lebih besar dari SmartClean.\n\nUntuk cek paling akurat, bandingkan dengan Settings → Storage bawaan Android — biasanya lebih dekat ke angka SmartClean.',
    // ── Before/After Result Panel ──
    rpTitle: '📊 Before & After',
    rpFreedTotal: 'Total Dibebaskan',
    rpLockedTeaser: '🔒 Detail Before/After tersedia di <b>Pro</b>',
    dailyReasonBeforeAfterPro: 'Before/After detail — grafik storage — adalah fitur Pro.',
    rpInternalStorage: '💾 Internal Storage',
    rpBefore: 'Before', rpAfter: 'After',
    // ── Upgrade modal ── (title "SmartClean Pro" intentionally not localized — brand+tier name)
    upgradeDefaultReason: 'Upgrade ke Pro untuk membuka semua fitur SmartClean tanpa batas.',
    upgradeReasonGeneric: 'Upgrade untuk membuka semua fitur tanpa batas.',
    upgradeBenefit1: '🚫 Tanpa iklan',
    upgradeBenefit2: '💬 WhatsApp Cleaner lengkap — termasuk Dokumen & Audio',
    upgradeBenefit3: '📷 Camera & Gallery Cleaner + Unused App Cleaner',
    upgradeBenefit4: '🗑 Hapus tanpa batas: File Besar, Download, APK, Screen Recording, Recently Deleted',
    upgradeBenefit5: '🔁 Duplicate Finder di semua storage',
    upgradeBenefit6: '🧹 Clean Now tanpa batas harian + detail Before/After',
    upgradeBuyLabel: 'Upgrade — Rp 49.999',
    upgradeBuyPrefix: 'Upgrade —',
    upgradeRestore: '↻ Pulihkan Pembelian',
    cpLabel: '🧹 Membersihkan file…',
    toastProActivated: '🎉 Pro berhasil diaktifkan — semua fitur terbuka!',
    purchaseUnavailable: 'Pembelian hanya tersedia lewat aplikasi yang terpasang dari Google Play.',
    purchaseProcessing: '⏳ Memproses…',
    purchaseFailedPrefix: 'Pembelian gagal: ',
    toastRestoreSuccess: '✅ Pembelian Pro berhasil dipulihkan!',
    toastRestoreNotFound: 'Tidak ada pembelian Pro ditemukan untuk akun Google Play ini.',
    // ── Back button / exit ──
    toastPressBackAgain: 'Tekan back lagi untuk keluar',
  },
  en: {
    // ── Splash / shell ──
    splashSub: 'Phone Storage Cleaner',
    scanInfoText: 'Scan speed depends on your Internal Storage capacity and how much junk there is to scan.',
    adBannerPlaceholder: 'Ad',
    // ── Privacy Policy gate (first launch) ──
    privacyTitle: 'Privacy Policy',
    privacySub: 'Please read & agree before continuing',
    privacyWebLink: '🔗 Read the full version on the web',
    privacyCheckLabel: 'I have read and agree to the Privacy Policy above',
    privacyDecline: 'Decline & Exit',
    privacyAccept: 'Agree & Continue',
    privacyLoadError: 'The Privacy Policy could not be loaded right now. Please contact ads.dev26@gmail.com.',
    privacyMustAccept: 'You need to agree to the Privacy Policy to use this app.',
    privacyClose: 'Close',
    // ── Welcome / permission explainer ──
    welcomeTitle: 'Welcome to SmartClean',
    welcomeBody: 'SmartClean needs storage access to find junk files. Your files are scanned on this phone and never uploaded. The free version shows Google AdMob ads.',
    welcomeSettingsHint: 'On the next screen, turn on "Allow access to manage all files", then press Back.',
    welcomeContinue: 'Continue',
    welcomeLater: 'Not now',
    welcomeLegalPrefix: 'By tapping Continue, you agree to the',
    welcomePrivacyLink: 'Privacy Policy',
    storageAccessTitle: '📁 Storage Access',
    storageAccessBody: 'SmartClean needs storage access to read the files on your phone. Without it, nothing can be scanned. Files are processed on your phone and never uploaded.',
    toastStorageNeeded: 'Storage access is needed for this scan.',
    storageNeededCard: 'Nothing has been scanned, because storage access is off.',
    btnStorageAllow: 'Allow Access',
    cleanLabelIdle: 'Not scanned yet',
    usageAccessTitle: '📊 Usage Access',
    usageAccessBody: 'To see apps you rarely use, SmartClean needs "Usage access". On the next screen, pick SmartClean and turn it on. Usage data is processed on your phone.',
    // ── Nav ──
    navClean: 'Clean', navStorage: 'Storage', navBattery: 'Battery', navAdvanced: 'Advanced',
    // ── App language row (Advanced tab) ──
    appLanguageLabel: 'App Language',
    adPrivacyLabel: 'Ad Privacy', adPrivacyManage: 'Manage',
    internalStorageLabel: 'Internal Storage', sdCardLabel: 'SD Card', ramMemoryLabel: 'RAM Memory',
    // ── Common ──
    selectAll: 'Select All',
    scanningEllipsis: '⏳ Scanning…',
    deleteSelected: '🗑 Delete Selected',
    tapMinSelect: 'Select at least 1 item',
    tapSelectFile: 'Select a file first',
    scanErrorPrefix: 'Scan error: ',
    deleteErrorPrefix: 'Delete error: ',
    toastDeletePartial: '{count} items deleted, {failed} could not be deleted.',
    toastTrashNotCleaned: 'No items could be deleted.',
    toastTrashPartial: '{size} deleted, {left} could not be deleted.',
    integrityWarning: '⚠️ This device or install looks non-standard (root/emulator/debugger/signature mismatch detected).',
    proLockPro: '🔒 PRO',
    proLock1PerDay: '🔒 1 file/day',
    proLockPlain: '🔒',
    // ── Clean section ──
    cleanLabelDefault: 'Junk Found',
    cleanLabelScanning: 'Scanning…',
    btnScanJunkDefault: '🔍 Scan Junk',
    btnCleanNowDefault: '🧹 Clean Now',
    btnCleanNowBusy: '⏳ Cleaning…',
    modalNotifTitle: '🔔 Notification Access Not Enabled',
    modalNotifBody: 'SmartClean can\'t read notifications yet.\n\nTap OK to open Settings and enable "Notification Access" for SmartClean.',
    toastScanDone: 'Scan complete! Found {size} of junk.',
    modalConfirmCleanTitle: 'Confirm Clean',
    modalConfirmCleanBody: 'Delete {size} from: {names}?',
    detailTotalFilesCleaned: 'Total files cleaned',
    toastCleanFailedPrefix: 'Clean failed: ',
    dailyLimitClean: 'Clean Now on the Free tier is limited to 1x/day. Upgrade to Pro to clean without limits.',
    cleanItemTmpTitle: 'Temporary Files', cleanItemTmpSub: 'tmp · temp · thumbs',
    cleanItemMsgTitle: 'WA Database (.crypt14)', cleanItemMsgSub: 'Keeps the newest file',
    cleanItemJunkTitle: 'Junk & Ad Files', cleanItemJunkSub: 'ads · cache · residual',
    cleanItemNotifTitle: 'Notifications', cleanItemNotifSub: 'Clear leftover notifications',
    notifCountLabel: '{count} notifications',
    // ── Recently Deleted ──
    advTitleTrash: 'Recently Deleted',
    advSubTrash: 'Photos, videos & files in the system trash',
    systemTrash: 'System Trash',
    btnScanTrashDefault: 'Scan Recently Deleted',
    btnCleanTrashDefault: '🧹 Delete Permanently',
    toastTrashFound: 'Recently Deleted: {size}',
    trashEmpty: 'System trash is empty',
    trashSubWithItems: '{count} items in trash · {size}',
    dailyReasonTrashPro: 'Permanently deleting Recently Deleted items is a Pro feature.',
    modalTrashDeleteTitle: '🗑️ Delete Permanently',
    modalTrashDeleteBody: 'Permanently delete {size} from the system trash?\n\nFiles can\'t be recovered after this.',
    btnTrashDeleting: '⏳ Deleting…',
    detailTrashCleaned: 'Recently Deleted cleared',
    detailStorageFreed: 'Storage freed',
    detailStatus: 'Status',
    statusPermanentlyDeleted: 'Permanently deleted',
    toastTrashCleaned: '✅ Recently Deleted cleared successfully!',
    toastFailedPrefix: 'Failed: ',
    // ── In-app update ──
    updateAvailableToast: '⬇️ Downloading update in the background…',
    updateReadyTitle: 'Update Ready',
    updateReadyBody: 'The latest version has finished downloading. Restart the app now to install it?',
    // ── Storage section ──
    sdCardNotDetected: 'Not detected',
    storagePctUsedSuffix: '% used',
    ramUsedTotalSuffix: ' used / {total} total — {pct}%',
    // ── Battery section ──
    batteryChecking: 'Checking…',
    batteryCharging: '⚡ Charging',
    batteryNotCharging: '🔋 Not charging',
    subtitleInternalMemory: 'RAM',
    labelTotalRam: 'Total RAM', labelUsedRam: 'Used RAM', labelFreeRam: 'Free RAM',
    // ── Advanced — groups ──
    groupSocialMedia: 'Social Media Cleaner',
    groupDeepCleaner: 'Deep Cleaner',
    // ── WhatsApp Cleaner ──
    advTitleWA: 'WhatsApp Cleaner',
    advSubWA: 'WhatsApp & WhatsApp Business',
    tabVideo: 'Video', tabPhoto: 'Photo', tabDocument: 'Document', tabAudio: 'Audio', tabScreenshot: 'Screenshot',
    filterKeep: 'Keep',
    filter3Months: 'Last 3 Months', filter6Months: 'Last 6 Months', filter1MonthPro: 'Last 1 Month (🔒 Pro)', filter1Month: 'Last 1 Month',
    btnScanWADefault: '🔍 Scan WhatsApp',
    dailyReasonWADocAudio: 'WhatsApp Cleaner for Documents & Audio is a Pro feature. Free is Video & Photo only.',
    emptyNoOldFiles: 'No old files',
    subOldFilesCount: '{count} old files · {size}',
    toastWAFound: 'Found {count} old files · {kept} files kept',
    toastWAScanErrorPrefix: 'WA scan error: ',
    modalDeleteWATitle: 'Delete WA Files',
    modalDeleteWABody: 'Delete {count} WhatsApp files ({size})?',
    detailFilesDeleted: 'Files deleted',
    detailSource: 'Source',
    sourceWAMedia: 'WhatsApp Media',
    toastWADeleted: '✅ {size} of WhatsApp media deleted!',
    // ── Telegram Cleaner ──
    headerUpgrade: 'Upgrade',
    toastTestSwitchedFree: 'Free mode (test build). Restore Purchase to go back to Pro.',
    advTitleTelegram: 'Telegram Cleaner',
    advSubTelegram: 'Telegram media + cache guide',
    btnScanTgDefault: '🔍 Scan Telegram',
    tgCacheTitle: "💡 Telegram's cache is much bigger than what can be scanned",
    tgCacheBody: "Android doesn't let other apps read Telegram's cache. Clear it from inside Telegram:",
    tgCacheStep1: 'Open <b>Settings → Data and Storage</b>',
    tgCacheStep2: 'Tap <b>Storage Usage → Clear Cache</b>',
    btnOpenTelegram: '✈️ Open Telegram',
    toastTgNotInstalled: 'Telegram is not installed on this phone',
    toastTgFound: 'Found {count} old files',
    toastTgScanErrorPrefix: 'Telegram scan error: ',
    modalDeleteTgTitle: 'Delete Telegram Files',
    modalDeleteTgBody: 'Delete {count} Telegram files ({size})?',
    sourceTelegramMedia: 'Telegram Media',
    toastTgDeleted: '✅ {size} of Telegram media deleted!',
    // ── Camera / Gallery Cleaner ──
    advTitleCamera: 'Camera & Gallery Cleaner',
    advSubCamera: 'Old photos & videos',
    dailyReasonCameraPro: 'Camera & Gallery Cleaner is a Pro feature.',
    dailyReasonUnusedPro: 'Unused App Cleaner is a Pro feature.',
    btnScanCamDefault: '🔍 Scan Camera Roll',
    toastCamFound: '{count} old files found',
    modalDeleteCamTitle: 'Delete Camera Files',
    modalDeleteCamBody: 'Delete {count} files ({size})?',
    detailCamDeleted: 'Camera files deleted',
    detailOlderThan: 'Older than',
    monthsAgoSuffix: ' months ago',
    toastCamDeleted: '✅ {size} of old photos/videos deleted!',
    // ── Duplicate Finder ──
    advTitleDup: 'Duplicate Finder',
    advSubDup: 'Find & delete duplicates',
    dupScopeAll: 'All Storage', dupScopePhotos: 'Photos Only', dupScopeVideos: 'Videos Only',
    btnScanDupDefault: '🔍 Scan Duplicates',
    dupHashing: 'Hashing files…',
    dupCollecting: 'Collecting files ({pct}%)…',
    dupHashingPct: 'Computing MD5 hash ({pct}%)…',
    dupComparing: 'Comparing ({pct}%)…',
    emptyNoDuplicates: 'No duplicates found',
    toastDupFound: '{count} duplicate groups · ~{size} can be freed',
    subDupGroupsFound: '{count} duplicate groups found',
    unitFilesIdentical: ' identical files',
    dupLockedGroups: '🔒 {count} more duplicate groups',
    dailyReasonDupHidden: 'Viewing & deleting all duplicate groups — not just the first {cap} — is a Pro feature.',
    labelPro: 'Pro',
    btnAutoSelectDefault: 'Auto Select',
    toastAutoSelected: '{count} files auto-selected · {size}',
    btnDeleteDuplicatesDefault: '🗑 Delete Duplicates',
    modalDeleteDupTitle: 'Delete Duplicates',
    modalDeleteDupBody: 'Delete {count} duplicate files ({size})?',
    detailDupDeleted: 'Duplicates deleted',
    detailOriginalFiles: 'Original files',
    statusIntact: 'Intact (kept)',
    toastDupDeleted: '✅ {size} of duplicates deleted!',
    // ── Big File Cleaner ──
    advTitleBigFile: 'Big File Cleaner',
    advSubBigFile: 'Files > 100MB',
    btnScanBigFileDefault: '🔍 Scan Big Files',
    dailyReasonBigFile: 'The Free tier can delete 1 big file per day. Upgrade to Pro to delete them all at once, unlimited.',
    emptyNoBigFiles: 'No files > 100MB',
    subFilesCountSize: '{count} files · {size}',
    toastFoundItemsSize: 'Found {count} items · {size}',
    modalDeleteBigFileTitle: 'Delete Big Files',
    modalDeleteBigFileBody: 'Delete {count} files ({size})?',
    detailBigFileDeleted: 'Big files deleted',
    toastBigFileDeleted: '✅ {size} of big files deleted!',
    // ── APK Installer Cleaner ──
    advTitleApk: 'APK Installer Cleaner',
    advSubApk: 'Installer files (.apk)',
    btnScanApkDefault: '🔍 Scan APK Files',
    dailyReasonApkPro: 'Deleting APK installer files is a Pro feature. Scanning stays free.',
    emptyNoApk: 'No APK files found',
    subApkCountSize: '{count} APKs · {size}',
    modalDeleteApkTitle: 'Delete APK Files',
    modalDeleteApkBody: 'Delete {count} APK installer files ({size})?',
    detailApkDeleted: 'APKs deleted',
    toastApkDeleted: '✅ {size} of APK files deleted!',
    // ── Empty Folder Cleanup ──
    advTitleEmptyFolder: 'Empty Folder Cleanup',
    advSubEmptyFolder: 'Empty folders',
    btnScanEmptyFolderDefault: '🔍 Scan Empty Folders',
    emptyNoEmptyFolders: 'No empty folders',
    subEmptyFolderCount: '{count} empty folders',
    modalDeleteEmptyFolderTitle: 'Delete Empty Folders',
    modalDeleteEmptyFolderBody: 'Delete {count} empty folders?',
    detailEmptyFolderDeleted: 'Empty folders deleted',
    statusNeater: 'Neater',
    toastEmptyFolderDeleted: '✅ {count} empty folders deleted!',
    // ── Download Folder Cleanup ──
    advTitleDownload: 'Download Folder Cleanup',
    advSubDownload: 'Files > 90 days',
    downloadDesc: 'Scan files in the Download folder older than 90 days.',
    btnScanDownloadDefault: '🔍 Scan Downloads',
    dailyReasonDownload: 'The Free tier can delete 1 Download file per day. Upgrade to Pro to delete them all at once, unlimited.',
    emptyNoDownloadOld: 'No old files in the Download folder',
    modalDeleteDownloadTitle: 'Delete Old Download Files',
    modalDeleteDownloadBody: 'Delete {count} Download files older than 90 days ({size})?',
    detailDownloadDeleted: 'Download files deleted',
    toastDownloadDeleted: '✅ {size} of old Download files deleted!',
    // ── Screen Recording Cleanup ──
    advTitleScreenRec: 'Screen Recording Cleanup',
    advSubScreenRec: 'Screen recordings',
    btnScanScreenRecDefault: '🔍 Scan Screen Recordings',
    dailyReasonScreenRecPro: 'Deleting Screen Recordings is a Pro feature. Scanning stays free.',
    emptyNoScreenRec: 'No screen recordings found',
    subScreenRecCountSize: '{count} recordings · {size}',
    modalDeleteScreenRecTitle: 'Delete Screen Recordings',
    modalDeleteScreenRecBody: 'Delete {count} screen recordings ({size})?',
    detailScreenRecDeleted: 'Recordings deleted',
    toastScreenRecDeleted: '✅ {size} of screen recordings deleted!',
    // ── Unused App Cleaner ──
    advTitleUnused: 'Unused App Cleaner',
    advSubUnused: 'Apps unused > 6 months',
    btnScanUnusedDefault: '🔍 Scan Rarely-Used Apps',
    neverUsed: 'No usage record',
    toastUsageNeeded: 'Usage access is needed for this scan.',
    daysAgoSuffix: ' days ago',
    monthsAgoSuffixShort: ' months ago',
    yearsAgoSuffix: ' years ago',
    toastUnusedFound: 'Found {count} rarely-used apps',
    toastAllAppsUsed: 'All apps are still actively used',
    emptyAllAppsActive: 'All apps are still actively used 👍',
    subAppsCountSize: '{count} apps · {size}',
    btnUninstallSelectedDefault: '🗑 Uninstall Selected',
    toastSelectMinApp: 'Select at least 1 app',
    modalUninstallTitle: 'Uninstall Apps',
    modalUninstallBody: 'Uninstall {count} apps: {names}?\n\nAndroid will ask for separate confirmation for each app.',
    toastUninstallResult: '{done}/{total} apps uninstalled successfully',
    toastUninstallErrorPrefix: 'Uninstall error: ',
    // ── System Cache Cleaner ──
    advTitleSysCache: 'Open Storage Settings',
    advSubSysCache: 'Android built-in settings',
    sysCacheDesc: 'SmartClean cannot clear the cache of other apps because Android does not allow it. This button only opens the built-in storage settings on your phone, where you can manage it yourself.',
    btnOpenBuiltinCleaner: '⚙️ Open Settings',
    toastOpenSettingsManualStorage: 'Open Settings → Storage or Phone Manager manually',
    toastOpenStorageSettingsFailedPrefix: 'Could not open Storage Settings: ',
    // ── Modal generic ──
    modalOk: 'OK', modalUnderstood: 'Got it', modalCancel: 'Cancel',
    // ── Storage mismatch info ──
    storageMismatchTitle: 'ℹ️ Why Can Storage Numbers Differ?',
    storageMismatchBody: 'SmartClean\'s numbers come straight from Android\'s system (the real capacity of the storage partition), not from the phone\'s box.\n\n• A "256GB" box capacity is always bigger than the real usable capacity (decimal vs. binary counting + system space) — this is normal on every Android phone, not just SmartClean.\n\n• Your phone\'s built-in cleaner app (System Clean/Phone Manager) sometimes counts other partitions (system/vendor) that nobody can ever clean, so its number can look bigger than SmartClean\'s.\n\nFor the most accurate check, compare with Android\'s own Settings → Storage — it\'s usually closer to SmartClean\'s number.',
    // ── Before/After Result Panel ──
    rpTitle: '📊 Before & After',
    rpFreedTotal: 'Total Freed',
    rpLockedTeaser: '🔒 Before/After detail is available in <b>Pro</b>',
    dailyReasonBeforeAfterPro: 'Before/After detail — storage charts — is a Pro feature.',
    rpInternalStorage: '💾 Internal Storage',
    rpBefore: 'Before', rpAfter: 'After',
    // ── Upgrade modal ── (title "SmartClean Pro" intentionally not localized — brand+tier name)
    upgradeDefaultReason: 'Upgrade to Pro to unlock every SmartClean feature, unlimited.',
    upgradeReasonGeneric: 'Upgrade to unlock every feature, unlimited.',
    upgradeBenefit1: '🚫 No ads',
    upgradeBenefit2: '💬 Full WhatsApp Cleaner — including Documents & Audio',
    upgradeBenefit3: '📷 Camera & Gallery Cleaner + Unused App Cleaner',
    upgradeBenefit4: '🗑 Unlimited delete: Big Files, Downloads, APKs, Screen Recordings, Recently Deleted',
    upgradeBenefit5: '🔁 Duplicate Finder across all storage',
    upgradeBenefit6: '🧹 No daily limit on Clean Now + Before/After detail',
    upgradeBuyLabel: 'Upgrade — Rp 49.999',
    upgradeBuyPrefix: 'Upgrade —',
    upgradeRestore: '↻ Restore Purchase',
    cpLabel: '🧹 Cleaning files…',
    toastProActivated: '🎉 Pro activated — every feature unlocked!',
    purchaseUnavailable: 'Purchases are only available through the app installed from Google Play.',
    purchaseProcessing: '⏳ Processing…',
    purchaseFailedPrefix: 'Purchase failed: ',
    toastRestoreSuccess: '✅ Pro purchase restored successfully!',
    toastRestoreNotFound: 'No Pro purchase found for this Google Play account.',
    // ── Back button / exit ──
    toastPressBackAgain: 'Press back again to exit',
  },
};

function t(key, vars) {
  let str = (I18N[currentLang] && I18N[currentLang][key]) || I18N.id[key] || key;
  if (vars) Object.keys(vars).forEach(k => { str = str.split('{' + k + '}').join(vars[k]); });
  return str;
}

function applyStaticI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (el.hasAttribute('data-i18n-html')) el.innerHTML = t(key);
    else el.textContent = t(key);
  });
  document.documentElement.lang = currentLang;
}
// Applied immediately (not deferred into init()) so the splash screen and the Privacy
// Policy gate — both visible before init()'s 2.5s timeout ever fires — show the right
// language from the very first frame instead of flashing the default momentarily.
applyStaticI18n();

function setLang(lang) {
  currentLang = (lang === 'en') ? 'en' : 'id';
  localStorage.setItem(LANG_CACHE_KEY, currentLang);
  applyStaticI18n();
  const btn = document.getElementById('btnLangToggle');
  if (btn) btn.textContent = currentLang === 'id' ? 'EN' : 'ID'; // shows the language you'd switch TO
  // Advanced-tab language row (second entry point — see DEVELOP.md) mirrors the same state.
  const idOpt = document.getElementById('langOptId');
  const enOpt = document.getElementById('langOptEn');
  if (idOpt) idOpt.classList.toggle('active', currentLang === 'id');
  if (enOpt) enOpt.classList.toggle('active', currentLang === 'en');
  // applyStaticI18n() just reset these tabs' live values to their placeholder text.
  storageInit = false;
  batteryInit = false;
  if (document.getElementById('sec-storage').classList.contains('active')) initStorage();
  if (document.getElementById('sec-battery').classList.contains('active')) initBattery();
}
window.toggleLang = function() { setLang(currentLang === 'id' ? 'en' : 'id'); };

// ── Demo state (simulated values for browser preview) ──
const demo = {
  storageUsed:  42 * 1024 * 1024 * 1024,    // 42 GB
  storageTotal: 256 * 1024 * 1024 * 1024,   // 256 GB
  ramUsed:    3.8 * 1024 * 1024 * 1024,     // 3.8 GB
  ramTotal:     6 * 1024 * 1024 * 1024,     // 6 GB
};

// ════════════════════════════════════════
//  UTILITIES
// ════════════════════════════════════════
function fmt(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024, sizes = ['B','KB','MB','GB','TB'];
  const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}
function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('id-ID', { day:'2-digit', month:'short', year:'numeric' });
}
function toast(msg, type = '', dur = 3000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast' + (type ? ' ' + type : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.classList.add('hiding'); setTimeout(() => el.classList.add('hidden'), 300); }, dur);
}
function showModal(title, body, onOk) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').textContent  = body;
  document.getElementById('modal').classList.remove('hidden');
  const cancelBtn = document.getElementById('modalCancel');
  cancelBtn.style.display = onOk ? '' : 'none';
  document.getElementById('modalOk').textContent = onOk ? t('modalOk') : t('modalUnderstood');
  document.getElementById('modalOk').onclick = () => {
    document.getElementById('modal').classList.add('hidden');
    cancelBtn.style.display = '';
    document.getElementById('modalOk').textContent = t('modalOk');
    if (onOk) onOk();
  };
  cancelBtn.onclick = () => {
    document.getElementById('modal').classList.add('hidden');
  };
}
// Explains a common source of user confusion: SmartClean reads the real /data partition
// via Android's own statvfs-based API, which almost never matches a phone box's marketing
// capacity (e.g. "256GB") or an OEM cleaner widget's own number — both gaps are normal,
// not a SmartClean bug, so this heads off "kenapa beda sama HP saya?" support complaints.
window.showStorageMismatchInfo = function() {
  showModal(t('storageMismatchTitle'), t('storageMismatchBody'));
};

function setRingProgress(arcEl, pct) {
  const offset = 427 - (427 * Math.min(pct, 1));
  arcEl.style.strokeDashoffset = offset;
}

// ════════════════════════════════════════
//  STATS CAPTURE  (for Before/After)
// ════════════════════════════════════════
async function captureStats() {
  let used = demo.storageUsed, total = demo.storageTotal;
  try {
    if (DeviceInfo) {
      const s = await DeviceInfo.getStorageStats();
      if (s.internalTotal > 0) { used = s.internalUsed; total = s.internalTotal; }
    }
  } catch(e) { /* keep fallback so the panel still renders */ }
  return { storage: { used, total, pct: Math.round(used / total * 100) } };
}

// Compute "after" state from "before" by subtracting freed bytes.
// Using math instead of re-reading the plugin prevents the result from
// resetting on repeated cleans when the OS replenishes cache quickly.
function computeAfter(before, storageFreed = 0) {
  const stUsed = Math.max(0, before.storage.used - storageFreed);
  return {
    storage: { used: stUsed, total: before.storage.total,
               pct: Math.round(stUsed / before.storage.total * 100) }
  };
}

// ════════════════════════════════════════
//  BEFORE / AFTER RESULT PANEL
// ════════════════════════════════════════
/**
 * @param {object} before  - { storage:{used,total,pct} }
 * @param {object} after   - same shape
 * @param {number} freed   - bytes freed (total)
 * @param {Array}  details - [{ icon, label, value }]
 */
function showResultPanel(before, after, freed, details) {
  const panel = document.getElementById('resultPanel');
  const body  = document.getElementById('resultBody');

  // Free tier: Before/After detail is a Pro feature — still surface the win
  // (bytes freed) as a motivating teaser, without the full stats breakdown.
  if (!isPro) {
    body.innerHTML = `
      <div class="rp-freed">
        <div class="rp-freed-num">${fmt(freed)}</div>
        <div class="rp-freed-sub">${t('rpFreedTotal')}</div>
      </div>
      <div class="rp-locked" onclick="closeResultPanel(); openUpgradeModal(t('dailyReasonBeforeAfterPro'));">
        ${t('rpLockedTeaser')}
      </div>
    `;
    panel.classList.remove('hidden');
    return;
  }

  const sB = before.storage, sA = after.storage;
  const sDiff = sB.pct - sA.pct;  // positive = improvement

  body.innerHTML = `
    <div class="ba-section">
      <div class="ba-lbl">${t('rpInternalStorage')}</div>
      <div class="ba-row">
        <span class="ba-tag before">${t('rpBefore')}</span>
        <div class="ba-track"><div class="ba-fill-b" id="baSB" style="width:0%"></div></div>
        <span class="ba-pct">${sB.pct}%</span>
        <span class="ba-badge neutral">—</span>
      </div>
      <div class="ba-row">
        <span class="ba-tag after">${t('rpAfter')}</span>
        <div class="ba-track"><div class="ba-fill-a" id="baSA" style="width:0%"></div></div>
        <span class="ba-pct">${sA.pct}%
          ${sDiff > 0 ? `<span class="ba-arr">↓${sDiff}%</span>` : ''}
        </span>
        <span class="ba-badge${sDiff <= 0 ? ' neutral' : ''}">
          ${sDiff > 0 ? '↓ ' + fmt(sB.used - sA.used) : '—'}
        </span>
      </div>
    </div>

    <div class="rp-div"></div>

    <div class="rp-freed">
      <div class="rp-freed-num">${fmt(freed)}</div>
      <div class="rp-freed-sub">${t('rpFreedTotal')}</div>
    </div>

    <div class="rp-details">
      ${details.map(d => `
        <div class="rp-detail">
          <span class="rp-detail-ico">${d.icon}</span>
          <span class="rp-detail-txt">${d.label}</span>
          <span class="rp-detail-val">${d.value}</span>
        </div>`).join('')}
    </div>
  `;

  panel.classList.remove('hidden');

  // Animate bars in after DOM settles
  requestAnimationFrame(() => {
    setTimeout(() => {
      const baSB = document.getElementById('baSB');
      const baSA = document.getElementById('baSA');
      if (baSB) baSB.style.width = sB.pct + '%';
      if (baSA) baSA.style.width = sA.pct + '%';
    }, 60);
  });
}

window.closeResultPanel = function() {
  const panel = document.getElementById('resultPanel');
  if (panel.classList.contains('hidden')) return; // keep finished scan results on a tab switch
  panel.classList.add('hidden');
  resetClean();
};

function setScreenAwake(on) {
  if (AppManager) AppManager.setKeepScreenOn({ enabled: on }).catch(() => {});
}
function showOpProgress() {
  document.getElementById('opProgress').classList.remove('hidden');
  setScreenAwake(true);
}
function hideOpProgress() {
  document.getElementById('opProgress').classList.add('hidden');
  setScreenAwake(false);
}

// data-i18n is updated too, so a language switch re-renders the current state's label.
function setCleanLabel(key) {
  const el = document.getElementById('cleanLabel');
  el.dataset.i18n = key;
  el.textContent = t(key);
}

function resetClean() {
  if (scanProgressActive) return; // a running scan owns the ring
  cleanSelected.clear();
  cleanData = {};
  notifCount = 0;
  document.getElementById('cleanList').innerHTML = '';
  document.getElementById('cleanSize').textContent = '—';
  setCleanLabel('cleanLabelIdle');
  document.getElementById('cleanRingArc').style.strokeDashoffset = '427';
  document.getElementById('cleanActions').style.display = 'none';
}

// ════════════════════════════════════════
//  NAVIGATION
// ════════════════════════════════════════
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const sec = btn.dataset.sec;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('sec-' + sec).classList.add('active');
    document.getElementById('btnScanClean').style.display = sec === 'clean' ? 'flex' : 'none';
    closeResultPanel();
    if (sec === 'storage')  initStorage();
    if (sec === 'battery') initBattery();
  });
});

// ════════════════════════════════════════
//  CLEAN SECTION
// ════════════════════════════════════════
// "App Cache" / "Browser Cache" / "Game Cache" buckets were removed: Android's scoped
// storage (Android 11+) blocks any third-party app — SmartClean included, regardless of
// permissions granted — from reading or clearing OTHER apps' Android/data/<pkg>/cache.
// Those buckets only ever reported SmartClean's own trivial cache or a permanent 0, which
// looked like a working feature but never was. The old "Browser Cleaner" advance-menu
// card (a deep-link to the OS's own storage cleaner) was removed for the same reason;
// Telegram Cleaner took its slot since it operates on public, non-scoped storage.
// title/sub are getters (not plain strings) so this stays correctly translated after a
// language switch without needing its own re-render hook — each access just re-reads
// the current t() value instead of a value captured once at module load time.
const CLEAN_ITEMS = [
  { id:'tmp',   icon:'🗂️',  get title(){ return t('cleanItemTmpTitle'); },   get sub(){ return t('cleanItemTmpSub'); },   type:'TMP' },
  { id:'msg',   icon:'💬',  get title(){ return t('cleanItemMsgTitle'); },   get sub(){ return t('cleanItemMsgSub'); },   type:'MSG' },
  { id:'junk',  icon:'🗑️',  get title(){ return t('cleanItemJunkTitle'); },  get sub(){ return t('cleanItemJunkSub'); },  type:'JUNK' },
  { id:'notif', icon:'🔔',  get title(){ return t('cleanItemNotifTitle'); }, get sub(){ return t('cleanItemNotifSub'); }, type:'NOTIF' },
];

let cleanData = {};
let cleanSelected = new Set();
let notifCount = 0; // notifications are counted, never converted to bytes

function cleanItemValue(id) {
  return id === 'notif' ? t('notifCountLabel', { count: notifCount }) : fmt(cleanData[id] || 0);
}

function renderCleanList(results) {
  const list = document.getElementById('cleanList');
  list.innerHTML = '';
  let totalBytes = 0;
  notifCount = results.notifCount || 0;

  CLEAN_ITEMS.forEach(item => {
    const bytes = results[item.id] || 0;
    totalBytes += bytes;
    cleanData[item.id] = bytes;
    const card = document.createElement('div');
    card.className = 'clean-card';
    card.dataset.id = item.id;
    card.innerHTML = `
      <div class="cc-icon">${item.icon}</div>
      <div class="cc-body">
        <div class="cc-title">${item.title}</div>
        <div class="cc-sub">${item.sub}</div>
      </div>
      <div class="cc-size">${cleanItemValue(item.id)}</div>
      <div class="cc-check"></div>`;
    card.addEventListener('click', () => toggleCleanCard(item.id, card));
    list.appendChild(card);
  });

  document.getElementById('cleanSize').textContent = fmt(totalBytes);
  setRingProgress(document.getElementById('cleanRingArc'), Math.min(totalBytes / (2 * 1024 * 1024 * 1024), 1));
  document.getElementById('cleanActions').style.display = totalBytes > 0 || notifCount > 0 ? 'flex' : 'none';
  return totalBytes;
}

function toggleCleanCard(id, card) {
  if (cleanSelected.has(id)) { cleanSelected.delete(id); card.classList.remove('selected'); }
  else                        { cleanSelected.add(id);   card.classList.add('selected'); }
}

// Without storage access Android hides the files, so a scan would "find" 0 B of junk.
// Say that nothing was scanned instead of reporting a clean phone.
function renderStorageNeeded() {
  resetClean();
  const list = document.getElementById('cleanList');
  list.innerHTML = `
    <div class="empty-state">
      <div data-i18n="storageNeededCard">${t('storageNeededCard')}</div>
      <button class="btn-primary" id="btnStorageAllow" style="margin-top:14px" data-i18n="btnStorageAllow">${t('btnStorageAllow')}</button>
    </div>`;
  document.getElementById('btnStorageAllow').onclick = async () => {
    try { await AppManager.requestStorageAccess(); } catch (_) {}
    if ((await getPermissionStatus()).storage) scanClean({ auto: true });
  };
}

async function scanClean(opts = {}) {
  const btn = document.getElementById('btnScanClean');
  if (btn.disabled) return;
  // The automatic launch scan never opens a prompt; a tap on Scan does.
  const allowed = opts.auto ? (await getPermissionStatus()).storage : await ensureStorageAccess();
  if (!allowed) { renderStorageNeeded(); return; }
  if (btn.disabled) return;
  btn.innerHTML = `<span>⏳</span> ${t('cleanLabelScanning')}`;
  btn.disabled = true;
  cleanSelected.clear();
  setScreenAwake(true);
  document.getElementById('cleanRing').classList.add('ring-scanning');
  setCleanLabel('cleanLabelScanning');
  const scanInfoEl = document.querySelector('.scan-info-text');
  if (scanInfoEl) scanInfoEl.classList.add('si-active');
  scanProgressActive = true;
  updateScanRingProgress(0);

  let demoTicker = null;
  let scanned = false;
  try {
    let results = {};
    if (FileCleaner) {
      const res = await FileCleaner.scanJunkFiles();
      results = res.data || {};
      // Not on the automatic launch scan — another permission prompt right after the
      // Welcome screen is exactly the friction that screen exists to remove.
      if (!results.notifAccessGranted && !opts.auto) {
        setTimeout(() => showModal(
          t('modalNotifTitle'),
          t('modalNotifBody'),
          async () => { try { await FileCleaner.requestNotificationAccess(); } catch(e) {} }
        ), 500);
      }
    } else {
      // No native plugin (browser preview) — simulate a running percentage so the ring is testable.
      let pct = 0;
      demoTicker = setInterval(() => { pct = Math.min(96, pct + 6); updateScanRingProgress(pct); }, 110);
      results = { tmp:45*1024*1024, msg:12*1024*1024, junk:88*1024*1024,
                  notifCount: 7, notifAccessGranted: true };
      await new Promise(r => setTimeout(r, 1800));
    }
    updateScanRingProgress(100);
    const total = renderCleanList(results);
    scanned = true;
    toast(t('toastScanDone', { size: fmt(total) }));
  } catch(e) {
    toast(t('scanErrorPrefix') + e.message, 'error');
  } finally {
    if (demoTicker) clearInterval(demoTicker);
    scanProgressActive = false;
    btn.innerHTML = `<span>🔍</span> ${t('btnScanJunkDefault').replace(/^🔍\s*/, '')}`;
    btn.disabled = false;
    setScreenAwake(false);
    document.getElementById('cleanRing').classList.remove('ring-scanning');
    setCleanLabel(scanned ? 'cleanLabelDefault' : 'cleanLabelIdle');
    if (!scanned) document.getElementById('cleanSize').textContent = '—';
    if (scanInfoEl) scanInfoEl.classList.remove('si-active');
  }
}

async function cleanNow() {
  if (cleanSelected.size === 0) { toast(t('tapMinSelect'), 'error'); return; }
  if (!checkDailyLimit('clean', t('dailyLimitClean'))) return;
  const types  = [...cleanSelected];
  const totalBytes = types.reduce((s, id) => s + (cleanData[id] || 0), 0);
  const itemNames  = types.map(id => { const it = CLEAN_ITEMS.find(i=>i.id===id); return (it && it.title) || id; }).join(', ');

  const amount = [totalBytes > 0 || !cleanSelected.has('notif') ? fmt(totalBytes) : '',
                  cleanSelected.has('notif') ? cleanItemValue('notif') : ''].filter(Boolean).join(' + ');
  showModal(t('modalConfirmCleanTitle'), t('modalConfirmCleanBody', { size: amount, names: itemNames }), async () => {
    const btn = document.getElementById('btnCleanNow');
    btn.disabled = true;
    btn.textContent = t('btnCleanNowBusy');
    setScreenAwake(true);
    cleanProgressActive = true;
    showCleanProgressPopup();

    let demoTicker = null;
    let succeeded = false;
    try {
      const before = await captureStats();

      // Report what was actually deleted, not the pre-clean scan estimate.
      let freed = totalBytes;
      let actual = null; // per-category result from the native side
      if (FileCleaner) {
        const res = await FileCleaner.cleanJunkFiles({ types });
        freed = res.freedBytes || 0;
        actual = res;
      } else {
        // No native plugin (browser preview) — simulate a running percentage.
        let pct = 0;
        demoTicker = setInterval(() => { pct = Math.min(96, pct + 7); updateCleanProgressPopup(pct); }, 130);
        demo.storageUsed = Math.max(0, demo.storageUsed - totalBytes);
        await new Promise(r => setTimeout(r, 1500));
      }
      updateCleanProgressPopup(100);

      const after = computeAfter(before, freed);
      await loadStorageInfo();

      const details = types.map(id => {
        const item = CLEAN_ITEMS.find(i => i.id === id);
        return { icon: (item && item.icon) || '✅', label: (item && item.title) || id, value: !actual ? cleanItemValue(id)
                 : id === 'notif' ? t('notifCountLabel', { count: actual.notifCleared || 0 })
                 : fmt(actual[id] || 0) };
      });
      details.push({ icon:'📁', label: t('detailTotalFilesCleaned'), value: fmt(freed) });

      markDailyUsed('clean');
      showResultPanel(before, after, freed, details);
      succeeded = true;
    } catch(e) {
      toast(t('toastCleanFailedPrefix') + e.message, 'error');
    } finally {
      if (demoTicker) clearInterval(demoTicker);
      cleanProgressActive = false;
      hideCleanProgressPopup();
      btn.disabled = false;
      btn.textContent = t('btnCleanNowDefault');
      // Keep the screen on a bit longer so the before/after result panel doesn't get cut
      // off by the OS's own screen timeout right as it appears.
      if (succeeded) setTimeout(() => setScreenAwake(false), 12000);
      else setScreenAwake(false);
    }
  });
}

// ════════════════════════════════════════
//  RECENTLY DELETED
// ════════════════════════════════════════
let _trashBytes = 0;

async function scanTrash() {
  if (!(await ensureStorageAccess())) return;
  const btn = document.getElementById('btnScanTrash');
  btn.querySelector('span:last-child').textContent = t('scanningEllipsis');
  btn.disabled = true;
  closeResultPanel();
  try {
    if (FileCleaner) {
      const res = await FileCleaner.scanRecentlyDeleted();
      _trashBytes = res.sizeBytes || 0;
      const count = res.count || 0;
      document.getElementById('trashSize').textContent = fmt(_trashBytes);
      document.getElementById('trashSub').textContent  =
        _trashBytes > 0
          ? t('trashSubWithItems', { count, size: fmt(_trashBytes) })
          : t('trashEmpty');
      document.getElementById('trashBtns').style.display = _trashBytes > 0 ? '' : 'none';
      toast(_trashBytes > 0 ? t('toastTrashFound', { size: fmt(_trashBytes) }) : t('trashEmpty'));
    } else {
      _trashBytes = 320 * 1024 * 1024;
      document.getElementById('trashSize').textContent = fmt(_trashBytes);
      document.getElementById('trashSub').textContent  = t('trashSubWithItems', { count: 47, size: fmt(_trashBytes) });
      document.getElementById('trashBtns').style.display = '';
    }
  } catch(e) {
    toast(t('scanErrorPrefix') + e.message, 'error');
  } finally {
    btn.querySelector('span:last-child').textContent = t('btnScanTrashDefault');
    btn.disabled = false;
  }
}

async function cleanTrash() {
  if (!requirePro(t('dailyReasonTrashPro'))) return;
  showModal(
    t('modalTrashDeleteTitle'),
    t('modalTrashDeleteBody', { size: fmt(_trashBytes) }),
    async () => {
      const btn = document.getElementById('btnCleanTrash');
      // Update only the label span, not the whole button — it has a nested .pro-lock
      // badge span that btn.textContent would silently and permanently wipe out.
      const btnLabel = btn.querySelector('span:first-child') || btn;
      btn.disabled = true;
      btnLabel.textContent = t('btnTrashDeleting');
      showOpProgress();
      try {
        const before = await captureStats();
        let freed = _trashBytes;
        if (FileCleaner) {
          const res = await FileCleaner.cleanRecentlyDeleted();
          freed = res.freedBytes || 0;
        } else {
          demo.storageUsed = Math.max(0, demo.storageUsed - _trashBytes);
          await new Promise(r => setTimeout(r, 1000));
        }
        if (!freed) { toast(t('toastTrashNotCleaned'), 'error'); return; }
        // Anything the system refused to delete is still there, so keep showing it.
        _trashBytes = Math.max(0, _trashBytes - freed);
        document.getElementById('trashSize').textContent = fmt(_trashBytes);
        document.getElementById('trashSub').textContent  = _trashBytes > 0 ? t('advSubTrash') : t('trashEmpty');
        document.getElementById('trashBtns').style.display = _trashBytes > 0 ? '' : 'none';
        const after = computeAfter(before, freed);
        await loadStorageInfo();
        showResultPanel(before, after, freed, [
          { icon:'🗑️', label: t('detailTrashCleaned'), value: fmt(freed) },
          { icon:'💾', label: t('detailStorageFreed'), value: fmt(freed) },
          { icon:'✅', label: t('detailStatus'),        value: t('statusPermanentlyDeleted') },
        ]);
        toast(_trashBytes > 0 ? t('toastTrashPartial', { size: fmt(freed), left: fmt(_trashBytes) }) : t('toastTrashCleaned'));
      } catch(e) {
        toast(t('toastFailedPrefix') + e.message, 'error');
      } finally {
        hideOpProgress();
        btn.disabled = false;
        btnLabel.textContent = t('btnCleanTrashDefault');
      }
    }
  );
}

document.getElementById('btnScanTrash').addEventListener('click', scanTrash);
document.getElementById('btnCleanTrash').addEventListener('click', cleanTrash);

document.getElementById('btnScanClean').addEventListener('click', scanClean);
document.getElementById('btnCleanNow').addEventListener('click', cleanNow);
document.getElementById('btnSelectAllClean').addEventListener('click', () => {
  const allSel = cleanSelected.size === CLEAN_ITEMS.length;
  if (allSel) {
    cleanSelected.clear();
    document.querySelectorAll('.clean-card').forEach(c => c.classList.remove('selected'));
  } else {
    CLEAN_ITEMS.forEach(i => cleanSelected.add(i.id));
    document.querySelectorAll('.clean-card').forEach(c => c.classList.add('selected'));
  }
});

// ════════════════════════════════════════
//  STORAGE SECTION (read-only info)
// ════════════════════════════════════════
let storageInit = false;

async function initStorage() {
  if (storageInit) return;
  storageInit = true;
  try {
    let s = { internalUsed: demo.storageUsed, internalTotal: demo.storageTotal,
               sdUsed:0, sdTotal:0, ramUsed: demo.ramUsed, ramTotal: demo.ramTotal };
    if (DeviceInfo) s = await DeviceInfo.getStorageStats();

    const iPct = Math.round(s.internalUsed / s.internalTotal * 100);
    document.getElementById('internalBar').style.width  = iPct + '%';
    document.getElementById('internalInfo').textContent =
      `${fmt(s.internalUsed)} / ${fmt(s.internalTotal)} — ${iPct}${t('storagePctUsedSuffix')}`;

    if (s.sdTotal > 0) {
      const sPct = Math.round(s.sdUsed / s.sdTotal * 100);
      document.getElementById('sdBar').style.width  = sPct + '%';
      document.getElementById('sdInfo').textContent = `${fmt(s.sdUsed)} / ${fmt(s.sdTotal)} — ${sPct}%`;
    } else {
      document.getElementById('sdInfo').textContent = t('sdCardNotDetected');
    }
    const rPct = Math.round(s.ramUsed / s.ramTotal * 100);
    document.getElementById('ramBar').style.width  = rPct + '%';
    document.getElementById('ramInfo').textContent = fmt(s.ramUsed) + t('ramUsedTotalSuffix', { total: fmt(s.ramTotal), pct: rPct });
  } catch(e) { console.error('initStorage', e); }
}

// ════════════════════════════════════════
//  BATTERY SECTION
// ════════════════════════════════════════
let batteryInit = false;

async function initBattery() {
  if (batteryInit) return;
  batteryInit = true;
  try {
    let batt = { level:78, charging:false };
    if ('getBattery' in navigator) {
      const b = await navigator.getBattery();
      batt = { level: Math.round(b.level*100), charging: b.charging };
    } else if (DeviceInfo) {
      batt = await DeviceInfo.getBatteryInfo();
    }
    document.getElementById('batteryLevel').style.height = batt.level + '%';
    document.getElementById('batteryPct').textContent    = batt.level + '%';
    document.getElementById('batteryStatus').textContent = batt.charging ? t('batteryCharging') : t('batteryNotCharging');
    const lvl = document.getElementById('batteryLevel');
    if (batt.level > 50)      lvl.style.background = 'linear-gradient(0deg,#00c853,#00e676)';
    else if (batt.level > 20) lvl.style.background = 'linear-gradient(0deg,#ff9800,#ffca28)';
    else                      lvl.style.background = 'linear-gradient(0deg,#c62828,#ff5252)';
  } catch(e) { console.error('battery', e); }
  await loadMemInfo();
}

async function loadMemInfo() {
  try {
    let mem = { total:demo.ramTotal, used:demo.ramUsed, free:demo.ramTotal-demo.ramUsed };
    if (DeviceInfo) mem = await DeviceInfo.getMemoryStats();
    document.getElementById('memTotal').textContent  = fmt(mem.total);
    document.getElementById('memUsed').textContent   = fmt(mem.used);
    document.getElementById('memFree').textContent   = fmt(mem.free);
  } catch(e) {}
}

// Asked only when the unused-app scan is opened. Resolves true only if access is granted:
// without it every older app would wrongly look unused, so the caller must not scan.
async function ensureAccess(kind, title, body, request) {
  if (!AppManager) return true;
  const granted = async () => {
    try { return !!(await AppManager.getPermissionStatus())[kind]; } catch (_) { return false; }
  };
  if (await granted()) return true;
  await new Promise(resolve => {
    showModal(title, body, async () => {
      try { await request(); } catch (_) {}
      resolve();
    });
    const cancelBtn = document.getElementById('modalCancel');
    const hide = cancelBtn.onclick;
    cancelBtn.onclick = () => { hide(); resolve(); };
  });
  return granted();
}
function ensureUsageAccess() {
  return ensureAccess('usage', t('usageAccessTitle'), t('usageAccessBody'), () => AppManager.requestUsageAccess());
}
async function ensureStorageAccess() {
  const ok = await ensureAccess('storage', t('storageAccessTitle'), t('storageAccessBody'), () => AppManager.requestStorageAccess());
  if (!ok) toast(t('toastStorageNeeded'), 'error');
  return ok;
}

// ════════════════════════════════════════
//  ADVANCED — helper
// ════════════════════════════════════════
// Entire card is Pro-only — absent from the Free feature table in DEVELOP.md.
// Values are FUNCTIONS (like the initFlatFileCleaner cfg reason fields) so a language
// switch is reflected even though this object is only built once at module load time.
const PRO_LOCKED_CARDS = {
  camera:   () => t('dailyReasonCameraPro'),
  unused:   () => t('dailyReasonUnusedPro'),
};

window.toggleAdv = function(key) {
  const body = document.getElementById(key + 'Body');
  const chev = document.getElementById('chev' + key.charAt(0).toUpperCase() + key.slice(1));
  const open = body.classList.contains('hidden');
  if (open && PRO_LOCKED_CARDS[key] && !requirePro(PRO_LOCKED_CARDS[key]())) return;
  body.classList.toggle('hidden');
  if (chev) chev.classList.toggle('open', open);
};

// ── Media file-list rendering (shared: WhatsApp Cleaner + Camera/Gallery Cleaner) ──
// Native-Android-gallery-style rows: real photo/video thumbnails (lazy-loaded via
// IntersectionObserver so a long list doesn't decode every file at once), file-type
// icons for Dokumen/Audio, and a WA/WA Business source badge where applicable.
const FI_TYPE_ICON  = { video:'🎬', image:'🖼️', screenshot:'📸', document:'📄', audio:'🎵', apk:'📲', folder:'📁' };
const FI_DOC_ICON   = { pdf:'📕', doc:'📘', docx:'📘', xls:'📗', xlsx:'📗', ppt:'📙', pptx:'📙', txt:'📄' };
const FI_AUDIO_ICON = { mp3:'🎵', opus:'🎵', ogg:'🎵', aac:'🎵', m4a:'🎵' };
const FI_SOURCE_LABEL = { whatsapp: 'WhatsApp', whatsapp_business: 'WA Business', telegram: 'Telegram' };

// Best-effort type guess from extension — used by scanners that mix file types
// (Download folder, Big File Cleaner) so the shared file-list renderer below still
// picks a sensible thumbnail/icon per row.
const EXT_TYPE_MAP = {
  jpg:'image', jpeg:'image', png:'image', webp:'image', heic:'image', bmp:'image', gif:'image',
  mp4:'video', mkv:'video', avi:'video', '3gp':'video', mov:'video', webm:'video',
  pdf:'document', doc:'document', docx:'document', xls:'document', xlsx:'document', ppt:'document', pptx:'document', txt:'document',
  mp3:'audio', opus:'audio', ogg:'audio', aac:'audio', m4a:'audio',
  apk:'apk',
};
function guessFileType(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return EXT_TYPE_MAP[ext] || 'document';
}

const _fiThumbObserver = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const el = entry.target;
    _fiThumbObserver.unobserve(el);
    const src = el.dataset.src;
    if (!src) return;
    el.src = src;
    if (el.tagName === 'VIDEO') el.load();
  });
}, { rootMargin: '250px 0px' }) : null;

function fiMediaSrc(path) {
  return (window.Capacitor && Capacitor.convertFileSrc) ? Capacitor.convertFileSrc(path) : path;
}

function fiTypeIcon(f, type) {
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (type === 'document' && FI_DOC_ICON[ext])   return FI_DOC_ICON[ext];
  if (type === 'audio'    && FI_AUDIO_ICON[ext]) return FI_AUDIO_ICON[ext];
  return FI_TYPE_ICON[type] || '📎';
}

// Tapping the thumbnail opens a full-size preview instead of toggling selection (name
// alone often isn't enough to tell photos/videos apart before deleting) — stopPropagation
// keeps that tap from also bubbling up to the row's select-toggle click handler. Tapping
// anywhere else on the row still selects/deselects as before.
function fiThumbHtml(f, type) {
  const fallback = fiTypeIcon(f, type);
  const previewArgs = `event.stopPropagation(); openPreview('${encodeURIComponent(f.path)}','${type==='video'?'video':'image'}','${encodeURIComponent(f.name)}')`;
  if (type === 'image' || type === 'screenshot') {
    return `<div class="fi-thumb fi-thumb-media" onclick="${previewArgs}">
      <span class="fi-thumb-fallback">${fallback}</span>
      <img class="fi-thumb-img" data-src="${fiMediaSrc(f.path)}" alt="" onload="this.classList.add('loaded')" onerror="this.remove()">
      <span class="fi-preview-badge">🔍</span>
    </div>`;
  }
  if (type === 'video') {
    return `<div class="fi-thumb fi-thumb-media" onclick="${previewArgs}">
      <span class="fi-thumb-fallback">${fallback}</span>
      <video class="fi-thumb-img" data-src="${fiMediaSrc(f.path)}" muted preload="none" playsinline onloadeddata="this.classList.add('loaded')" onerror="this.remove()"></video>
      <span class="fi-play-badge">▶</span>
    </div>`;
  }
  return `<div class="fi-thumb fi-icon fi-icon-${type}">${fallback}</div>`;
}

// ── Full-size preview (image/video) — see fiThumbHtml() above for the tap wiring ──
window.openPreview = function(pathEnc, type, nameEnc) {
  const path = decodeURIComponent(pathEnc);
  const name = decodeURIComponent(nameEnc);
  const img  = document.getElementById('previewImg');
  const vid  = document.getElementById('previewVideo');
  vid.pause();
  vid.removeAttribute('src');
  img.classList.add('hidden');
  vid.classList.add('hidden');
  if (type === 'video') {
    vid.src = fiMediaSrc(path);
    vid.classList.remove('hidden');
  } else {
    img.src = fiMediaSrc(path);
    img.classList.remove('hidden');
  }
  document.getElementById('previewCaption').textContent = name;
  document.getElementById('previewModal').classList.remove('hidden');
};
window.closePreview = function() {
  const vid = document.getElementById('previewVideo');
  vid.pause();
  vid.removeAttribute('src');
  document.getElementById('previewModal').classList.add('hidden');
};

function fiItemHtml(f, type, selected) {
  const badge = f.source ? `<span class="fi-source-badge fi-source-${f.source}">${FI_SOURCE_LABEL[f.source] || ''}</span>` : '';
  return `
    <div class="file-item${selected?' selected':''}" data-path="${encodeURIComponent(f.path)}">
      ${fiThumbHtml(f, type)}
      <div class="fi-body">
        <div class="fi-name">${f.name}</div>
        <div class="fi-date">${fmtDate(f.dateMs)}${badge}</div>
      </div>
      <div class="fi-size">${fmt(f.size)}</div>
      <div class="fi-check"></div>
    </div>`;
}

function fiObserveThumbs(container) {
  const thumbs = container.querySelectorAll('.fi-thumb-img[data-src]');
  if (!_fiThumbObserver) {
    thumbs.forEach(el => { el.src = el.dataset.src; if (el.tagName === 'VIDEO') el.load(); });
    return;
  }
  thumbs.forEach(el => _fiThumbObserver.observe(el));
}

// ── WhatsApp ──────────────────────────────────────────────────────────────────
let waFiles = [], waSelected = new Set(), waCurrentType = 'video';

document.querySelectorAll('#waBody .wa-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const type = tab.dataset.type;
    if ((type === 'document' || type === 'audio') && !requirePro(t('dailyReasonWADocAudio'))) return;
    document.querySelectorAll('#waBody .wa-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    waCurrentType = type;
    renderWAFiles();
  });
});

async function scanWA() {
  if (!(await ensureStorageAccess())) return;
  const btn = document.getElementById('btnScanWA');
  btn.textContent = t('scanningEllipsis');
  btn.disabled = true;
  waFiles = []; waSelected.clear();
  closeResultPanel();
  try {
    const months  = parseInt(document.getElementById('waMonths').value);
    const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
    if (FileCleaner) {
      const res = await FileCleaner.scanWAMedia({ type: waCurrentType, cutoffMs: cutoff });
      waFiles = res.files || [];
    } else {
      const exts = { video:'.mp4', image:'.jpg', document:'.pdf', audio:'.opus' };
      const ext  = exts[waCurrentType] || '.bin';
      waFiles = Array.from({length:18}, (_,i) => {
        const source = i % 3 === 0 ? 'whatsapp_business' : 'whatsapp';
        const appDir = source === 'whatsapp_business' ? 'WhatsApp Business' : 'WhatsApp';
        return {
          name: `WA_${waCurrentType}_${String(i+1).padStart(3,'0')}${ext}`,
          path: `/storage/emulated/0/${appDir}/Media/${appDir} ${waCurrentType.charAt(0).toUpperCase()+waCurrentType.slice(1)}/${i+1}${ext}`,
          size: Math.floor(Math.random()*50+1)*1024*1024,
          dateMs: Date.now() - Math.floor(Math.random()*250+1)*24*3600*1000,
          source,
        };
      });
      await new Promise(r => setTimeout(r, 900));
    }
    renderWAFiles();
    const months2  = parseInt(document.getElementById('waMonths').value);
    const cutoff2  = Date.now() - months2 * 30 * 24 * 3600 * 1000;
    const eligible = waFiles.filter(f => f.dateMs < cutoff2);
    const kept     = waFiles.length - eligible.length;
    toast(t('toastWAFound', { count: eligible.length, kept }));
  } catch(e) {
    toast(t('toastWAScanErrorPrefix') + e.message, 'error');
  } finally {
    btn.textContent = t('btnScanWADefault');
    btn.disabled = false;
  }
}

function renderWAFiles() {
  const months  = parseInt(document.getElementById('waMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = waFiles.filter(f => f.dateMs < cutoff);
  const list = document.getElementById('waFileList');

  if (!eligible.length) {
    list.innerHTML = `<div class="empty-state" style="padding:16px">${t('emptyNoOldFiles')}</div>`;
    document.getElementById('waActions').style.display = 'none';
    return;
  }
  const totalSz = eligible.reduce((s,f) => s+f.size, 0);
  list.innerHTML = eligible.map(f => fiItemHtml(f, waCurrentType, waSelected.has(f.path))).join('');
  fiObserveThumbs(list);

  list.querySelectorAll('.file-item').forEach(el => {
    el.addEventListener('click', () => {
      const path = decodeURIComponent(el.dataset.path);
      if (waSelected.has(path)) { waSelected.delete(path); el.classList.remove('selected'); }
      else                      { waSelected.add(path);   el.classList.add('selected'); }
    });
  });
  document.getElementById('waActions').style.display = 'flex';
  document.getElementById('waSub').textContent = t('subOldFilesCount', { count: eligible.length, size: fmt(totalSz) });
}

document.getElementById('btnScanWA').addEventListener('click', scanWA);
document.getElementById('btnSelectAllWA').addEventListener('click', () => {
  const months  = parseInt(document.getElementById('waMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = waFiles.filter(f => f.dateMs < cutoff);
  const allSel  = waSelected.size === eligible.length;
  waSelected.clear();
  if (!allSel) eligible.forEach(f => waSelected.add(f.path));
  renderWAFiles();
});
document.getElementById('waMonths').addEventListener('change', renderWAFiles);
document.getElementById('btnDeleteWA').addEventListener('click', async () => {
  if (!waSelected.size) { toast(t('tapSelectFile'), 'error'); return; }
  const paths   = [...waSelected];
  const toDelete = waFiles.filter(f => paths.includes(f.path));
  const totalSz = toDelete.reduce((s,f) => s+f.size, 0);

  showModal(t('modalDeleteWATitle'), t('modalDeleteWABody', { count: paths.length, size: fmt(totalSz) }), async () => {
    const before = await captureStats();
    try {
      // feature:'wa' — native side inspects the paths themselves (Documents/Audio
      // subfolders require Pro, Video/Foto don't) rather than trusting a client-supplied
      // media type, since waCurrentType could be spoofed independently of the JS tab gate.
      const del = await runDelete(FileCleaner, { paths, feature: 'wa' }, totalSz);

      waFiles = waFiles.filter(f => !waSelected.has(f.path) || del.failed.has(f.path));
      waSelected.clear();
      renderWAFiles();

      const after = computeAfter(before, del.freed);
      await loadStorageInfo();

      if (del.count) showResultPanel(before, after, del.freed, [
        { icon:'🎬', label: t('detailFilesDeleted'), value: del.count + ' file' },
        { icon:'💾', label: t('detailStorageFreed'), value: fmt(del.freed) },
        { icon:'💬', label: t('detailSource'),       value: t('sourceWAMedia') },
      ]);
      deleteToast(del, t('toastWADeleted', { size: fmt(del.freed) }));
    } catch(e) { handleDeleteRejection(e, t('dailyReasonWADocAudio')); }
  });
});

// Runs a delete and reports what really happened: bytes and count come from the native
// side, and files that could not be deleted stay in the list.
async function runDelete(plugin, args, totalSz) {
  if (!plugin) { // browser preview
    demo.storageUsed = Math.max(0, demo.storageUsed - totalSz);
    await new Promise(r => setTimeout(r, 700));
    return { freed: totalSz, count: args.paths.length, failed: new Set() };
  }
  const res = await plugin.deleteFiles(args);
  return { freed: res.freedBytes || 0, count: res.deletedCount || 0, failed: new Set(res.failedPaths || []) };
}
function deleteToast(del, successMsg) {
  if (del.failed.size) toast(t('toastDeletePartial', { count: del.count, failed: del.failed.size }), 'error');
  else if (!del.count) toast(t('toastTrashNotCleaned'), 'error');
  else toast(successMsg);
}

// ── Telegram Cleaner (free since v15 — see FileCleanerPlugin.scanTelegramMedia) ──
// Telegram's actual chat/message database lives in the app's private storage, which
// scoped storage blocks third-party apps from reading — so this scans/cleans the same
// kind of shared-storage media Telegram itself writes for received photos/videos/docs/
// audio (group chat media included), the WhatsApp Cleaner counterpart above.
let tgFiles = [], tgSelected = new Set(), tgCurrentType = 'video';

document.querySelectorAll('#telegramBody .wa-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#telegramBody .wa-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    tgCurrentType = tab.dataset.type;
    renderTgFiles();
  });
});

async function scanTelegram() {
  if (!(await ensureStorageAccess())) return;
  const btn = document.getElementById('btnScanTg');
  btn.textContent = t('scanningEllipsis');
  btn.disabled = true;
  tgFiles = []; tgSelected.clear();
  closeResultPanel();
  try {
    const months  = parseInt(document.getElementById('tgMonths').value);
    const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
    if (FileCleaner) {
      const res = await FileCleaner.scanTelegramMedia({ type: tgCurrentType, cutoffMs: cutoff });
      tgFiles = res.files || [];
    } else {
      const exts = { video:'.mp4', image:'.jpg', document:'.pdf', audio:'.opus' };
      const ext  = exts[tgCurrentType] || '.bin';
      tgFiles = Array.from({length:14}, (_,i) => ({
        name: `TG_${tgCurrentType}_${String(i+1).padStart(3,'0')}${ext}`,
        path: `/storage/emulated/0/Telegram/Telegram ${tgCurrentType.charAt(0).toUpperCase()+tgCurrentType.slice(1)}/${i+1}${ext}`,
        size: Math.floor(Math.random()*40+1)*1024*1024,
        dateMs: Date.now() - Math.floor(Math.random()*250+1)*24*3600*1000,
        source: 'telegram',
      }));
      await new Promise(r => setTimeout(r, 900));
    }
    renderTgFiles();
    const cutoff2  = Date.now() - parseInt(document.getElementById('tgMonths').value) * 30 * 24 * 3600 * 1000;
    const eligible = tgFiles.filter(f => f.dateMs < cutoff2);
    toast(t('toastTgFound', { count: eligible.length }));
  } catch(e) {
    toast(t('toastTgScanErrorPrefix') + e.message, 'error');
  } finally {
    btn.textContent = t('btnScanTgDefault');
    btn.disabled = false;
  }
}

function renderTgFiles() {
  const months  = parseInt(document.getElementById('tgMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = tgFiles.filter(f => f.dateMs < cutoff);
  const list = document.getElementById('tgFileList');

  if (!eligible.length) {
    list.innerHTML = `<div class="empty-state" style="padding:16px">${t('emptyNoOldFiles')}</div>`;
    document.getElementById('tgActions').style.display = 'none';
    return;
  }
  const totalSz = eligible.reduce((s,f) => s+f.size, 0);
  list.innerHTML = eligible.map(f => fiItemHtml(f, tgCurrentType, tgSelected.has(f.path))).join('');
  fiObserveThumbs(list);

  list.querySelectorAll('.file-item').forEach(el => {
    el.addEventListener('click', () => {
      const path = decodeURIComponent(el.dataset.path);
      if (tgSelected.has(path)) { tgSelected.delete(path); el.classList.remove('selected'); }
      else                      { tgSelected.add(path);   el.classList.add('selected'); }
    });
  });
  document.getElementById('tgActions').style.display = 'flex';
  document.getElementById('tgSub').textContent = t('subOldFilesCount', { count: eligible.length, size: fmt(totalSz) });
}

document.getElementById('btnScanTg').addEventListener('click', scanTelegram);
document.getElementById('btnSelectAllTg').addEventListener('click', () => {
  const months  = parseInt(document.getElementById('tgMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = tgFiles.filter(f => f.dateMs < cutoff);
  const allSel  = tgSelected.size === eligible.length;
  tgSelected.clear();
  if (!allSel) eligible.forEach(f => tgSelected.add(f.path));
  renderTgFiles();
});
document.getElementById('tgMonths').addEventListener('change', renderTgFiles);
document.getElementById('btnDeleteTg').addEventListener('click', async () => {
  if (!tgSelected.size) { toast(t('tapSelectFile'), 'error'); return; }
  const paths    = [...tgSelected];
  const toDelete = tgFiles.filter(f => paths.includes(f.path));
  const totalSz  = toDelete.reduce((s,f) => s+f.size, 0);

  showModal(t('modalDeleteTgTitle'), t('modalDeleteTgBody', { count: paths.length, size: fmt(totalSz) }), async () => {
    const before = await captureStats();
    try {
      const del = await runDelete(FileCleaner, { paths, feature: 'telegram' }, totalSz);

      tgFiles = tgFiles.filter(f => !tgSelected.has(f.path) || del.failed.has(f.path));
      tgSelected.clear();
      renderTgFiles();

      const after = computeAfter(before, del.freed);
      await loadStorageInfo();

      if (del.count) showResultPanel(before, after, del.freed, [
        { icon:'✈️', label: t('detailFilesDeleted'), value: del.count + ' file' },
        { icon:'💾', label: t('detailStorageFreed'), value: fmt(del.freed) },
        { icon:'💬', label: t('detailSource'),       value: t('sourceTelegramMedia') },
      ]);
      deleteToast(del, t('toastTgDeleted', { size: fmt(del.freed) }));
    } catch(e) { handleDeleteRejection(e); }
  });
});
document.getElementById('btnOpenTelegram').addEventListener('click', async () => {
  if (!AppManager) return;
  try { await AppManager.openTelegram(); }
  catch (e) { toast(t('toastTgNotInstalled'), 'error'); }
});

// ── Camera / Gallery Cleaner ───────────────────────────────────────────────────
let camFiles = [], camSelected = new Set(), camCurrentType = 'video';

document.querySelectorAll('#cameraBody .wa-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#cameraBody .wa-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    camCurrentType = tab.dataset.type;
    renderCamFiles();
  });
});
document.getElementById('camMonths').addEventListener('change', renderCamFiles);

async function scanCamera() {
  if (!(await ensureStorageAccess())) return;
  const btn = document.getElementById('btnScanCam');
  btn.textContent = t('scanningEllipsis');
  btn.disabled = true;
  camFiles = []; camSelected.clear();
  closeResultPanel();
  try {
    const months  = parseInt(document.getElementById('camMonths').value);
    const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
    if (FileCleaner) {
      const res = await FileCleaner.scanCameraMedia({ type: camCurrentType, cutoffMs: cutoff });
      camFiles = res.files || [];
    } else {
      const extMap = { video:'.mp4', image:'.jpg', screenshot:'.png' };
      const ext    = extMap[camCurrentType];
      camFiles = Array.from({length:22}, (_,i) => ({
        name: `${camCurrentType==='screenshot'?'Screenshot':'IMG'}_${20240101+i}${ext}`,
        path: `/storage/emulated/0/DCIM/Camera/${i+1}${ext}`,
        size: Math.floor(Math.random()*80+2)*1024*1024,
        dateMs: Date.now() - Math.floor(Math.random()*300+10)*24*3600*1000,
      }));
      await new Promise(r => setTimeout(r, 800));
    }
    renderCamFiles();
    const months2  = parseInt(document.getElementById('camMonths').value);
    const cutoff2  = Date.now() - months2 * 30 * 24 * 3600 * 1000;
    const eligible = camFiles.filter(f => f.dateMs < cutoff2);
    toast(t('toastCamFound', { count: eligible.length }));
  } catch(e) {
    toast(t('scanErrorPrefix') + e.message, 'error');
  } finally {
    btn.textContent = t('btnScanCamDefault');
    btn.disabled = false;
  }
}

function renderCamFiles() {
  const months  = parseInt(document.getElementById('camMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = camFiles.filter(f => f.dateMs < cutoff);
  const list = document.getElementById('camFileList');

  if (!eligible.length) {
    list.innerHTML = `<div class="empty-state" style="padding:16px">${t('emptyNoOldFiles')}</div>`;
    document.getElementById('camActions').style.display = 'none';
    return;
  }
  const totalSz = eligible.reduce((s,f) => s+f.size, 0);
  list.innerHTML = eligible.map(f => fiItemHtml(f, camCurrentType, camSelected.has(f.path))).join('');
  fiObserveThumbs(list);

  list.querySelectorAll('.file-item').forEach(el => {
    el.addEventListener('click', () => {
      const path = decodeURIComponent(el.dataset.path);
      if (camSelected.has(path)) { camSelected.delete(path); el.classList.remove('selected'); }
      else                       { camSelected.add(path);   el.classList.add('selected'); }
    });
  });
  document.getElementById('camActions').style.display = 'flex';
  document.getElementById('camSub').textContent = t('subOldFilesCount', { count: eligible.length, size: fmt(totalSz) });
}

document.getElementById('btnScanCam').addEventListener('click', scanCamera);
document.getElementById('btnSelectAllCam').addEventListener('click', () => {
  const months  = parseInt(document.getElementById('camMonths').value);
  const cutoff  = Date.now() - months * 30 * 24 * 3600 * 1000;
  const eligible = camFiles.filter(f => f.dateMs < cutoff);
  const allSel  = camSelected.size === eligible.length;
  camSelected.clear();
  if (!allSel) eligible.forEach(f => camSelected.add(f.path));
  renderCamFiles();
});
document.getElementById('btnDeleteCam').addEventListener('click', async () => {
  if (!camSelected.size) { toast(t('tapSelectFile'), 'error'); return; }
  const paths   = [...camSelected];
  const toDelete = camFiles.filter(f => paths.includes(f.path));
  const totalSz  = toDelete.reduce((s,f) => s+f.size, 0);

  showModal(t('modalDeleteCamTitle'), t('modalDeleteCamBody', { count: paths.length, size: fmt(totalSz) }), async () => {
    const before = await captureStats();
    try {
      const del = await runDelete(FileCleaner, { paths, feature: 'camera' }, totalSz);

      camFiles = camFiles.filter(f => !camSelected.has(f.path) || del.failed.has(f.path));
      camSelected.clear();
      renderCamFiles();

      const after = computeAfter(before, del.freed);
      await loadStorageInfo();

      if (del.count) showResultPanel(before, after, del.freed, [
        { icon:'📷', label: t('detailCamDeleted'),  value: del.count + ' file' },
        { icon:'💾', label: t('detailStorageFreed'), value: fmt(del.freed) },
        { icon:'📅', label: t('detailOlderThan'),   value: document.getElementById('camMonths').value + t('monthsAgoSuffix') },
      ]);
      deleteToast(del, t('toastCamDeleted', { size: fmt(del.freed) }));
    } catch(e) { handleDeleteRejection(e, t('dailyReasonCameraPro')); }
  });
});

// ── Duplicate Finder ───────────────────────────────────────────────────────────
let dupGroups = [], dupSelected = new Set();

async function scanDuplicates() {
  if (!(await ensureStorageAccess())) return;
  const btn = document.getElementById('btnScanDup');
  btn.textContent = t('scanningEllipsis');
  btn.disabled = true;
  dupGroups = []; dupSelected.clear();
  closeResultPanel();

  const scope    = document.querySelector('input[name="dupScope"]:checked').value;
  const progress = document.getElementById('dupProgress');
  const fill     = document.getElementById('dupBarFill');
  const label    = document.getElementById('dupBarLabel');
  progress.classList.remove('hidden');
  fill.style.width = '0%';

  try {
    if (DupFinder) {
      // Update progress via polling is not natively supported, just show spinner
      label.textContent = t('dupHashing');
      fill.style.width  = '50%';
      const res = await DupFinder.scanDuplicates({ scope });
      dupGroups = res.groups || [];
      fill.style.width = '100%';
    } else {
      for (let i = 0; i <= 100; i += 8) {
        fill.style.width = i + '%';
        label.textContent = i < 30 ? t('dupCollecting', { pct: i }) : i < 70 ? t('dupHashingPct', { pct: i }) : t('dupComparing', { pct: i });
        await new Promise(r => setTimeout(r, 160));
      }
      dupGroups = [
        { hash:'a1b2', totalSize:45*1024*1024, files:[
          { path:'/storage/emulated/0/DCIM/Camera/IMG_001.jpg',        name:'IMG_001.jpg',      size:22*1024*1024, dateMs:Date.now()-10*86400000 },
          { path:'/storage/emulated/0/Download/IMG_001_copy.jpg',      name:'IMG_001_copy.jpg', size:22*1024*1024, dateMs:Date.now()-5*86400000 },
          { path:'/storage/emulated/0/WhatsApp/Media/WhatsApp Images/IMG_001.jpg', name:'IMG_001.jpg', size:22*1024*1024, dateMs:Date.now()-3*86400000 },
        ]},
        { hash:'c3d4', totalSize:180*1024*1024, files:[
          { path:'/storage/emulated/0/Videos/vid1.mp4',         name:'vid1.mp4', size:90*1024*1024, dateMs:Date.now()-30*86400000 },
          { path:'/storage/emulated/0/Download/vid1_dl.mp4',    name:'vid1_dl.mp4', size:90*1024*1024, dateMs:Date.now()-20*86400000 },
        ]},
        { hash:'e5f6', totalSize:12*1024*1024, files:[
          { path:'/storage/emulated/0/Documents/doc.pdf',        name:'doc.pdf',        size:6*1024*1024, dateMs:Date.now()-60*86400000 },
          { path:'/storage/emulated/0/Download/doc_backup.pdf',  name:'doc_backup.pdf', size:6*1024*1024, dateMs:Date.now()-55*86400000 },
        ]},
        { hash:'g7h8', totalSize:8*1024*1024, files:[
          { path:'/storage/emulated/0/Music/song.mp3',           name:'song.mp3',      size:4*1024*1024, dateMs:Date.now()-90*86400000 },
          { path:'/storage/emulated/0/Download/song_copy.mp3',   name:'song_copy.mp3', size:4*1024*1024, dateMs:Date.now()-85*86400000 },
        ]},
      ];
    }

    renderDupGroups();
    const totalDup = dupGroups.reduce((s,g) => s + g.totalSize - ((g.files[0] && g.files[0].size)||0), 0);
    toast(t('toastDupFound', { count: dupGroups.length, size: fmt(totalDup) }));
    document.getElementById('dupSub').textContent = t('subDupGroupsFound', { count: dupGroups.length });
  } catch(e) {
    toast(t('scanErrorPrefix') + e.message, 'error');
  } finally {
    btn.textContent = t('btnScanDupDefault');
    btn.disabled = false;
    progress.classList.add('hidden');
  }
}

// Free tier caps displayed/actionable groups at 5 (DEVELOP.md: "tampilkan maks. 5
// grup"). Render, Auto Select and Delete all read through this so free users can't
// act on hidden groups just because they aren't rendered.
const DUP_FREE_GROUP_CAP = 5;
function visibleDupGroups() {
  return isPro ? dupGroups : dupGroups.slice(0, DUP_FREE_GROUP_CAP);
}

function renderDupGroups() {
  const list = document.getElementById('dupList');
  if (!dupGroups.length) {
    list.innerHTML = `<div class="empty-state">${t('emptyNoDuplicates')}</div>`;
    document.getElementById('dupActions').style.display = 'none';
    return;
  }
  const visible = visibleDupGroups();
  const hiddenCount = dupGroups.length - visible.length;

  list.innerHTML = visible.map((g, gi) => `
    <div class="dup-group">
      <div class="dup-group-header">
        <span>${g.files.length}${t('unitFilesIdentical')}</span>
        <span>${fmt(g.totalSize)}</span>
      </div>
      ${g.files.map((f, fi) => `
        <div class="dup-file-item${dupSelected.has(f.path)?' selected':''}" data-path="${encodeURIComponent(f.path)}" data-gi="${gi}">
          <div class="fi-body">
            <div class="fi-name">${f.name}</div>
            <div class="fi-date">${f.path.replace('/storage/emulated/0/','…/').split('/').slice(0,-1).join('/')} · ${fmtDate(f.dateMs)}</div>
          </div>
          <div class="fi-size">${fmt(f.size)}</div>
          <div class="fi-check"></div>
        </div>`).join('')}
    </div>`).join('')
    + (hiddenCount > 0 ? `
    <div class="dup-group dup-locked" onclick="openUpgradeModal(t('dailyReasonDupHidden', {cap: ${DUP_FREE_GROUP_CAP}}))">
      <div class="dup-group-header">
        <span>${t('dupLockedGroups', { count: hiddenCount })}</span>
        <span>${t('labelPro')}</span>
      </div>
    </div>` : '');

  list.querySelectorAll('.dup-file-item').forEach(el => {
    el.addEventListener('click', () => {
      const path = decodeURIComponent(el.dataset.path);
      if (dupSelected.has(path)) { dupSelected.delete(path); el.classList.remove('selected'); }
      else                       { dupSelected.add(path);   el.classList.add('selected'); }
      document.getElementById('dupActions').style.display = 'flex';
    });
  });
  document.getElementById('dupActions').style.display = 'flex';
}

document.getElementById('btnScanDup').addEventListener('click', scanDuplicates);
document.getElementById('btnAutoSelectDup').addEventListener('click', () => {
  dupSelected.clear();
  visibleDupGroups().forEach(g => {
    const sorted = [...g.files].sort((a,b) => b.dateMs - a.dateMs);
    sorted.slice(1).forEach(f => dupSelected.add(f.path)); // keep newest, select rest
  });
  renderDupGroups();
  const totalSz = visibleDupGroups().reduce((acc,g)=>acc.concat(g.files),[]).filter(f=>dupSelected.has(f.path)).reduce((s,f)=>s+f.size,0);
  toast(t('toastAutoSelected', { count: dupSelected.size, size: fmt(totalSz) }));
});
document.getElementById('btnDeleteDup').addEventListener('click', async () => {
  if (!dupSelected.size) { toast(t('tapSelectFile'), 'error'); return; }
  const paths    = [...dupSelected];
  const allFiles = visibleDupGroups().reduce((acc,g) => acc.concat(g.files), []);
  const toDelete = allFiles.filter(f => paths.includes(f.path));
  const totalSz  = toDelete.reduce((s,f) => s+f.size, 0);

  showModal(t('modalDeleteDupTitle'), t('modalDeleteDupBody', { count: paths.length, size: fmt(totalSz) }), async () => {
    const before = await captureStats();
    try {
      const del = await runDelete(DupFinder, { paths }, totalSz);

      dupGroups.forEach(g => { g.files = g.files.filter(f => !paths.includes(f.path) || del.failed.has(f.path)); });
      dupGroups = dupGroups.filter(g => g.files.length > 1);
      dupSelected.clear();
      renderDupGroups();

      const after = computeAfter(before, del.freed);
      await loadStorageInfo();

      if (del.count) showResultPanel(before, after, del.freed, [
        { icon:'🔄', label: t('detailDupDeleted'),   value: del.count + ' file' },
        { icon:'💾', label: t('detailStorageFreed'), value: fmt(del.freed) },
        { icon:'✅', label: t('detailOriginalFiles'),value: t('statusIntact') },
      ]);
      deleteToast(del, t('toastDupDeleted', { size: fmt(del.freed) }));
    } catch(e) { toast(t('deleteErrorPrefix') + e.message, 'error'); }
  });
});

// ── Shared "flat list" scan/select/delete cleaners ─────────────────────────────
// Big File, APK Installer, Empty Folder, Download >90 hari and Screen Recording all
// follow the same scan→list→select→delete shape as WhatsApp/Camera above, just
// without tabs or a live date filter (server-side cutoff or not applicable) — one
// factory replaces five near-identical blocks. proReason gates the DELETE action
// only (scan always stays free, per the free-scan/paid-delete spec); pass null for
// the two full-access features (Big File, Empty Folder).
// cfg.emptyText/subDefault/confirmTitle/proReason/dailyLimitReason are all FUNCTIONS
// (() => t('key')), not plain strings — they're read every time the UI actually needs
// them (scan click, render, delete click), so a language switch between calls is always
// reflected instead of being frozen at config-definition time (page load).
function initFlatFileCleaner(cfg) {
  let items = [], selected = new Set();
  const btnScan   = document.getElementById(cfg.scanBtnId);
  const listEl    = document.getElementById(cfg.listId);
  const actions   = document.getElementById(cfg.actionsId);
  const btnAll    = document.getElementById(cfg.selectAllBtnId);
  const btnDelete = document.getElementById(cfg.deleteBtnId);
  const subEl     = document.getElementById(cfg.subId);

  function render() {
    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state" style="padding:16px">${cfg.emptyText()}</div>`;
      actions.style.display = 'none';
      subEl.textContent = cfg.subDefault();
      return;
    }
    const totalSz = items.reduce((s,f) => s+(f.size||0), 0);
    listEl.innerHTML = items.map(f => fiItemHtml(f, cfg.typeFn(f), selected.has(f.path))).join('');
    fiObserveThumbs(listEl);
    listEl.querySelectorAll('.file-item').forEach(el => {
      el.addEventListener('click', () => {
        const path = decodeURIComponent(el.dataset.path);
        if (selected.has(path)) {
          selected.delete(path);
        } else {
          // Free-tier quota (Big File / Download Folder): picking a new file while already
          // at the cap swaps it in for whatever was selected before, instead of adding to it —
          // enforces "1 file/day" through the selection UI itself rather than rejecting delete.
          if (!isPro && cfg.freeMaxSelect && selected.size >= cfg.freeMaxSelect) selected.clear();
          selected.add(path);
        }
        render();
      });
    });
    actions.style.display = 'flex';
    subEl.textContent = cfg.subText(items.length, totalSz);
    // "Select All" is meaningless (and misleading) once Free tier is capped to 1 file.
    if (btnAll) btnAll.style.display = (!isPro && cfg.freeMaxSelect) ? 'none' : '';
  }

  btnScan.addEventListener('click', async () => {
    if (!(await ensureStorageAccess())) return;
    const label = btnScan.textContent;
    btnScan.textContent = t('scanningEllipsis');
    btnScan.disabled = true;
    items = []; selected.clear();
    closeResultPanel();
    try {
      items = await cfg.scanFn();
      render();
      const totalSz = items.reduce((s,f) => s+(f.size||0), 0);
      toast(items.length ? t('toastFoundItemsSize', { count: items.length, size: fmt(totalSz) }) : cfg.emptyText());
    } catch(e) {
      toast(t('scanErrorPrefix') + e.message, 'error');
    } finally {
      btnScan.textContent = label;
      btnScan.disabled = false;
    }
  });

  btnAll.addEventListener('click', () => {
    const allSel = selected.size === items.length;
    selected.clear();
    if (!allSel) items.forEach(f => selected.add(f.path));
    render();
  });

  btnDelete.addEventListener('click', async () => {
    if (!selected.size) { toast(t('tapMinSelect'), 'error'); return; }
    if (cfg.proReason && !requirePro(cfg.proReason())) return;
    if (cfg.dailyLimitKey && !checkDailyLimit(cfg.dailyLimitKey, cfg.dailyLimitReason())) return;
    const paths    = [...selected];
    const toDelete = items.filter(f => paths.includes(f.path));
    const totalSz  = toDelete.reduce((s,f) => s+(f.size||0), 0);

    showModal(cfg.confirmTitle(), cfg.confirmBody(paths.length, totalSz), async () => {
      const before = await captureStats();
      try {
        const del = await runDelete(FileCleaner, { paths, feature: cfg.featureKey }, totalSz);

        items = items.filter(f => !selected.has(f.path) || del.failed.has(f.path));
        selected.clear();
        render();

        const after = computeAfter(before, del.freed);
        await loadStorageInfo();
        if (cfg.dailyLimitKey && del.count) {
          markDailyUsed(cfg.dailyLimitKey);
          if (Security) Security.markFeatureUsed({ feature: cfg.dailyLimitKey }).catch(() => {});
        }
        if (del.count) showResultPanel(before, after, del.freed, cfg.resultDetails(del.count, del.freed));
        deleteToast(del, cfg.successToast(del.count, del.freed));
      } catch(e) {
        const fallbackReason = cfg.proReason ? cfg.proReason() : (cfg.dailyLimitReason ? cfg.dailyLimitReason() : undefined);
        handleDeleteRejection(e, fallbackReason);
      }
    });
  });
}

// ── Big File Cleaner (> 100MB) — Free: hapus 1 file/hari, Pro: unlimited ──────────
initFlatFileCleaner({
  scanBtnId:'btnScanBigFile', listId:'bigFileList', actionsId:'bigFileActions',
  selectAllBtnId:'btnSelectAllBigFile', deleteBtnId:'btnDeleteBigFile', subId:'bigFileSub',
  subDefault: () => t('advSubBigFile'), proReason: null, featureKey: 'bigfile',
  freeMaxSelect: 1, dailyLimitKey: 'bigfile',
  dailyLimitReason: () => t('dailyReasonBigFile'),
  emptyText: () => t('emptyNoBigFiles'),
  typeFn: f => guessFileType(f.name),
  subText: (n, sz) => t('subFilesCountSize', { count: n, size: fmt(sz) }),
  scanFn: async () => {
    if (FileCleaner) {
      const res = await FileCleaner.scanBigFiles({ minBytes: 100*1024*1024 });
      return (res.files || []).sort((a,b) => b.size - a.size);
    }
    return Array.from({length:9}, (_,i) => ({
      name:`video_${2024+i}.mp4`, path:`/storage/emulated/0/Movies/video_${i+1}.mp4`,
      size:Math.floor(Math.random()*900+100)*1024*1024, dateMs:Date.now()-Math.floor(Math.random()*300)*86400000,
    })).sort((a,b)=>b.size-a.size);
  },
  confirmTitle: () => t('modalDeleteBigFileTitle'),
  confirmBody: (n, sz) => t('modalDeleteBigFileBody', { count: n, size: fmt(sz) }),
  resultDetails: (n, sz) => [
    { icon:'📦', label: t('detailBigFileDeleted'), value: n + ' file' },
    { icon:'💾', label: t('detailStorageFreed'),   value: fmt(sz) },
  ],
  successToast: (n, sz) => t('toastBigFileDeleted', { size: fmt(sz) }),
});

// ── APK Installer Cleaner (free scan, paid delete) ─────────────────────────────
initFlatFileCleaner({
  scanBtnId:'btnScanApk', listId:'apkFileList', actionsId:'apkActions',
  selectAllBtnId:'btnSelectAllApk', deleteBtnId:'btnDeleteApk', subId:'apkSub',
  subDefault: () => t('advSubApk'), featureKey: 'apk',
  proReason: () => t('dailyReasonApkPro'),
  emptyText: () => t('emptyNoApk'),
  typeFn: () => 'apk',
  subText: (n, sz) => t('subApkCountSize', { count: n, size: fmt(sz) }),
  scanFn: async () => {
    if (FileCleaner) { const res = await FileCleaner.scanApkFiles(); return res.files || []; }
    return Array.from({length:5}, (_,i) => ({
      name:`app-release-${i+1}.apk`, path:`/storage/emulated/0/Download/app-release-${i+1}.apk`,
      size:Math.floor(Math.random()*40+5)*1024*1024, dateMs:Date.now()-Math.floor(Math.random()*200)*86400000,
    }));
  },
  confirmTitle: () => t('modalDeleteApkTitle'),
  confirmBody: (n, sz) => t('modalDeleteApkBody', { count: n, size: fmt(sz) }),
  resultDetails: (n, sz) => [
    { icon:'📲', label: t('detailApkDeleted'),   value: n + ' file' },
    { icon:'💾', label: t('detailStorageFreed'), value: fmt(sz) },
  ],
  successToast: (n, sz) => t('toastApkDeleted', { size: fmt(sz) }),
});

// ── Empty Folder Cleanup (full access) ─────────────────────────────────────────
initFlatFileCleaner({
  scanBtnId:'btnScanEmptyFolder', listId:'emptyFolderList', actionsId:'emptyFolderActions',
  selectAllBtnId:'btnSelectAllEmptyFolder', deleteBtnId:'btnDeleteEmptyFolder', subId:'emptyFolderSub',
  subDefault: () => t('advSubEmptyFolder'), proReason: null, featureKey: 'emptyfolder',
  emptyText: () => t('emptyNoEmptyFolders'),
  typeFn: () => 'folder',
  subText: (n) => t('subEmptyFolderCount', { count: n }),
  scanFn: async () => {
    if (FileCleaner) { const res = await FileCleaner.scanEmptyFolders(); return res.folders || []; }
    return Array.from({length:7}, (_,i) => ({
      name:`old_folder_${i+1}`, path:`/storage/emulated/0/Documents/old_folder_${i+1}`,
      size:0, dateMs:Date.now()-Math.floor(Math.random()*400)*86400000,
    }));
  },
  confirmTitle: () => t('modalDeleteEmptyFolderTitle'),
  confirmBody: (n) => t('modalDeleteEmptyFolderBody', { count: n }),
  resultDetails: (n) => [
    { icon:'📁', label: t('detailEmptyFolderDeleted'), value: n + ' folder' },
    { icon:'✅', label: t('detailStatus'),              value: t('statusNeater') },
  ],
  successToast: (n) => t('toastEmptyFolderDeleted', { count: n }),
});

// ── Download Folder Cleanup (>90 hari) — Free: hapus 1 file/hari, Pro: unlimited ─
initFlatFileCleaner({
  scanBtnId:'btnScanDownload', listId:'downloadFileList', actionsId:'downloadActions',
  selectAllBtnId:'btnSelectAllDownload', deleteBtnId:'btnDeleteDownload', subId:'downloadSub',
  subDefault: () => t('advSubDownload'), proReason: null, featureKey: 'download',
  freeMaxSelect: 1, dailyLimitKey: 'download',
  dailyLimitReason: () => t('dailyReasonDownload'),
  emptyText: () => t('emptyNoDownloadOld'),
  typeFn: f => guessFileType(f.name),
  subText: (n, sz) => t('subFilesCountSize', { count: n, size: fmt(sz) }),
  scanFn: async () => {
    const cutoff = Date.now() - 90 * 24 * 3600 * 1000;
    if (FileCleaner) { const res = await FileCleaner.scanDownloadOld({ cutoffMs: cutoff }); return res.files || []; }
    return Array.from({length:11}, (_,i) => ({
      name:`file_download_${i+1}.pdf`, path:`/storage/emulated/0/Download/file_download_${i+1}.pdf`,
      size:Math.floor(Math.random()*20+1)*1024*1024, dateMs:Date.now()-Math.floor(Math.random()*300+91)*86400000,
    }));
  },
  confirmTitle: () => t('modalDeleteDownloadTitle'),
  confirmBody: (n, sz) => t('modalDeleteDownloadBody', { count: n, size: fmt(sz) }),
  resultDetails: (n, sz) => [
    { icon:'📥', label: t('detailDownloadDeleted'), value: n + ' file' },
    { icon:'💾', label: t('detailStorageFreed'),    value: fmt(sz) },
  ],
  successToast: (n, sz) => t('toastDownloadDeleted', { size: fmt(sz) }),
});

// ── Screen Recording Cleanup (free scan, paid delete) ──────────────────────────
initFlatFileCleaner({
  scanBtnId:'btnScanScreenRec', listId:'screenRecFileList', actionsId:'screenRecActions',
  selectAllBtnId:'btnSelectAllScreenRec', deleteBtnId:'btnDeleteScreenRec', subId:'screenRecSub',
  subDefault: () => t('advSubScreenRec'), featureKey: 'screenrec',
  proReason: () => t('dailyReasonScreenRecPro'),
  emptyText: () => t('emptyNoScreenRec'),
  typeFn: () => 'video',
  subText: (n, sz) => t('subScreenRecCountSize', { count: n, size: fmt(sz) }),
  scanFn: async () => {
    if (FileCleaner) { const res = await FileCleaner.scanScreenRecordings(); return res.files || []; }
    return Array.from({length:6}, (_,i) => ({
      name:`Screenrecorder-2026-0${i+1}.mp4`, path:`/storage/emulated/0/Movies/Screen Recordings/rec_${i+1}.mp4`,
      size:Math.floor(Math.random()*300+50)*1024*1024, dateMs:Date.now()-Math.floor(Math.random()*200)*86400000,
    }));
  },
  confirmTitle: () => t('modalDeleteScreenRecTitle'),
  confirmBody: (n, sz) => t('modalDeleteScreenRecBody', { count: n, size: fmt(sz) }),
  resultDetails: (n, sz) => [
    { icon:'🎥', label: t('detailScreenRecDeleted'), value: n + ' file' },
    { icon:'💾', label: t('detailStorageFreed'),     value: fmt(sz) },
  ],
  successToast: (n, sz) => t('toastScreenRecDeleted', { size: fmt(sz) }),
});

// ── Unused App Cleaner ──────────────────────────────────────────────────────────
let unusedApps = [], unusedSelected = new Set();

function fmtLastUsed(ms, neverUsed) {
  if (neverUsed || !ms) return t('neverUsed');
  const days = Math.floor((Date.now() - ms) / (24*3600*1000));
  if (days < 30) return days + t('daysAgoSuffix');
  const months = Math.floor(days / 30);
  if (months < 12) return months + t('monthsAgoSuffixShort');
  return (months/12).toFixed(1) + t('yearsAgoSuffix');
}

async function scanUnusedApps() {
  if (!(await ensureUsageAccess())) { toast(t('toastUsageNeeded'), 'error'); return; }
  const btn = document.getElementById('btnScanUnused');
  btn.textContent = t('scanningEllipsis');
  btn.disabled = true;
  unusedApps = []; unusedSelected.clear();
  closeResultPanel();
  try {
    if (AppManager) {
      const res = await AppManager.scanUnusedApps();
      unusedApps = res.apps || [];
    } else {
      unusedApps = Array.from({length:6}, (_,i) => ({
        pkg: `com.demo.unused${i}`,
        name: `Demo App ${i+1}`,
        iconBase64: '',
        sizeBytes: Math.floor(Math.random()*300+20)*1024*1024,
        lastUsedMs: i % 2 === 0 ? Date.now() - (200+i*40)*24*3600*1000 : 0,
        neverUsed: i % 2 !== 0,
      }));
      await new Promise(r => setTimeout(r, 900));
    }
    unusedApps.sort((a,b) => (a.lastUsedMs||0) - (b.lastUsedMs||0));
    renderUnusedApps();
    toast(unusedApps.length
      ? t('toastUnusedFound', { count: unusedApps.length })
      : t('toastAllAppsUsed'));
  } catch(e) {
    toast(t('scanErrorPrefix') + e.message, 'error');
  } finally {
    btn.textContent = t('btnScanUnusedDefault');
    btn.disabled = false;
  }
}

function renderUnusedApps() {
  const list = document.getElementById('unusedFileList');
  if (!unusedApps.length) {
    list.innerHTML = `<div class="empty-state" style="padding:16px">${t('emptyAllAppsActive')}</div>`;
    document.getElementById('unusedActions').style.display = 'none';
    document.getElementById('unusedSub').textContent = t('advSubUnused');
    return;
  }
  const totalSz = unusedApps.reduce((s,a) => s+a.sizeBytes, 0);
  list.innerHTML = unusedApps.map(a => `
    <div class="file-item${unusedSelected.has(a.pkg)?' selected':''}" data-pkg="${encodeURIComponent(a.pkg)}">
      <div class="fi-thumb fi-thumb-app">
        ${a.iconBase64
          ? `<img class="fi-thumb-img loaded" src="${a.iconBase64}" alt="">`
          : '<span class="fi-thumb-fallback">📱</span>'}
      </div>
      <div class="fi-body">
        <div class="fi-name">${a.name}</div>
        <div class="fi-date">${fmtLastUsed(a.lastUsedMs, a.neverUsed)}</div>
      </div>
      <div class="fi-size">${fmt(a.sizeBytes)}</div>
      <div class="fi-check"></div>
    </div>`).join('');

  list.querySelectorAll('.file-item').forEach(el => {
    el.addEventListener('click', () => {
      const pkg = decodeURIComponent(el.dataset.pkg);
      if (unusedSelected.has(pkg)) { unusedSelected.delete(pkg); el.classList.remove('selected'); }
      else                          { unusedSelected.add(pkg);   el.classList.add('selected'); }
    });
  });
  document.getElementById('unusedActions').style.display = 'flex';
  document.getElementById('unusedSub').textContent = t('subAppsCountSize', { count: unusedApps.length, size: fmt(totalSz) });
}

document.getElementById('btnScanUnused').addEventListener('click', scanUnusedApps);
document.getElementById('btnSelectAllUnused').addEventListener('click', () => {
  const allSel = unusedSelected.size === unusedApps.length;
  unusedSelected.clear();
  if (!allSel) unusedApps.forEach(a => unusedSelected.add(a.pkg));
  renderUnusedApps();
});
document.getElementById('btnUninstallUnused').addEventListener('click', async () => {
  if (!unusedSelected.size) { toast(t('toastSelectMinApp'), 'error'); return; }
  const pkgs  = [...unusedSelected];
  const names = unusedApps.filter(a => pkgs.includes(a.pkg)).map(a => a.name).join(', ');

  showModal(t('modalUninstallTitle'),
    t('modalUninstallBody', { count: pkgs.length, names }),
    async () => {
      const btn = document.getElementById('btnUninstallUnused');
      btn.disabled = true;
      let uninstalled = 0;
      try {
        for (const pkg of pkgs) {
          if (AppManager) {
            try {
              const res = await AppManager.uninstallApp({ packageName: pkg });
              if (res.success) uninstalled++;
            } catch (e) { /* user membatalkan dialog uninstall untuk app ini, lanjut ke berikutnya */ }
          } else {
            uninstalled++;
            await new Promise(r => setTimeout(r, 400));
          }
        }
        unusedSelected.clear();
        await scanUnusedApps(); // re-scan supaya list mencerminkan state OS sebenarnya
        toast(t('toastUninstallResult', { done: uninstalled, total: pkgs.length }));
      } catch(e) {
        toast(t('toastUninstallErrorPrefix') + e.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
});

// ════════════════════════════════════════
//  STORAGE INFO (Header)
// ════════════════════════════════════════
async function loadStorageInfo() {
  // Invalidate the Storage tab's cached Internal Storage/RAM bars — every clean/delete flow
  // in the app calls loadStorageInfo() to refresh the header chip, but initStorage() only
  // re-fetches once per visit (storageInit guard) unless told otherwise, so without this the
  // Storage tab kept showing pre-clean numbers after cleaning from anywhere else.
  storageInit = false;
  let used = demo.storageUsed, total = demo.storageTotal;
  try {
    if (DeviceInfo) {
      const s = await DeviceInfo.getStorageStats();
      if (s.internalTotal > 0) { used = s.internalUsed; total = s.internalTotal; }
    }
  } catch(e) {}
  document.getElementById('storageUsed').textContent  = fmt(used);
  document.getElementById('storageTotal').textContent = fmt(total);
  const pct = Math.round(used / total * 100);
  document.getElementById('storageBar').style.width     = pct + '%';
  document.getElementById('storagePercent').textContent = pct + '%';
  const bar = document.getElementById('storageBar');
  if (pct > 85)      bar.style.background = 'linear-gradient(90deg,#c62828,#ff5252)';
  else if (pct > 70) bar.style.background = 'linear-gradient(90deg,#f57f17,#ffca28)';
  else               bar.style.background = 'linear-gradient(90deg,var(--green2),var(--blue))';
}

// ════════════════════════════════════════
//  ANDROID BACK BUTTON
// ════════════════════════════════════════
let _lastBackPress = 0;

window.handleBackButton = function handleBackButton() {
  const privacyScreen = document.getElementById('privacyScreen');
  if (!privacyScreen.classList.contains('hidden')) {
    privacyScreen.classList.add('hidden');
    return;
  }
  if (!document.getElementById('welcomeScreen').classList.contains('hidden')) {
    if (AppPlugin) AppPlugin.exitApp();
    return;
  }

  // Priority 0 — tutup preview foto/video full-size
  const previewModal = document.getElementById('previewModal');
  if (!previewModal.classList.contains('hidden')) {
    closePreview();
    return;
  }

  // Priority 1 — tutup result panel (Before/After)
  const panel = document.getElementById('resultPanel');
  if (!panel.classList.contains('hidden')) {
    closeResultPanel();
    return;
  }

  // Priority 2 — tutup modal konfirmasi
  const modal = document.getElementById('modal');
  if (!modal.classList.contains('hidden')) {
    modal.classList.add('hidden');
    return;
  }

  // Priority 3 — collapse accordion Advanced yang terbuka
  const advKeys = ['wa', 'telegram', 'camera', 'dup', 'unused',
                   'bigFile', 'apk', 'emptyFolder', 'download', 'screenRec', 'trash'];
  for (const key of advKeys) {
    const body = document.getElementById(key + 'Body');
    if (body && !body.classList.contains('hidden')) {
      toggleAdv(key);
      return;
    }
  }

  // Priority 4 — kembali ke tab Clean jika sedang di tab lain
  const active = document.querySelector('.section.active');
  if (active && active.id !== 'sec-clean') {
    document.querySelector('[data-sec="clean"]').click();
    return;
  }

  // Priority 5 — sudah di root → double-press untuk keluar
  const now = Date.now();
  if (now - _lastBackPress < 2000) {
    if (AppPlugin) AppPlugin.exitApp();
  } else {
    _lastBackPress = now;
    toast(t('toastPressBackAgain'));
  }
}

// ════════════════════════════════════════
//  INIT
// ════════════════════════════════════════
// Reporting-only per IntegrityGuard's design — a soft, dismissable warning, never a hard
// block, and only when this is neither a debug build nor the internal `unlocked` QA flavor
// (both flags come back from the native side itself so this can't accidentally fire during
// your own testing regardless of which build you're iterating on). No enforcement action
// beyond this toast exists yet — see DEVELOP.md for why going further needs a product
// decision, not just more code.
async function runIntegrityCheckSoftWarning() {
  if (!Security) return;
  try {
    const r = await Security.runIntegrityChecks();
    if (r.isDebugBuild || r.isUnlockedTestBuild) return;
    if (r.debuggerAttached || r.rooted || r.emulator || !r.signatureValid) {
      toast(t('integrityWarning'), 'error', 6000);
    }
  } catch (e) { /* best-effort — never block app usage over this */ }
}

// Cosmetic only — the real enforcement (block screen + self-uninstall prompt after the
// 14-day deadline) lives natively in MainActivity/TrialGuard and runs regardless of
// whether this ever gets to draw. This just gives testers a visible countdown.
async function showTrialBadge() {
  const badge = document.getElementById('trialExpiryBadge');
  if (!badge || !AppManager) return;
  try {
    const info = await AppManager.getBuildFlavor();
    if (!info || !info.isTimeLimitedBuild) return;
    badge.textContent = `BETA · ${info.trialDaysRemaining}h lagi`;
    badge.classList.remove('hidden');
  } catch (e) { /* not a time-limited build, or native call unavailable — leave hidden */ }
}

// In-app update prompt — reaches testers who can't be messaged directly (e.g. anonymous
// r/testercommunity recruits) and doesn't depend on their device's Play Store auto-update
// setting. No-ops silently on anything not installed via Play Store (sideloaded APK,
// unlocked/betatest flavors) since checkForUpdate() always resolves available:false there.
if (AppUpdate) {
  AppUpdate.addListener('updateDownloaded', () => {
    showModal(t('updateReadyTitle'), t('updateReadyBody'), () => AppUpdate.completeUpdate());
  });
}
async function checkForAppUpdate() {
  if (!AppUpdate) return;
  try {
    const r = await AppUpdate.checkForUpdate();
    if (r.downloaded) {
      showModal(t('updateReadyTitle'), t('updateReadyBody'), () => AppUpdate.completeUpdate());
    } else if (r.available) {
      toast(t('updateAvailableToast'), '', 6000);
      await AppUpdate.startUpdate();
    }
  } catch (e) { /* best-effort — never block app usage over this */ }
}

async function init() {
  setLang(currentLang); // applies static translations + syncs both toggle entry points
  isPro = await resolveInitialIsPro();
  setProState(isPro);
  await loadStorageInfo();
  runIntegrityCheckSoftWarning(); // fire-and-forget, must never delay init()
  showTrialBadge(); // fire-and-forget, must never delay init()
  checkForAppUpdate(); // fire-and-forget, must never delay init()
  refreshProStatus(); // fire-and-forget, must never delay init() — corrects the cached isPro guess
  loadProProduct(); // fire-and-forget, must never delay init() — swaps in the real Play Console price
  refreshAdPrivacyRow(); // fire-and-forget; native also pushes this once consent info arrives
}

// ─── Ad privacy options (UMP) ───────────────────────────────────────────────
// Called natively by MainActivity once the consent-info update finishes.
window.setAdPrivacyRowVisible = function (visible) {
  const row = document.getElementById('adPrivacyRow');
  if (row) row.classList.toggle('hidden', !visible);
};

async function refreshAdPrivacyRow() {
  if (!Security) return;
  try {
    const { required, diag } = await Security.getAdPrivacyStatus();
    window.setAdPrivacyRowVisible(required);
    const diagEl = document.getElementById('adDiag');
    if (diagEl) diagEl.textContent = diag || '';
  } catch (_) {}
}

let langLabelTaps = 0, langLabelTapTimer = null;
function onLangLabelTap() {
  langLabelTaps++;
  clearTimeout(langLabelTapTimer);
  langLabelTapTimer = setTimeout(() => { langLabelTaps = 0; }, 1500);
  if (langLabelTaps < 5) return;
  langLabelTaps = 0;
  document.getElementById('adDiag')?.classList.toggle('hidden');
  refreshAdPrivacyRow();
}

async function openAdPrivacyOptions() {
  if (!Security) return;
  try { await Security.showAdPrivacyOptions(); } catch (_) {}
  refreshAdPrivacyRow();
}

// Splash → App
function startApp() {
  setTimeout(async () => {
    // init() (incl. resolveInitialIsPro()'s native round-trip) runs BEFORE the splash starts
    // fading — otherwise the app could flash its default Free-tier lock state for a moment on
    // a fresh Pro-flavor install before the real flavor default lands.
    await init();
    const splash = document.getElementById('splash');
    splash.style.opacity = '0';
    setTimeout(() => {
      splash.classList.add('hidden');
      document.getElementById('app').classList.remove('hidden');
      // Land on a scan already running instead of an idle "0 MB" ring.
      if (Security) Security.appReady().catch(() => {}); // ads may show from here on
      scanClean({ auto: true });
    }, 500);
  }, 1200);
}

// ════════════════════════════════════════
//  PRIVACY POLICY GATE (first launch — must accept before entering app)
// ════════════════════════════════════════
const PRIVACY_KEY = 'sc_privacy_accepted_v1';

async function loadPrivacyPolicyText() {
  const file = currentLang === 'en' ? 'privacy_policy_en.txt' : 'privacy_policy_id.txt';
  try {
    const res = await fetch(file);
    if (!res.ok) throw new Error('fetch failed');
    return await res.text();
  } catch (e) {
    return t('privacyLoadError');
  }
}

function renderPrivacyText(raw) {
  const body = document.getElementById('privacyBody');
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  body.innerHTML = raw
    .trim()
    .split(/\n{2,}/)
    .map(p => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

// Read-only Privacy Policy, opened from the Welcome screen's link.
async function showPrivacyReadOnly() {
  const screen = document.getElementById('privacyScreen');
  const btnOk  = document.getElementById('btnPrivacyAccept');
  screen.classList.add('view-only');
  screen.classList.remove('hidden');
  btnOk.disabled = false;
  btnOk.textContent = t('privacyClose');
  btnOk.onclick = () => screen.classList.add('hidden');
  renderPrivacyText(await loadPrivacyPolicyText());
}

// ════════════════════════════════════════
//  WELCOME (replaces the old launch-time Settings redirects + privacy checkbox wall)
//  One plain screen says why storage access is needed; Android's own screen only opens
//  after the user taps Continue. Tapping Continue also accepts the Privacy Policy, which
//  stays one tap away via the link.
// ════════════════════════════════════════
async function getPermissionStatus() {
  if (!AppManager) return { storage: true, usage: true, storageViaSettings: false };
  try { return await AppManager.getPermissionStatus(); }
  catch (_) { return { storage: true, usage: true, storageViaSettings: false }; }
}

function showWelcome(status) {
  const screen = document.getElementById('welcomeScreen');
  document.getElementById('welcomeSettingsHint').classList.toggle('hidden', !status.storageViaSettings);
  screen.classList.remove('hidden');

  const enter = () => {
    localStorage.setItem(PRIVACY_KEY, '1');
    screen.classList.add('hidden');
    startApp();
  };
  document.getElementById('welcomePrivacyLink').onclick = (e) => { e.preventDefault(); showPrivacyReadOnly(); };
  document.getElementById('btnWelcomeLater').onclick = () => enter();
  const btn = document.getElementById('btnWelcomeContinue');
  btn.onclick = async () => {
    btn.disabled = true;
    if (AppManager) {
      try { await AppManager.requestStorageAccess(); } catch (_) {}
    }
    btn.disabled = false;
    enter();
  };
}

// ── Boot sequence ──
(async () => {
  const privacyAccepted = localStorage.getItem(PRIVACY_KEY) === '1';
  const status = await getPermissionStatus();
  if (privacyAccepted && status.storage) startApp();
  else showWelcome(status);
})();
