# SmartClean — Development Roadmap (Pre & Post Play Store)

> Dokumen ini dibuat sebagai referensi pengembangan lanjutan setelah app berjalan stabil dan siap naik ke Play Store.
> Status saat ini: **Production** — versionCode 15 (1.0.0) live (full rollout 178 negara,
> 2026-10-12). versionCode 17 (1.0.1) lolos Internal testing 2026-10-15, siap promote ke
> Production. Lihat changelog v16–17 di bawah. versionCode 18 (onboarding izin baru) siap
> Internal testing 2026-10-21.

---

## EasyTidy (branch `feat/easytidy`) — aplikasi baru pengganti SmartClean (2026-12-23)

Banding SmartClean ditolak; Google meminta paket baru + nama baru. EasyTidy = kode SmartClean v19 dengan
paket `com.easytidy.app`, versionCode 1, ikon/logo baru, product ID `easytidy_pro`.
versionCode 1 hanya untuk Internal testing (hash sertifikat masih milik SmartClean). versionCode 2 (1.0.1) memakai
SHA-256 dari Console, yang tidak cocok dengan sertifikat di HP (4F:C4…). versionCode 3 (1.0.2) menerima keduanya. Sebelum Production: produk `easytidy_pro` aktif dan pembelian Pro diuji.
Tanpa iklan: AdMob, UMP, dan izin AD_ID dihapus (akun AdMob ditutup Google).
Dihapus agar izin minimal: Unused App Cleaner, notifikasi, sisa data aplikasi (QUERY_ALL_PACKAGES, PACKAGE_USAGE_STATS,
REQUEST_DELETE_PACKAGES, notification listener).
Telegram Cleaner juga dihapus (cache-nya tidak bisa dijangkau aplikasi). Navigasi: Clean | Phone | Advance | Exit;
Phone = gabungan Storage + Battery. Aksen biru navy (tombol, progress, radar); latar gelap tetap seperti semula.
 Bagian di bawah ini adalah riwayat SmartClean.

### Status versionCode 3 (1.0.2) — Internal testing, 2026-12-23

Diuji di Oppo CPH2603, dipasang dari Play Store:

- [x] Tidak ada peringatan "signature mismatch" (di versionCode 2 masih muncul)
- [x] Produk `easytidy_pro` aktif, harga Rp 50.000 terbaca dari Play
- [x] Pembelian Pro berhasil; lencana PRO bertahan setelah aplikasi dimulai ulang dua kali
- [x] Tampilan tanpa iklan, screenshot toko diambil ulang

### Sisa pekerjaan sebelum Production

Uji:

- [ ] Buka lagi EasyTidy (online) minimal 10 menit setelah pembelian uji: PRO harus tetap ada (bukti pembelian terkonfirmasi ke Google)
- [ ] Hapus file lewat fitur khusus Pro, misalnya Recently Deleted, dengan file yang tidak penting
- [ ] Tombol Close di halaman Privacy Policy

Play Console:

- [ ] Store listing: ikon, feature graphic, screenshot, teks dari `store-assets/easytidy/`
- [ ] Privacy policy: https://susantosap-oss.github.io/policy_privacy/easytidy.html
- [ ] App content: Ads = No, Advertising ID = No, Data safety, Content rating, Target audience
- [ ] Deklarasi All files access (`MANAGE_EXTERNAL_STORAGE`), paling menentukan saat review
- [ ] Cek di Dashboard apakah closed testing 12 tester / 14 hari diwajibkan; kalau ya, mulai secepatnya

Lain-lain:

- [ ] Siapkan jawaban Data safety dan All files access sesuai isi kode
- [ ] Cadangkan keystore dan password di luar laptop (tidak ada di GitHub)
- [ ] Gabungkan `feat/easytidy` ke `master` setelah semua uji lolos

## Changelog — versionCode 19 (1.1.0): Perbaikan Suspend Deceptive Behavior (2026-12-23)

Play men-suspend app pada 2026-12-09: *"claims functionalities that are not possible to implement"*
(screenshot tab Defrag + full description).

- **Dihapus:** Defrag & Optimize Storage (log-nya hanya teks), Boost Memory, Scan/Kill Apps di
  Battery (angka RAM perkiraan, "+~15% lifetime" teks tetap), baris App Cache Total. Jangan
  dikembalikan: aplikasi biasa tidak bisa melakukan defrag/TRIM.
- Tab Defrag → **Storage**, hanya info. `MemoryBoosterPlugin` → `DeviceInfoPlugin` (hanya baca).
- Semua cleaner melaporkan byte & jumlah yang benar-benar terhapus (native `delete()` sukses); file yang gagal
  tetap ada di daftar (`failedPaths`, `runDelete()` di app.js). Panel Before/After hanya storage.
- Izin yang tidak dipakai dihapus dari manifest (READ_MEDIA_*, KILL_BACKGROUND_PROCESSES, dll.).
- **Remove Ads (panduan Private DNS) dihapus**: berisiko melanggar larangan mengganggu iklan aplikasi lain.
- Notifikasi ditampilkan sebagai jumlah, tidak lagi dihitung 1 KB per notifikasi ke total junk.
- Unused App: label "Tidak ada catatan pemakaian" (bukan "Belum pernah dipakai"); scan wajib izin Akses penggunaan.
- Kartu "Bersihkan Cache Semua App" → **"Buka Pengaturan Penyimpanan"**: hanya shortcut, tidak menghapus cache.
- Privacy Policy (ID/EN), teks Welcome, dan deskripsi Play mengungkap AdMob; klaim performa dihapus.
- Iklan baru tampil setelah masuk aplikasi (`Security.appReady()`), bukan di Welcome/Privacy Policy (dulu menutupi
  tombol Close).
- Tanpa izin penyimpanan tidak ada scan ("Belum di-scan" + tombol Aktifkan Izin), bukan "0 B junk";
  semua cleaner Advanced memakai `ensureStorageAccess()`. Hasil scan tidak lagi hilang saat pindah tab.

---

## Changelog — versionCode 18: Onboarding Izin Sederhana + Auto-Scan (2026-10-21)

### Masalah
Play Console: 27 akuisisi tapi hanya 4 first open. Saat pertama dibuka, `MainActivity` langsung
melempar user ke Settings **"All files access"**, lalu **"Usage access"**, lalu tembok Kebijakan
Privasi + checkbox — sebelum user melihat satu kalimat pun dari SmartClean.

### Perubahan
- **Tidak ada lagi izin yang diminta otomatis dari native.** `requestLegacyStoragePermission()`,
  `requestManageStoragePermission()`, `requestUsageAccessPermission()` dihapus dari
  `MainActivity`; diganti method plugin `AppManager.getPermissionStatus()`,
  `requestStorageAccess()`, `requestUsageAccess()` (resolve setelah user kembali dari Settings).
- **Layar Welcome** (`#welcomeScreen`, ID/EN): "SmartClean membutuhkan izin penyimpanan…" +
  [Lanjutkan] + "Nanti saja". Android 11+ menampilkan petunjuk *aktifkan "Izinkan akses untuk
  mengelola semua file", lalu tekan Kembali*. Muncul selama izin penyimpanan belum ada.
- **Kebijakan Privasi**: checkbox wajib diganti kalimat *"Dengan menekan Lanjutkan, Anda
  menyetujui Kebijakan Privasi"* (selalu tampil — Android Auto Backup memulihkan
  `sc_privacy_accepted_v1` saat reinstall, jadi jangan disembunyikan berdasarkan flag itu).
  Link membuka `#privacyScreen` mode baca-saja (`.view-only`). `showPrivacyGate()` dihapus.
- **Auto-scan**: setelah splash (dipersingkat 2,5 s → 1,2 s) langsung `scanClean({auto:true})`.
  Popup izin notifikasi **tidak** muncul di auto-scan; tetap muncul saat Scan Junk manual.
- **Usage Access** hanya diminta (dengan penjelasan, sekali per sesi) saat Battery → Scan Apps
  atau Aplikasi Tidak Terpakai.
- Android 6–10: kalau user pernah memilih **"Don't ask again"**, Lanjutkan membuka **App info**
  (dialog tidak akan muncul lagi). Ditandai via SharedPreferences `sc_permissions`.
- Izin ditolak → toast "Izin penyimpanan belum aktif…" muncul **setelah** toast hasil scan.
- Toast panjang kini wrap (dulu `nowrap`, terpotong di layar 720px).

### Verifikasi (2026-10-21, build unlockedDebug, install bersih)
| | Oppo A5s CPH1909 (Android 8.1) | Oppo CPH2603 (Android 16) |
|---|---|---|
| Welcome tampil saat pertama buka | ✅ (tanpa petunjuk Settings) | ✅ (dengan petunjuk) |
| Lanjutkan → izin diberikan | dialog Allow → masuk + auto-scan ✅ | All files access → Back → auto-scan 1,4 GB ✅ |
| Izin ditolak | masuk, 0 B, toast peringatan ✅ | masuk, 0 B, toast peringatan ✅ |
| "Don't ask again" → Lanjutkan | App info terbuka ✅ | – |
| Usage Access di Battery → Scan Apps | – | modal → Settings → kembali ✅ |
| Popup notifikasi saat Scan Junk manual | – | ✅ |

---

## Changelog — versionCode 16–17: Iklan AdMob Benar-benar Tampil + Consent GDPR (2026-10-15)

### 🔴 Temuan utama: banner iklan TIDAK PERNAH tampil di v12–v16
`BridgeActivity.onCreate()` milik Capacitor meng-inflate **`R.layout.bridge_layout_main`**, jadi
`res/layout/activity_main.xml` (tempat `AdView` dulu didefinisikan) tidak pernah dipakai →
`findViewById(R.id.adView)` = null → `setupAds()` langsung `return` → tidak ada request iklan
sama sekali (dan sejak v16, consent UMP juga tidak pernah ditanyakan). Klaim "AdMob verified" di
v12 keliru — yang terlihat di layar selama ini hanya placeholder CSS `.ad-banner-slot`.
Ketahuan lewat `adb shell dumpsys activity top` (hanya `CapacitorWebView`, tidak ada `AdView`).

**Fix (v17):**
- `activity_main.xml` → **`res/layout/bridge_layout_main.xml`** (override layout Capacitor; wajib
  tetap `com.getcapacitor.CapacitorWebView` dengan id `webview`).
- `AdView` **dibuat di kode** (`MainActivity.setupAds()`), bukan XML — AdView XML tanpa
  `app:adUnitId` menggambar kotak merah *"Required XML attribute adUnitId was missing"*, dan
  unit ID beda per build (test vs prod).
- Margin bawah banner = bagian nav bar yang **benar-benar tertimpa konten** (diukur setelah
  layout di `applyBottomInsets()`), dipakai juga untuk `--safe-bottom` CSS. Sebelumnya inset
  mentah dipakai → di Android lama (non edge-to-edge) muncul celah kosong & placeholder terlihat.
- `bannerRequested` mencegah 3× `loadAd()` per launch; retry otomatis di `onResume()` kalau
  load gagal (mis. "No fill" pertama kali).

### Consent GDPR — Google UMP (v16, diperbaiki v17)
- `user-messaging-platform:3.0.0`; `MobileAds.initialize()` + `loadAd()` hanya setelah
  `canRequestAds()`. User Pro tidak pernah ditanya. Pesan diatur di AdMob → Privacy & messaging
  (European regulations, status Published).
- Tab Advanced: baris **Privasi Iklan → Kelola** (hanya kalau `privacyOptions=REQUIRED`).
- v17: gagal `requestConsentInfoUpdate`/form → dicoba ulang di `onResume()` (dulu sekali per proses).
- **Diagnostik tersembunyi:** tap label "Bahasa Aplikasi" 5× di Advanced → status consent,
  `canRequestAds`, error consent/banner terakhir. Logcat tag **`SmartCleanAds`**.

### Lain-lain
- `versionName` kini ikut naik (**1.0.1**) supaya versi bisa dibedakan di App info.
- app-ads.txt: repo GitHub Pages `susantosap-oss/susantosap-oss.github.io` (root domain), Website
  di Play Console store listing = `https://susantosap-oss.github.io`. Verifikasi AdMob ≤24 jam.

### Verifikasi (2026-10-15, install dari Play Internal testing)
| | Oppo A5s CPH1909 (Android 8.1) | Oppo CPH2603 (Android 16) |
|---|---|---|
| Consent tanpa VPN (ID) | NOT_REQUIRED, tanpa form ✅ | NOT_REQUIRED ✅ |
| Consent VPN Netherlands | Form UMP muncul → OBTAINED ✅ | – |
| Banner prodDebug (test ad) | "Nice job! 320x50 test ad" ✅ | – |
| Banner iklan asli | TikTok Shop (setelah 2× No fill) ✅ | Google One ✅ |
| Posisi banner | pas di bawah bottom nav ✅ | pas di atas gesture bar ✅ |

Catatan: APK hasil build lokal (upload key) memunculkan toast merah integrity warning dan tidak
bisa menimpa versi Play (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`) — itu perilaku yang benar.

---

## Changelog — versionCode 15: Rilis Production Pertama (2026-10-10)

Google Play production access granted; versionCode 15 diverifikasi di Internal testing lalu
dikirim ke review Production (full rollout, 177 negara + rest of world). Branch `master`.

### UI / UX
- **Optimization Score dihapus dari Result Panel** — cuma dekorasi (non-clickable) dan hampir
  selalu "Minimal" karena rumusnya `(sDiff + rDiff) / 4` dari selisih persen storage/RAM, yang
  nyaris tidak bergerak setelah clean cache. Panel kini berakhir di total freed + rincian.
- **Header badge dibalik logikanya** — sebelumnya tombol "(PRO)" adalah ajakan upgrade yang
  justru *hilang* setelah user beli. Sekarang: Free → tombol outline **Upgrade** (buka modal),
  Pro → badge kuning **PRO** (status). Label tanpa ⭐ supaya judul "SmartClean" tidak terpotong.
- **Daftar benefit modal Upgrade diganti** — daftar lama (Download/APK/Screen Recording) tidak
  akurat (Download sebenarnya gratis 1 file/hari) dan tidak menyebut "tanpa iklan". Daftar baru
  mengikuti gating nyata: tanpa iklan · WA Cleaner lengkap (Dokumen & Audio) · Camera & Gallery
  + Unused App Cleaner · hapus tanpa batas (Big File/Download/APK/Screen Rec/Recently Deleted) ·
  Duplicate Finder semua storage · Boost & Defrag tanpa batas + detail Before/After.

### Telegram Cleaner → gratis
Dicek langsung di device (OPPO CPH2603): folder yang bisa diakses cuma ±14 KB
(`Android/media/org.telegram.messenger`), sementara cache asli (±25 MB) ada di
`Android/data/org.telegram.messenger` yang diblokir scoped storage. Fitur berbayar yang hampir
selalu kosong = risiko refund/rating buruk, jadi:
- Pro lock dicabut (JS `PRO_LOCKED_CARDS` + native `EntitlementGuard` + `scanTelegramMedia`).
- Scan ditambah folder "Save to Gallery/Downloads": `Pictures|Movies|Download|Music/Telegram`
  (`TG_SAVED_DIRS` di `FileCleanerPlugin`).
- Kotak panduan + tombol **Buka Telegram** (`AppManager.openTelegram()`) → user diarahkan ke
  Settings → Data and Storage → Storage Usage → Clear Cache bawaan Telegram.

### Keamanan Pro (anti-mod) — lihat juga Phase 8
| Celah | Perbaikan |
|---|---|
| Native Pro flag ditulis dari JS (`Security.setEntitlement`) — patch 1 baris `app.js` di APK repack membuka semua aksi hapus Pro | Di release build, **hanya `BillingManagerPlugin`** yang menulis `EntitlementGuard`; `setEntitlement` dari JS diabaikan (masih dipakai di debug/unlocked untuk QA) |
| APK re-signed (mod) cuma dapat toast peringatan | `EntitlementGuard.isPro()` = false kalau cert bukan Play App Signing (`SecurityPlugin.isOfficialSignature()`, di-cache per proses). Konstanta dicek ulang ke `apksigner` atas base.apk dari Play: `1543d930…233e` |
| Purchase palsu (emulasi billing ala Lucky Patcher) | `BillingManagerPlugin.isGenuine()` verifikasi `originalJson`+`signature` dengan **license key asli** Play Console (sudah diisi, obfuscated di `SecurityPlugin`) |
| Pro hilang kalau `queryPurchasesAsync` error/offline (dianggap "not owned") | Hanya respons OK yang mengubah status; `load()` mulai dari state terakhir di `EntitlementGuard` |

Play Console: **Automatic protection + Installer check** diaktifkan sebelum upload.

**Masih terbuka (sengaja):** limit yang hanya dicek di JS — Boost/Defrag 1x/hari, cap grup
Duplicate (lihat known gap di changelog Anti-Modding), detail Before/After. Aksi hapus file
tetap terkunci native. Proteksi penuh butuh backend (Play Developer API / Play Integrity).

### Build Unlocked Test (QA internal)
- Bug: `refreshProStatus()`/Restore menanyakan Billing untuk package
  `com.smartclean.app.unlocked.dev` yang tidak ada di Play → selalu "not owned" → Pro tercabut.
  Sekarang dilewati di build unlocked; Billing juga tidak menulis native flag di debug/unlocked.
- **Toggle QA:** tap badge **PRO** di header → Free; **Restore Purchase** → Pro (hanya build
  unlocked, no-op di production). APK: `android/app/build/outputs/apk/unlocked/debug/`.
- `pm clear` diblokir di ColorOS → untuk reset state pakai `adb uninstall` + install ulang.

### Verifikasi
- Unlocked Test di device: Pro/Free toggle, header badge, modal Upgrade, Telegram card tanpa 🔒,
  tanpa error JS di logcat (screenshot).
- **Production (Internal testing, update dari v12 via Play tanpa uninstall):** versionCode 15,
  installer `com.android.vending`, badge PRO, iklan hilang, tidak ada "Rejected purchase", dan
  hapus file APK dummy (`Download/zz_smartclean_test.apk`) **berhasil** → native gate mengakui
  Pro dengan cek signature + license key aktif. Ulangi tes ini tiap rilis yang menyentuh Pro.
- ⚠️ Pelajaran: string i18n English dengan apostrof (`Telegram's`) tanpa escape sempat bikin
  `app.js` gagal parse → app stuck di splash. Selalu jalankan `node --check src/js/app.js`
  sebelum build.

---

## Changelog — Privacy Policy Gate Ported dari `master` (2026-09-05)

Branch `unlocked-test` dibuat SEBELUM `master` menambahkan first-launch Privacy Policy gate
(commit billing `2793c14`), jadi fitur ini tidak pernah ada di branch ini sampai sekarang —
bukan regresi dari perubahan sesi ini, cuma belum pernah di-merge.

### Yang diported
- `showPrivacyGate()` (`src/js/app.js`): layar full-screen wajib disetujui sebelum `startApp()`
  jalan, persis pola master — checkbox harus dicentang dulu sebelum tombol "Setuju & Lanjutkan"
  aktif, tombol "Tolak & Keluar" memanggil `AppPlugin.exitApp()`.
- `PRIVACY_KEY = 'sc_privacy_accepted_v1'` di localStorage — sekali disetujui, tidak muncul lagi
  sampai user clear app data / uninstall-reinstall.
- CSS `.privacy-*` (`src/css/style.css`) & markup `#privacyScreen` (`src/index.html`) — di-port
  1:1 dari master.

### Yang DIUBAH dari versi master (bukan copy-paste polos)
- **Isi kebijakan sekarang bilingual** — `src/privacy_policy_id.txt` +
  `src/privacy_policy_en.txt`, dipilih otomatis sesuai `currentLang` saat ini di
  `loadPrivacyPolicyText()`. Semua label statis di layar (judul, checkbox, tombol) pakai
  `data-i18n` seperti bagian app lainnya.
- **Poin 2 (Izin Akses Perangkat) dikoreksi**: teks asli dari master mengklaim app minta izin
  **Kamera** "untuk mengambil foto dan video properti/even/lokasi" — SmartClean tidak pernah
  request permission `CAMERA` sama sekali (cek `AndroidManifest.xml`), ini sepertinya teks
  boilerplate nyasar dari project lain. Diganti dengan daftar izin yang benar-benar dipakai app
  ini (Storage/All Files Access, Notification Access, Usage Access, local storage) — mengklaim
  izin yang tidak diminta di Privacy Policy adalah risiko penolakan review Play Store, bukan
  cuma masalah kerapian teks.
- Tanggal berlaku diperbarui ke tanggal port ini (5 September 2026) karena isinya berubah.

### Boot sequence
`init()` (deteksi flavor Pro, storage stats, integrity check) sekarang dibungkus dalam
`startApp()` — dipanggil langsung kalau `PRIVACY_KEY` sudah `'1'`, atau lewat
`showPrivacyGate()` dulu kalau belum. `applyStaticI18n()` dipanggil sekali lagi secara
**immediate** (bukan cuma di dalam `init()`) supaya splash screen DAN layar privacy policy
sama-sama tampil dengan bahasa yang benar sejak frame pertama, bukan nunggu `init()` jalan
2.5 detik kemudian.

---

## Changelog — Advanced Cleaner Tools & Dashboard Reorg (2026-09-05)

Branch `unlocked-test`. Enam fitur baru ditambahkan ke `FileCleanerPlugin.java` (native scan,
delete lewat `FileCleaner.deleteFiles` generik yang sudah ada) + wiring di `src/js/app.js` dan
`src/index.html`. Detail pembagian Free/Pro tiap fitur ada di tabel Phase 2 di bawah.

### Fitur baru
| Fitur | Native method | Catatan |
|---|---|---|
| **Big File Cleaner** | `scanBigFiles` | File > 100MB, seluruh storage (skip `Android/`) |
| **APK Installer Cleaner** | `scanApkFiles` | Cari semua `.apk` di storage |
| **Empty Folder Cleanup** | `scanEmptyFolders` | Deteksi bottom-up — folder berisi cuma folder kosong lain ikut kehitung |
| **Download Folder Cleanup** | `scanDownloadOld` | Filter tetap (bukan dropdown): file > 90 hari di folder Download |
| **Screen Recording Cleanup** | `scanScreenRecordings` | Match nama file (`screenrecord`/`screen_recording`/dll) di folder Movies/DCIM |
| **Telegram Cleaner** | `scanTelegramMedia` | Scope: media (Images/Video/Documents/Audio) + cache di shared storage saja — lihat catatan di bawah |

**Kenapa Telegram Cleaner tidak literal "message database":** berbeda dari WhatsApp,
database chat Telegram tersimpan di `Android/data/org.telegram.messenger/...` (private app
storage) yang diblokir scoped storage untuk app pihak ketiga — sama seperti masalah yang
sudah membuat "App/Browser/Game Cache" dihapus dari fitur Scan Junk. Yang bisa diakses cuma
folder media shared-storage Telegram sendiri (termasuk media grup chat), jadi fiturnya di-scope
ke situ saja, bukan janji "hapus database pesan" yang secara teknis tidak bisa dipenuhi.

### Reorganisasi Dashboard Advanced
- Grup baru **Social Media Cleaner**: WhatsApp Cleaner + Telegram Cleaner
- Grup baru **Deep Cleaner**: Download Folder Cleanup (>90 hari) + Recently Deleted + Duplicate
  Finder + Big File Cleaner — Recently Deleted dipindah dari tab Defrag ke sini (accordion card,
  bukan lagi kartu statis)
- **Browser Cleaner card dihapus** — 100% tumpang tindih dengan "Bersihkan Cache Semua App"
  (keduanya cuma deep-link ke cleaner bawaan OS)

### Bug fix — Recently Deleted terdeteksi 0
`scanRecentlyDeleted`/`cleanRecentlyDeleted` sebelumnya cuma query MediaStore `IS_TRASHED`,
yang cuma menangkap trash resmi Android 11+ (mis. dari Google Photos). OEM recycle bin (Samsung
My Files, MIUI Gallery/Security, dll.) sering pakai folder tersembunyi sendiri di shared storage
(`.Trash`, `.trashed`, dll.) yang tidak pernah register ke MediaStore — inilah kemungkinan
penyebab app cleaner OS lain melihat 200MB sementara SmartClean melihat 0. Ditambahkan scan
tambahan atas folder-folder kandidat tersebut (`HIDDEN_TRASH_NAMES` di `FileCleanerPlugin.java`),
digabung ke angka MediaStore. **Perlu divalidasi di device nyata** — kalau masih 0, cek nama
folder recycle bin OEM device tsb (lewat file manager, tampilkan hidden files) dan tambahkan ke
`HIDDEN_TRASH_NAMES`/`HIDDEN_TRASH_PARENTS`.

### Freemium scaffold (sementara, lihat Phase 2)
`isPro` masih flag lokal (`localStorage`), belum tersambung ke Google Play Billing asli di
branch ini — lihat catatan implementasi di tabel Phase 2 di bawah.

---

## Changelog — Full Free/Pro Gating & Dua Build Terpisah untuk Testing (2026-09-05)

Branch `unlocked-test`. Seluruh pembagian Free/Pro dari tabel Phase 2 (termasuk fitur yang
sudah ada dari awal — WA Cleaner, Duplicate Finder, Recently Deleted, Camera/Unused/Ads,
Before/After panel, daily limit Clean/Defrag/Boost) sekarang diterapkan di `src/js/app.js`
(sebelumnya cuma 6 fitur baru sesi ini yang di-gate). Detail per-fitur ada di tabel Phase 2.

### PENTING — SmartClean tetap SATU app, bukan APK Free + APK Pro
Free dan Pro **bukan** dua APK terpisah untuk didistribusikan — keduanya adalah state di
dalam SATU app "SmartClean" yang sama (`isPro` flag + `requirePro()`/`checkDailyLimit()` gate
di `src/js/app.js`), persis seperti yang akan jalan di Play Store nanti setelah Google Play
Billing tersambung.

Yang dibuat terpisah cuma untuk KEBUTUHAN TESTING INTERNAL: sebuah kedua Gradle product
flavor **`unlocked`** yang start dalam kondisi full-unlocked (tanpa perlu tap Upgrade
berkali-kali) supaya QA bisa cek UI/UX tiap layar Pro dengan cepat. Flavor ini **tidak pernah
didistribusikan ke publik**.

| | `prod` (dipakai untuk release) | `unlocked` (internal QA only) |
|---|---|---|
| Package | `com.smartclean.app` | `com.smartclean.app.unlocked` |
| Nama app | SmartClean | SmartClean (Unlocked Test) |
| Icon | Icon baru (`android/app/src/prod/res/mipmap-*`, di-cherry-pick dari `master`) | Icon default (`android/app/src/main/res/mipmap-*`, belum diganti) |
| Default `isPro` saat fresh install | `false` (Free tier normal) | `true` (semua fitur Pro terbuka) |
| Cara kerja default | `BuildConfig.IS_UNLOCKED_TEST_BUILD` (`android/app/build.gradle` productFlavors) dibaca lewat `AppManagerPlugin.getBuildFlavor()` di `resolveInitialIsPro()` (`src/js/app.js`) | sama |

Kedua build bisa diinstall SEKALIGUS di HP yang sama (applicationId beda) karena
`applicationIdSuffix ".unlocked"` di flavor `unlocked`. Toggle manual "Upgrade"/"kembali ke
Free" di dalam app tetap jalan di kedua build — default flavor cuma menentukan state AWAL
sebelum ada localStorage tersimpan.

**Build & install:**
```bash
npx cap sync android
cd android
./gradlew.bat assembleProdDebug assembleUnlockedDebug
adb install -r app/build/outputs/apk/prod/debug/app-prod-debug.apk
adb install -r app/build/outputs/apk/unlocked/debug/app-unlocked-debug.apk
```

### Penyesuaian setelah review manual di device
- **Remove Ads dipindah dari Pro ke Free** — ini cuma shortcut ke Private DNS settings OS,
  bukan fitur SmartClean yang di-maintain, jadi menguncinya di belakang Pro tidak menambah
  nilai jual Pro.
- **Big File Cleaner & Download Folder Cleanup**: bukan lagi "scan gratis, hapus Pro" —
  sekarang Free bisa hapus **1 file/hari** (pilih 1 dari hasil scan, `freeMaxSelect:1` bikin
  seleksi jadi single-select di UI saat Free), Pro hapus tanpa batas. Alasan lengkap ada di
  catatan psikologi limit di tabel Pro di atas.
- **Ad banner slot (layout placeholder only)** — `#adBannerSlot` (`src/index.html` +
  `.ad-banner-slot`/`--ad-h` di `src/css/style.css`) reserve posisi banner AdMob adaptif di
  bawah bottom nav (tidak menumpuk — nav dan setiap elemen `position:fixed` lain otomatis naik
  lewat variabel CSS `--ad-h`), muncul cuma utk Free (`body.is-pro` menyembunyikannya). **Belum
  ada SDK AdMob asli** — ini murni placeholder posisi, lihat Phase 3 untuk rencana wiring SDK
  sesungguhnya.
- **Toast "tekan sekali lagi untuk keluar" numpuk dengan tombol Scan Junk** — `.toast`
  (`src/css/style.css`) diubah dari background semi-transparan (`rgba(...,.15)`) jadi solid
  (`var(--bg2)`) + `box-shadow` — sengaja tetap menumpuk di posisi yang sama (bukan dipindah),
  cuma sekarang beneran menutupi tombol di belakangnya jadi teks toast selalu terbaca.

---

## Changelog — i18n: Toggle Bahasa Indonesia / English (2026-09-05)

Branch `unlocked-test`. Cakupan **full** (bukan cuma UI statis) sesuai pilihan eksplisit —
semua toast, judul/isi modal konfirmasi, detail Before/After, alasan upgrade Pro, dll ikut
diterjemahkan, bukan cuma label kartu.

### Arsitektur
- Dictionary `I18N = { id: {...}, en: {...} }` di `src/js/app.js` (setelah blok Pro-gating,
  sebelum `demo` state) — **314 key**, sama persis di kedua bahasa (diverifikasi otomatis saat
  sesi ini: 0 key hilang, 0 key tidak terpakai).
- `t(key, vars)` — lookup + `{placeholder}` substitution sederhana (`t('modalDeleteWABody',
  {count: 5, size: '120 MB'})`), fallback ke `I18N.id` lalu ke `key` mentah kalau key tidak ada.
- `applyStaticI18n()` — jalan lewat `[data-i18n]` di HTML (textContent) atau `[data-i18n-html]`
  (innerHTML, dipakai utk teks yang punya `<b>`/`<br>` di dalamnya, mis. section Remove Ads).
  **Penting:** kalau nilai key dipakai via `data-i18n` biasa (textContent), JANGAN taruh HTML
  entity (`&amp;`, `&gt;`) di dictionary — textContent tidak decode entity, hasilnya teks
  `&amp;` mentah muncul di layar (bug nyata yang kejadian & sudah diperbaiki sesi ini, lihat
  `advSubTrash`). Tulis karakter literal (`&`, `>`) langsung.
- `setLang(lang)` / `window.toggleLang()` — simpan pilihan ke `localStorage` (`sc_lang`),
  update kedua entry point UI sekaligus (badge header + baris di Advanced tab).
- **Auto-detect saat install pertama**: `detectDefaultLang()` baca `navigator.language` — HP
  berbahasa Indonesia default ke `id`, selain itu default ke `en`. Sama seperti pola
  `resolveInitialIsPro()` yang sudah ada: cuma berlaku kalau belum ada pilihan tersimpan,
  toggle manual (header ATAU Advanced tab) selalu menang sesudahnya.
- String dengan isi dinamis yang di-generate berulang (label `CLEAN_ITEMS`, `PRO_LOCKED_CARDS`
  reason, config `initFlatFileCleaner`) memakai **getter/fungsi**, bukan string biasa — supaya
  otomatis ikut bahasa terbaru tiap dibaca, bukan beku di bahasa saat modul di-load.

### Cara nambah string baru
- HTML statis: `<span data-i18n="myKey">Teks Indonesia</span>` (kalau bersebelahan dengan badge
  non-translatable spt `.pro-lock`, taruh `data-i18n` di span TERPISAH, bukan di parent —
  textContent parent akan menghapus badge anak).
- JS dinamis: ganti string literal dengan `t('myKey')` atau `t('myKey', {n: 5})`, lalu tambah
  key ke `I18N.id` **dan** `I18N.en`.

### Entry point toggle
- Badge di header (`#btnLangToggle`, sebelah chip storage) — menampilkan bahasa TUJUAN (mis.
  tampil "EN" saat sedang ID).
- Baris "Bahasa Aplikasi" di paling atas tab Advanced (`#langRow`, di luar semua kartu/grup
  Pro) — dua tombol "Indonesia"/"English" (nama bahasa sengaja tidak diterjemahkan, mengikuti
  konvensi umum language picker), keduanya selalu sinkron dengan badge header.

### Bug lain yang ditemukan & diperbaiki saat verifikasi di device
- Storage chip header ("117 GB / 224.5 GB") jadi 2 baris setelah badge bahasa ditambahkan di
  sebelahnya — font-size `.storage-chip`/`.lang-toggle-btn` diperkecil (12px → 10.5px) +
  `white-space: nowrap`.

---

## Changelog — Anti-Modding Security Layer (2026-09-05)

Branch `unlocked-test`. Native (Java only, no NDK/Kotlin) hardening untuk paywall Free/Pro,
memakai apa yang bisa dibangun tanpa backend — Play Integrity API dan verifikasi purchase
server-side sengaja di-skip untuk sesi ini (keduanya butuh Cloud project/service account yang
belum ada), begitu juga native code/NDK (project ini 100% Java, tetap begitu).

### Temuan kritis yang mengubah prioritas: celah bypass lewat WebView
`isPro` dan semua gating (`requirePro()`/`checkDailyLimit()`/`PRO_LOCKED_CARDS`) sebelumnya
HANYA hidup di `src/js/app.js` (JavaScript di WebView) — plugin native (`FileCleanerPlugin`,
`DuplicateFinderPlugin`, `AppManagerPlugin`) yang benar-benar mengeksekusi aksi sensitif (hapus
file, scan Telegram, uninstall app) sama sekali tidak tahu status Pro, tinggal menjalankan
apapun yang diminta JS. Artinya jalan termudah modder BUKAN membongkar signature/Play Integrity
sama sekali — cukup patch/hook `app.js` (tanpa menyentuh APK sedikit pun) untuk melewati cek
JS, lalu panggil method plugin native langsung. Ini kelemahan spesifik arsitektur Capacitor/
hybrid-WebView, dan jadi prioritas utama sebelum lapisan proteksi lain berarti apa-apa.

### Yang dibangun
| Lapisan | File | Status |
|---|---|---|
| **Native entitlement gate** (perbaikan utama) | `security/EntitlementGuard.java` + gating di `FileCleanerPlugin`/`AppManagerPlugin` | ✅ Aktif, mirror aturan Free/Pro tabel Phase 2 |
| Anti-debugger / anti-emulator / root detection | `security/IntegrityGuard.java` | ✅ Aktif, reporting-only (lihat catatan enforcement) |
| APK signature self-check | `IntegrityGuard.verifyAppSignature()` | ✅ Aktif, tapi pakai **hash keystore debug** — lihat TODO Phase 1 |
| ProGuard/R8 + resource shrinking | `build.gradle` release buildType | ✅ Aktif — `assembleProdRelease` terbukti berhasil (APK unsigned 1.5MB vs debug 4.2MB) |
| Verifikasi signature Play Billing lokal | `security/LicenseVerifier.java` | ⏸️ Utility siap pakai, TIDAK disambung ke flow apapun (belum ada Billing asli di branch ini) |
| String/constant obfuscation | `security/Obfuscated.java` | ✅ Dipakai untuk 2 constant di atas (speed bump, bukan kriptografi — lihat komentar di file) |
| Google Play Integrity API | — | ❌ Di-skip sesi ini (butuh backend verifikasi token, lihat diskusi) |
| Native code / NDK | — | ❌ Di-skip sesi ini (tetap 100% Java) |

### Cara kerja native entitlement gate
`EntitlementGuard` (SharedPreferences terpisah dari storage WebView, `"sc_security"`) mem-mirror
`isPro` + status "sudah dipakai hari ini" per fitur. `setProState()` di `app.js` sekarang juga
memanggil `Security.setEntitlement({isPro})` setiap kali berubah (termasuk saat resolve dari
build-flavor default & toggle manual Upgrade/kembali ke Free) — jadi native selalu sinkron
dengan state JS tanpa perlu restart app. Setiap `FileCleaner.deleteFiles`/`scanTelegramMedia`/
`cleanRecentlyDeleted` dan `AppManager.uninstallApp` sekarang mengirim/mengecek param `feature`
(`bigfile`/`apk`/`download`/`screenrec`/`telegram`/`camera`/`unused`/`recentlyDeleted`/`wa`) dan
menolak (`call.reject("PRO_REQUIRED")`) kalau `EntitlementGuard.isFeatureAllowed()` bilang tidak
— aturan per key persis meniru tabel Free/Pro Phase 2 (WA Documents/Audio dicek dari PATH file
yang mau dihapus, bukan tipe yang dikirim client, supaya `waCurrentType` tidak bisa dipalsukan
lepas dari gate tab JS).

**Known gap yang sengaja dibiarkan**: `DuplicateFinderPlugin.deleteFiles()` TIDAK digating
secara native — Free tier Duplicate Finder itu windowed (scope foto-saja + maks 5 grup pertama,
lihat `DUP_FREE_GROUP_CAP`/`visibleDupGroups()`), bukan all-or-nothing seperti fitur lain, jadi
replikasi native-nya butuh duplikasi seluruh hasil scan duplikat juga — di luar scope sesi ini.
Modder yang widen `dupSelected` lepas dari `visibleDupGroups()` masih bisa hapus duplikat ekstra
di Free — severity lebih rendah dari celah lain (cuma menghapus duplikat asli milik user, tidak
membuka fitur yang seharusnya terkunci total), tapi tetap gap nyata.

### Kebijakan enforcement anti-debug/emulator/root
`Security.runIntegrityChecks()` SELALU mengembalikan nilai apa adanya (reporting only) — hanya
`runIntegrityCheckSoftWarning()` di `app.js` (dipanggil sekali di `init()`, fire-and-forget) yang
memutuskan tindakan, dan itu cuma toast peringatan lembut (bisa di-dismiss), BUKAN blok keras —
dan cuma muncul kalau BUKAN debug build DAN BUKAN flavor `unlocked` (kedua flag dikirim balik
oleh native sendiri, `BuildConfig.DEBUG`/`BuildConfig.IS_UNLOCKED_TEST_BUILD`, supaya tidak
bisa ke-trigger tanpa sengaja saat development). Diverifikasi langsung di device (log native):
`{"debuggerAttached":false,"emulator":false,"rooted":false,"signatureValid":true,
"isDebugBuild":true,"isUnlockedTestBuild":false}` — semua benar untuk device fisik yang dipakai
testing, dan toast tidak muncul karena `isDebugBuild=true` (sesuai desain).

### Yang TERBUKTI, dan yang TIDAK
✅ Terbukti: kedua flavor compile+build+install+launch bersih (tanpa crash), `assembleProdRelease`
berhasil packaging dengan R8+shrinkResources aktif, plugin `Security` terbukti merespons benar
end-to-end (log native di atas), setiap titik panggil delete di `app.js` sudah mengirim `feature`
yang benar (diverifikasi lewat pembacaan kode langsung, cross-check ke tabel Phase 2).

⚠️ Tidak terverifikasi langsung di UI: skenario live "toggle Free↔Pro lalu coba delete" tidak
berhasil di-demonstrasikan lewat tap otomatis (device yang dipakai testing sesi ini punya lag
input yang signifikan — tap terdeteksi terlambat beberapa aksi, layar sempat tertidur di tengah
percobaan — bukan masalah kode, tapi genuinely tidak berhasil direproduksi live). Verifikasi
bergantung pada review kode cermat + bukti tidak langsung (modal Upgrade dengan daftar benefit
yang cocok persis dengan fitur yang di-gate tampil & berfungsi normal). **Rekomendasi**: lakukan
tes manual toggle Free↔Pro + coba hapus di Big File Cleaner/Download Folder saat sempat, untuk
konfirmasi visual yang sesi ini tidak berhasil dapatkan.

⚠️ Ini bukan proteksi sempurna: signature check masih pakai hash keystore DEBUG (lihat TODO
Phase 1), root/emulator detection best-effort (Magisk Hide/Zygisk bisa mengelabui), string
obfuscation cuma speed bump bukan kriptografi, dan tanpa Play Integrity + verifikasi
server-side, modder dengan skill tinggi (root + Frida + waktu) masih bisa membongkar proteksi
ini — tujuannya menaikkan biaya crack di atas "sekadar decompile & flip boolean", bukan membuat
app 100% tidak bisa dibajak.

---

## Phase 1 — Play Store Readiness Checklist

Selesaikan ini sebelum submit ke Play Store:

### Technical
- [ ] Ganti package name jika diperlukan (saat ini `com.smartclean.app`)
- [ ] Buat keystore production & simpan dengan aman (jangan pakai debug keystore)
- [x] Set `minifyEnabled true` + ProGuard rules untuk release build — lihat changelog anti-modding
      di bawah. `assembleProdRelease` sudah terverifikasi berhasil packaging (unsigned, karena belum
      ada release signingConfig — item di atas).
- [ ] **Ganti `EXPECTED_SIGNATURE_SHA256_DEBUG` di `SecurityPlugin.java`** dengan SHA-256 sertifikat
      App Signing Play Console yang SEBENARNYA (Play Console → App integrity → App signing key
      certificate) — nilai saat ini cuma hash keystore debug lokal, placeholder yang HARUS diganti
      sebelum release atau `runIntegrityChecks().signatureValid` akan selalu `false` di build asli.
- [ ] Hapus semua `Log.e` / `Log.d` debug dari plugin Java sebelum release
- [ ] Test di minimal 3 device berbeda (brand berbeda: OPPO, Xiaomi, Samsung)
- [ ] Test di Android 10, 12, 14 (versi minimum, tengah, terbaru)
- [ ] Handle gracefully jika PACKAGE_USAGE_STATS tidak di-grant (jangan crash)
- [ ] Handle gracefully jika MANAGE_EXTERNAL_STORAGE tidak di-grant
- [ ] Pastikan tidak ada ANR > 5 detik di operasi apapun (semua heavy ops sudah di Thread terpisah ✅)

### Assets Play Store
- [ ] Icon app 512x512 PNG (high res)
- [ ] Feature graphic 1024x500 PNG
- [ ] Screenshot phone minimum 2–8 (portrait, resolusi tinggi)
- [ ] Short description (80 karakter)
- [ ] Full description (4000 karakter) — sertakan keyword: pembersih hp, hapus junk, WhatsApp cleaner, dll.
- [ ] Privacy Policy URL (wajib karena app mengakses storage & notifications)
- [ ] Tentukan target age group & content rating

### Play Store Policy Compliance
- [ ] `MANAGE_EXTERNAL_STORAGE` — wajib isi form deklarasi di Play Console (App content → Sensitive app permissions):
  - Core use case: app ini butuh akses filesystem lintas-app untuk scan Temp/Junk/orphan
    app data & cache semua app — kategori terdekat di form Google adalah **"File
    manager"**, karena tidak ada kategori resmi "cleaner/optimizer".
  - Siapkan **video demo** (device nyata, bukan emulator/mockup) yang menunjukkan Scan
    Junk → Clean Now benar-benar menghapus file di storage, untuk dilampirkan ke form.
  - Jelaskan di form kenapa Storage Access Framework / MediaStore **tidak cukup**: fitur
    ini butuh menghapus cache app lain di `Android/data/<pkg>/cache` yang tidak
    ter-index MediaStore dan tidak bisa diakses lewat SAF picker per-file.
  - Review bisa 1–3 minggu dan **bisa ditolak** — siapkan rencana cadangan (lihat opsi
    "kurangi scope" jika ditolak: batasi ke cache app sendiri + WA media via SAF +
    Recently Deleted via MediaStore, semua tanpa perlu izin ini).
- [ ] Review kebijakan `PACKAGE_USAGE_STATS` — wajib isi form deklarasi
- [ ] Review kebijakan `REQUEST_DELETE_PACKAGES` — wajib isi form deklarasi
- [ ] Pastikan tidak ada klaim "speed boost" atau "RAM cleaner" yang misleading di deskripsi
- [ ] Privacy Policy harus mention data apa yang dikumpulkan (untuk AdMob: device info & ad interaction)

---

## Phase 2 — Freemium & In-App Purchase

### Pembagian Fitur Free vs Pro

> Browser Cleaner card dihapus (branch `unlocked-test`): fungsinya sudah 100% tumpang
> tindih dengan "Bersihkan Cache Semua App" (System Cleaner shortcut) — keduanya cuma
> deep-link ke cleaner bawaan OS karena scoped storage memblokir akses langsung ke cache
> browser lain.

#### GRATIS (semua user)
| Fitur | Batasan Free |
|---|---|
| Scan semua kategori junk | Bisa scan, tapi clean dibatasi 1x per hari |
| Storage & RAM stats | Full |
| Battery info | Full |
| WhatsApp Cleaner | Video & Foto saja, filter minimal 3 bulan |
| Duplicate Finder | Foto saja, tampilkan maks. 5 grup |
| Recently Deleted — **scan** | Full (tampilkan ukuran) |
| System Cleaner shortcut | Full |
| Before/After Result Panel | Tidak tersedia |
| **Big File Cleaner** (> 100MB) | Scan full, hapus maks. 1 file/hari |
| **Empty Folder Cleanup** | Full akses — scan & hapus |
| **APK Installer Cleaner** | Scan gratis, hapus Pro |
| **Download Folder Cleanup** (> 90 hari) | Scan full, hapus maks. 1 file/hari |
| **Screen Recording Cleanup** | Scan gratis, hapus Pro |
| **Telegram Cleaner** | Full (sejak v15) — scan media yang bisa diakses (`Telegram/`, `Android/media/…`, `Pictures`/`Movies`/`Download`/`Music` → `Telegram`) + tombol Buka Telegram untuk Clear Cache bawaannya |

#### PRO (setelah purchase)
| Fitur | Keterangan |
|---|---|
| **One-tap Clean** semua kategori | Tanpa batas harian |
| **WhatsApp Cleaner full** | Semua tipe, semua rentang waktu, WA Business |
| **Recently Deleted — Clean** | Hapus permanen, fitur killer vs kompetitor |
| **Duplicate Finder full** | Semua tipe file, semua hasil, auto-select |
| **Camera/Gallery Cleaner** | Full akses |
| **Unused App Cleaner** | Full akses |
| ~~Browser Cache Clean~~ | **Dihapus dari tabel ini** — Android scoped storage (11+) memblokir total akses `Android/data/<pkg lain>/cache`, jadi fitur ini tidak pernah benar-benar bisa menghapus apa pun. Sudah di-delock dari Pro & diganti tombol "Buka Cleaner Bawaan Sistem" di menu Advance (gratis untuk semua user, karena tidak ada kapabilitas Pro nyata yang ditahan). App Cache & Game Cache dihapus total dengan alasan sama — lihat komentar di `FileCleanerPlugin.java`. |
| **Before/After Result Panel** | Visualisasi dampak cleaning |
| **APK Installer Cleaner — hapus** | Scan tetap gratis untuk semua user |
| **Big File Cleaner — hapus tanpa batas 1/hari** | Free dibatasi 1 file/hari (lihat catatan psikologi limit di bawah) |
| **Download Folder Cleanup — hapus tanpa batas 1/hari** | Free dibatasi 1 file/hari |
| **Screen Recording Cleanup — hapus** | Scan tetap gratis untuk semua user |
| **Bebas iklan (AdMob banner dihide)** | Otomatis setelah purchase |

> **Kenapa Big File & Download Folder pakai "1 file/hari" bukan "1x clean/hari":** limit
> per-OPERASI (spt Clean Now/Defrag/Boost) gagal memicu upgrade untuk dua fitur ini karena
> user jarang butuh clean berkali-kali sehari — batasnya tidak pernah terasa. Limit per-FILE
> (pilih 1 file dari hasil scan, cuma bisa hapus 1/hari) justru terasa nyata kalau hasil scan
> menemukan banyak file besar sekaligus (mis. 10 file = 10 hari nunggu vs instant di Pro),
> sambil tetap jujur: user LIHAT semua file yang ditemukan (tidak disembunyikan), cuma
> dibatasi berapa yang bisa dihapus per hari. Diimplementasikan di `initFlatFileCleaner()`
> (`src/js/app.js`) via `cfg.freeMaxSelect` (memaksa single-select di UI) + `cfg.dailyLimitKey`
> (pakai `checkDailyLimit()` yang sama dengan Clean Now/Defrag/Boost).

> Catatan implementasi: Billing asli sudah live sejak 2026-09-21 (`BillingManagerPlugin`).
> Sejak v15 sumber kebenaran Pro di release build adalah native `EntitlementGuard` yang
> **hanya** ditulis oleh Billing (purchase terverifikasi license key + cert Play) —
> `localStorage sc_is_pro` di JS cuma cache tampilan. Daftar benefit di modal Upgrade
> (`upgradeBenefit1..6`) harus ikut diupdate tiap tabel di atas berubah.
>
> **Ditunda (dibahas 2026-10-10):** jadikan "Sisakan 3 Bulan" di WA Cleaner Pro (Free cuma
> 6 bulan). Alasan ditunda: WA Cleaner adalah hook utama Free di Indonesia, app baru rilis
> (prioritas rating/retensi), dan filter bulan saat ini cuma dicek di JS. Kalau konversi
> rendah setelah 2–4 minggu, opsi yang lebih halus: Free boleh scan 3 bulan & lihat totalnya,
> tapi hapus di luar 6 bulan butuh Pro (perlu cek tanggal file di native).

### Implementasi Google Play Billing
- Library: `com.android.billingclient:billing:7.x`
- Tipe produk: **One-time purchase** (`inapp`, bukan `subs`)
- Product ID: `smartclean_pro` (daftarkan di Play Console → Monetize → Products)
- Flow:
  1. App launch → cek purchase via `BillingClient.queryPurchasesAsync()`
  2. Jika ada purchase aktif → set `isPro = true` → unlock semua fitur, hide ads
  3. Jika belum → tampilkan prompt upgrade saat user tap fitur Pro
  4. Acknowledge purchase wajib dalam 3 hari atau Google otomatis refund

```java
// Pseudocode flow cek Pro status
BillingClient billing = BillingClient.newBuilder(context)...build();
billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
    .setProductType(BillingClient.ProductType.INAPP).build(),
    (result, purchases) -> {
        boolean isPro = purchases.stream()
            .anyMatch(p -> p.getProducts().contains("smartclean_pro")
                       && p.getPurchaseState() == Purchase.PurchaseState.PURCHASED);
        // simpan isPro ke SharedPreferences / singleton
    });
```

---

## Phase 3 — Monetisasi: Banner Ads (AdMob)

### Apakah Perlu Banner Ads?

**Ya, dengan syarat:**
- Hanya tampil untuk user **free**
- Posisi: fixed di paling bawah layar, **di bawah bottom navbar** (bukan di atas, tidak mengganggu UI)
- Size: **Adaptive Banner** (bukan fixed 320x50) — lebih rapi di berbagai ukuran layar
- Hilang otomatis setelah user upgrade ke Pro

Banner kecil di bawah navbar adalah standar industri yang user sudah terima dengan wajar — tidak agresif seperti interstitial/fullscreen ads yang merusak UX.

### Siapa yang Pasang Iklan?

**Jawabannya: Google AdMob** — developer tidak perlu cari advertiser sendiri.

Cara kerjanya:
1. Developer daftar di [admob.google.com](https://admob.google.com) (gratis)
2. Daftarkan app SmartClean → dapat **App ID**
3. Buat Ad Unit → dapat **Ad Unit ID**
4. Google secara otomatis mengirim iklan yang relevan ke app (dari Google Ads network)
5. Revenue masuk ke akun AdMob developer setiap bulan (via transfer bank)

Developer tidak perlu hubungi pengiklan. Google yang handle seluruh supply iklan.

### Estimasi Revenue AdMob (Indonesia)
- eCPM Indonesia: **$0.20 – $0.80** per 1000 impresi
- Jika DAU 10.000 free user, tiap user buka app 3x/hari = 30.000 impresi/hari
- Estimasi: 30.000 × $0.50 / 1000 = **$15/hari → ~$450/bulan**
- Naik signifikan seiring growth DAU

### Implementasi AdMob di Capacitor

**Yang dipakai: native langsung di `MainActivity.java`** (bukan `@capacitor-community/admob`) —
`play-services-ads` + `user-messaging-platform`, `AdView` dibuat di kode dan ditambahkan ke
`CoordinatorLayout` milik `bridge_layout_main.xml`. Detail & jebakannya: changelog v16–17 di atas.

```
App launch (MainActivity.onCreate → setupAds)
  └─ EntitlementGuard.isPro()?
       ├─ Pro  → AdView GONE, tidak ada consent / request iklan
       └─ Free → UMP requestConsentInfoUpdate → form kalau EEA/UK/CH
                  └─ canRequestAds() → MobileAds.initialize → loadAd (sekali; retry di onResume)
```

### Yang Perlu Diperhatikan
- Wajib daftarkan app di AdMob **sebelum** submit ke Play Store (App ID harus sudah ada di manifest)
- Gunakan **test Ad Unit ID** selama development (`ca-app-pub-3940256099942544/6300978111`) — jangan klik iklan real selama testing atau akun AdMob bisa di-suspend
- Privacy Policy harus mention penggunaan AdMob dan data yang dikumpulkan (device info, ad interaction)
- GDPR/consent form tidak wajib untuk pasar Indonesia, tapi wajib jika target pasar Eropa — sudah diimplementasi via Google UMP (v16+)

---

## Phase 4 — Strategi Play Store (ASO)

### Positioning
**Tagline:** *"Pembersih HP yang Jujur — Angka Nyata, Bukan Rekayasa"*

Diferensiasi utama vs CleanMaster/CCleaner:
- Tidak ada angka cache yang dilebih-lebihkan (pakai `StorageStatsManager` — API resmi Android)
- Tidak ada iklan fullscreen / interstitial yang mengganggu
- WhatsApp Cleaner yang proper (support WA Business, scoped storage Android 11+)
- Recently Deleted — fitur yang tidak ada di kompetitor utama
- Dibuat oleh developer Indonesia, mengerti kebutuhan user lokal

### Target Keyword
Keywords utama yang kompetitornya lemah:
- `hapus foto duplikat android`
- `whatsapp cleaner indonesia`
- `bersihkan recently deleted`
- `pembersih hp tanpa iklan`
- `hapus cache semua aplikasi`

### Launch Strategy
1. Harga Pro: **Rp 49.999** one-time purchase (lihat Phase 5)
2. Target review minimum **50 review bintang 4–5** sebelum scale marketing
3. Minta review di dalam app setelah user berhasil clean pertama kali (sweet spot)
4. Share di komunitas: grup Facebook "Tips Android Indonesia", forum Kaskus, Reddit r/indonesia

---

## Phase 5 — Pricing

| Tier | Harga | Keterangan |
|---|---|---|
| **Free** | Rp 0 | Fitur terbatas + AdMob banner |
| **Pro** | Rp 49.999 | One-time purchase, selamanya — product ID `smartclean_pro` |

**Update 2026-09-21:** harga final yang sudah live di kode (`index.html`, `app.js` — `upgradePrice`/`upgradeBuyLabel`) adalah **Rp 49.999**, bukan Rp 39.000/Rp 19.000 seperti draft awal di bawah ini — draft lama tidak pernah dieksekusi. Tidak ada tier Early Bird terpisah yang diimplementasikan. Product ID Billing (`smartclean_pro`, lihat `BillingManagerPlugin`) sudah dibuat di Play Console dengan harga Rp 49.999 ini.

**Mengapa Rp 49.999 (bukan Rp 39.000 seperti draft awal):**
- Masih charm-pricing di bawah psychological barrier Rp 50.000
- One-time, jadi selisih ~10rb ke opsi lebih murah kecil dampaknya ke keputusan beli tapi ~25% lebih banyak revenue per transaksi
- Tetap jauh lebih murah dari CCleaner lifetime (Rp ~180.000)
- One-time = nilai jual besar di era subscription fatigue

---

## Phase 6 — Fitur Tambahan (Backlog)

Prinsip pemilihan fitur baru setelah insiden App/Browser/Game Cache: **hanya fitur yang
beroperasi di shared/user storage** (DCIM, Download, Movies, Pictures, Documents, atau
folder publik milik app lain seperti Telegram) yang boleh diklaim "bisa dibersihkan" —
apa pun di `Android/data/<pkg lain>/...` tidak bisa diakses SmartClean sama sekali,
berapa pun izin yang di-grant (lihat komentar di `FileCleanerPlugin.java`).

Kandidat, urutan prioritas:

1. **Big Files Finder** (★ rekomendasi utama) — scan file besar (>100MB) di
   DCIM/Download/Movies/Documents, sort by size, user pilih mana yang mau dihapus.
   Dampak besar (1 video 500MB > ratusan file cache kecil), teknis paling simpel (tidak
   perlu whitelist ekstensi), fully accessible tanpa hambatan scoped storage. Tidak
   overlap dengan fitur yang sudah ada.
2. **APK Installer Cleaner** — file `.apk` nyasar di folder Download setelah
   install/sideload manual. Selalu jadi junk begitu instalasi selesai, aman dihapus.
3. **Empty Folder Cleanup** — folder kosong sisa app yang sudah di-uninstall atau file
   yang sudah dipindah/dihapus manual. Size kecil tapi murah diimplementasi — bisa pakai
   ulang `getFolderSize()`/`deleteRecursiveDir()` yang sudah ada.
4. **Download Folder — file lama tak tersentuh** (mis. >90 hari, belum masuk kategori
   lain) — mirip pola WhatsApp Cleaner tapi generik untuk semua file di Download, dengan
   pilihan rentang waktu.
5. **Extend WA Cleaner ke app chat lain** (Telegram, dll) — Telegram sengaja simpan
   media di folder publik (`Telegram/Telegram Images`, `Telegram Video`, dst) supaya
   file manager bisa akses, pola persis WhatsApp — tinggal tambah entry mirip `WA_APPS`.
6. **Screen Recording Cleanup** — video rekaman layar biasanya besar & jarang ditonton
   ulang, menumpuk di `Movies`/`DCIM`.

---

## Phase 7 — Growth: Program Referral via WhatsApp Share

Mekanisme yang diminta: user share link Play Store app ke nomor WA → terkirim → WA
mengirim signal `RESULT_OK` ke SmartClean → counter +1 → di 10x sukses, user dapat
pilihan buka 1 fitur Pro selama 60 hari. Guard: cooldown timer + limit harian + tidak
boleh kirim ke nomor yang sama berulang.

### ⚠️ Catatan teknis penting — cek dulu sebelum implementasi
`startActivityForResult` ke WhatsApp **tidak reliably mengembalikan `RESULT_OK` saat
pesan benar-benar terkirim**. WhatsApp tidak memanggil `setResult(RESULT_OK)` sebelum
activity share/chat-nya `finish()` — default Android kalau activity finish tanpa
`setResult()` eksplisit adalah `RESULT_CANCELED`, bukan `RESULT_OK`. Ini kendala umum
yang bikin banyak app dengan pola "referral via share" serupa gagal total di produksi.
Ini harus dicek/dites ulang di awal sesi berikutnya sebelum bangun fitur di atasnya —
jangan asumsikan `RESULT_OK` = pesan terkirim.

Opsi realistis (pilih salah satu saat implementasi):
- **(a) Heuristik "kembali dari WhatsApp"** — anggap "share dihitung" kalau user
  kembali ke SmartClean dari WhatsApp setelah minimal beberapa detik (bukan langsung
  back instan) — best-effort, bukan bukti pesan terkirim, tapi cukup jujur untuk
  dijelaskan ke user sebagai "berbagi", bukan "terkirim ke X orang".
- **(b) Play Install Referrer API** — cara standar industri untuk referral yang bisa
  dibuktikan: tiap user dapat link unik, install baru dari link itu terbaca oleh
  `com.android.installreferrer` di sisi user baru, lalu dikreditkan ke referrer. Lebih
  akurat tapi butuh infrastruktur (server/Firebase) untuk mencocokkan siapa mereferensi
  siapa — bukan solusi tanpa backend.
- **(c) Trust-based sederhana** — hitung "percobaan share" (intent WA berhasil dibuka),
  bukan "bukti terkirim/diinstall". Paling simpel, selaras dengan guard cooldown+limit
  yang sudah diminta (guard itu baru berguna kalau memang basisnya trust-based, karena
  opsi (b) sudah punya proteksi anti-abuse dari sisi install-nya sendiri).

Guard anti-abuse (berlaku untuk opsi manapun yang dipilih):
- Cooldown timer antar-share (mis. 30–60 detik) supaya tidak spam tap berulang.
- Limit harian jumlah share yang dihitung (mis. maks 3–5/hari) supaya 10x tidak
  dicapai dalam sehari dengan spam ke banyak nomor sekaligus.
- Simpan nomor yang sudah pernah dikirimi (hash, bukan plaintext) supaya submit ke
  nomor yang sama tidak dihitung dua kali.

---

## Phase 8 — Anti-Tamper / App Guard (R8 + Verifikasi Purchase)

**Fase terakhir sebelum submit ke Play Store**, sesuai arahan: pastikan APK/AAB tidak
bisa dimodifikasi jadi `.apk.mod` yang membuka fitur Paid tanpa bayar.

### ⚠️ Temuan penting: R8 saja TIDAK menutup celah utama
R8/ProGuard (sudah jadi checklist item di Phase 1) hanya memproses bytecode Java/Kotlin
— **tidak menyentuh bundle web** (`src/js/app.js`, `src/index.html`, `src/css/style.css`)
yang di-ship Capacitor sebagai file **plaintext, tidak diminify, tidak diobfuscate** di
dalam APK (`android/app/src/main/assets/public/`). Saat ini seluruh logic pengecekan
Pro (`isPro`, `checkDailyLimit()`, `requirePro()`, cache key `sc_is_pro` di
`localStorage`) hidup di JS itu. Artinya siapa pun bisa: unzip APK → edit `app.js` di
text editor (mis. paksa `isPro = true` atau `function checkDailyLimit(){return true}`)
→ re-zip → re-sign pakai key sendiri → jadi APK modded yang buka semua fitur Pro. R8
sama sekali tidak melindungi jalur ini karena R8 tidak pernah menyentuh file JS.

> **Status v15 (2026-10-10):** poin 1, 2 (untuk aksi hapus), dan 3 ✅ selesai & terverifikasi
> di build Play — lihat changelog v15. Poin 4 (Play Integrity API) belum; sebagai gantinya
> Play Console **Automatic protection + Installer check** sudah diaktifkan.

Prioritas perbaikan (urutan dampak, bukan urutan Phase 1's checklist):
1. **Verifikasi purchase signature** — `BillingClient` mengembalikan `purchaseToken` +
   `signature` + `originalJson` per purchase, tapi tidak otomatis memvalidasinya.
   Implementasikan `Security.verifyPurchase()` (RSA-SHA1 terhadap public key Base64 dari
   Play Console → App integrity/Monetization setup) di sisi **native Java**
   (`BillingManagerPlugin.java`), bukan di JS — supaya hasil `isPro` yang dikirim ke JS
   sudah tervalidasi, dan JS tidak pernah jadi satu-satunya sumber kebenaran.
2. **Pindahkan gating logic sensitif ke native** — minimal, native plugin yang
   validasi purchase harus jadi satu-satunya pintu untuk unlock fitur yang benar-benar
   berat (mis. Clean Now tanpa limit) — jangan biarkan JS bisa "memutuskan sendiri" isPro
   tanpa tanya native setiap kali.
3. **Runtime signature check** — di `MainActivity` atau plugin, baca signing
   certificate sendiri (`PackageManager.GET_SIGNING_CERTIFICATES` di API 28+) dan
   bandingkan hash-nya ke hash yang di-hardcode saat build. APK yang di-mod otomatis
   re-signed pakai key lain (attacker tidak punya private key asli) → hash tidak cocok →
   app bisa menolak jalan / diam-diam tetap Free-tier.
4. **Play Integrity API** (pengganti SafetyNet, direkomendasikan Google) — deteksi resmi
   "APK sudah dimodifikasi" / "bukan device asli" / "bukan instalasi dari Play Store".
   Ini pendekatan paling modern & didukung Google, layak jadi lapisan utama, bukan cuma
   pelengkap.
5. **R8 + ProGuard rules** (sudah ada di checklist Phase 1) — tetap perlu, mempersulit
   reverse-engineering native code (termasuk hasil implementasi poin 1–3 di atas), tapi
   posisinya sebagai lapisan tambahan, bukan proteksi utama.

---

## Catatan Prioritas Pengerjaan (assessment 2026-09-05, Play Console akun sudah aktif)

Status jujur: fondasi (Free/Pro rules, 6 fitur baru, i18n, native security gate) sudah solid
dan mostly selesai. Tapi sisanya **bukan cuma "tinggal isi key/ID"** — ada 3 kategori
pekerjaan yang beda sifatnya, jangan disamaratakan:

### Kategori 1 — Beneran cuma isi key/config
- ✅ Signature hash asli → `SecurityPlugin.java` (`OBF_EXPECTED_SIGNATURE_SHA256_DEBUG`, dicek ulang 2026-10-10)
- ✅ Base64 license key asli → `SecurityPlugin.java` (`OBF_LICENSE_PUBLIC_KEY`, diisi 2026-10-10)
- ✅ Product ID billing asli (`smartclean_pro`)

### Kategori 2 — Kerja kode nyata, BUKAN sekadar config, walau key sudah ada
- **AdMob masih placeholder `<div>` doang** — belum ada SDK/kode serving iklan sama sekali
  (`#adBannerSlot`, lihat changelog i18n/Free-Pro di atas). Dapat Ad Unit ID tidak otomatis
  bikin iklan muncul; integrasi SDK-nya sendiri belum dikerjakan (sengaja, sesuai pilihan
  waktu itu: placeholder posisi dulu).
- **Google Play Billing belum di-wire di branch ini** — `purchasePro()` masih cuma flip flag
  lokal. Port `BillingManagerPlugin` dari `master` itu kerjaan yang jelas/terbatas, tapi tetap
  kerjaan, plus perlu testing pembelian sungguhan (akun license tester, alur purchase/refund/
  restore) yang makan waktu nyata, bukan sesuatu yang bisa langsung jadi rilis pertama.
- **Belum ada release signingConfig** — `build.gradle` cuma punya `signingConfigs.debug`.
- Debug `Log.e`/`Log.d` masih ada di semua native plugin — sebaiknya dibersihkan sebelum rilis
  (beberapa nge-log path file/hasil scan yang tidak seharusnya nongol di logcat produksi).

### Kategori 3 — Bukan kode, tapi tetap blocking, sebagian ada risiko nyata
- **Belum ada testing multi-device.** Seluruh sesi ini cuma diverifikasi di SATU device
  (OPPO/Realme) — dan di device itu SAJA sudah ketemu kejutan spesifik OEM (nama folder
  recycle bin custom, process retention agresif yang bikin input lag). Xiaomi/MIUI dan
  Samsung/OneUI dikenal berperilaku beda persis di area API yang paling diandalkan app ini
  (storage, notification listener, background process) — ini risiko nyata, bukan formalitas.
- **Penanganan penolakan izin belum diuji** — belum sengaja dites apa yang terjadi kalau user
  menolak `MANAGE_EXTERNAL_STORAGE` atau Usage Access.
- **Review `MANAGE_EXTERNAL_STORAGE` beresiko nyata ditolak** — butuh video demo + justifikasi
  tertulis, sudah ada rencana cadangan "kurangi scope" di checklist Phase 1 kalau ditolak.
- **Halaman Privacy Policy yang di-hosting (GitHub Pages) masih versi lama** — teks di dalam
  app sudah dikoreksi (klaim izin Kamera yang salah + jadi bilingual) sesi ini, tapi versi
  eksternal yang di-link tombol "baca versi lengkap di web" belum diupdate menyusul.
- Aset Play Store (icon, screenshot, deskripsi, content rating) — belum dikerjakan sama sekali,
  murni kerja kreatif/bisnis yang tidak bisa dikerjakan dari kode.

### Urutan disarankan
```
[Sekarang, kamu]      → Play Console: buat app listing, App Signing/keystore rilis,
                          product ID Billing, akun AdMob (jika mau iklan asli),
                          update halaman Privacy Policy yang di-hosting
[Paralel, saya]        → Bersihkan debug logs; siap port BillingManagerPlugin begitu
                          product ID ada; siap wiring AdMob SDK begitu App ID ada
[Setelah key siap]     → Port Billing + testing pembelian sungguhan; integrasi AdMob SDK;
                          ganti signature hash placeholder
[Sebelum submit]       → Testing multi-device (min. OPPO/Xiaomi/Samsung, Android 10/12/14),
                          uji graceful degradation saat izin ditolak
[Terakhir]             → Aset Play Store, form deklarasi sensitive permissions
                          (MANAGE_EXTERNAL_STORAGE + video demo, PACKAGE_USAGE_STATS,
                          REQUEST_DELETE_PACKAGES), content rating, submit
```
