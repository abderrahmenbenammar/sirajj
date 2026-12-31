package com.example.app.update;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SirajUpdate")
public class SirajUpdatePlugin extends Plugin {
    private static final String PREFS_NAME = "siraj_update_prefs";
    private static final String KEY_APK_VERSION_CODE = "downloaded_apk_version_code";
    private static final String KEY_APK_VERSION_NAME = "downloaded_apk_version_name";
    private static final String UPDATE_DIR_NAME = "updates";
    private static final String UPDATE_APK_NAME = "siraj-update.apk";
    private static final String UPDATE_PART_NAME = "siraj-update.apk.part";
    private static final long MIN_APK_BYTES = 100L * 1024L;
    private static final int MAX_REDIRECTS = 5;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean isDownloading = new AtomicBoolean(false);
    private volatile boolean cancelRequested = false;
    private volatile boolean awaitingInstallPermission = false;

    @Override
    public void load() {
        super.load();
        Context ctx = getContext();
        if (ctx == null) return;
        try {
            long localCode = getLocalVersionCode(ctx);
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long savedCode = prefs.getLong(KEY_APK_VERSION_CODE, 0L);
            if (savedCode > 0L && localCode >= savedCode) {
                clearCachedApk(ctx);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (!awaitingInstallPermission) return;
        awaitingInstallPermission = false;
        Context ctx = getContext();
        if (ctx == null) return;
        boolean granted = canInstallPackages(ctx);
        boolean hasApk = hasValidCachedApk(ctx);
        long apkVersionCode = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getLong(KEY_APK_VERSION_CODE, 0L);
        JSObject data = new JSObject();
        data.put("granted", granted);
        data.put("hasDownloadedApk", hasApk);
        data.put("downloadedVersionCode", hasApk ? apkVersionCode : 0L);
        safeNotify("installPermissionResult", data);
    }

    @Override
    protected void handleOnDestroy() {
        cancelRequested = true;
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            PackageInfo info = getPackageInfoCompat(ctx.getPackageManager(), ctx.getPackageName());
            long localCode = getLongVersionCodeCompat(info);
            String versionName = info.versionName != null ? info.versionName : "0.0";
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long savedCode = prefs.getLong(KEY_APK_VERSION_CODE, 0L);
            String savedName = prefs.getString(KEY_APK_VERSION_NAME, "");
            boolean hasApk = savedCode > localCode && hasValidCachedApk(ctx);
            if (!hasApk && savedCode > 0L && localCode >= savedCode) {
                clearCachedApk(ctx);
            }

            JSObject res = new JSObject();
            res.put("packageName", ctx.getPackageName());
            res.put("versionCode", localCode);
            res.put("versionName", versionName);
            res.put("canRequestPackageInstalls", canInstallPackages(ctx));
            res.put("isDownloading", isDownloading.get());
            res.put("hasDownloadedApk", hasApk);
            res.put("downloadedVersionCode", hasApk ? savedCode : 0L);
            res.put("downloadedVersionName", hasApk ? savedName : "");
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not read app version info", e);
        }
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        if (canInstallPackages(ctx)) {
            JSObject res = new JSObject();
            res.put("opened", false);
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                awaitingInstallPermission = true;
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                Activity act = getActivity();
                if (act != null && !act.isFinishing() && !act.isDestroyed()) {
                    act.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                }
                JSObject res = new JSObject();
                res.put("opened", true);
                res.put("granted", false);
                call.resolve(res);
            } else {
                JSObject res = new JSObject();
                res.put("opened", false);
                res.put("granted", true);
                call.resolve(res);
            }
        } catch (Exception e) {
            awaitingInstallPermission = false;
            call.reject("Failed to open install permission settings", e);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelRequested = true;
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearDownloadedUpdate(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            clearCachedApk(ctx);
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void installPendingApk(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        File apkFile = getApkFile(ctx);
        if (!apkFile.exists() || apkFile.length() < MIN_APK_BYTES) {
            clearCachedApk(ctx);
            call.reject("No downloaded update found", "APK_MISSING");
            return;
        }
        if (!canInstallPackages(ctx)) {
            JSObject res = new JSObject();
            res.put("status", "needs_permission");
            call.resolve(res);
            return;
        }
        try {
            long localCode = getLocalVersionCode(ctx);
            PackageInfo archive = getPackageArchiveInfoCompat(ctx.getPackageManager(), apkFile.getAbsolutePath());
            if (archive == null || !ctx.getPackageName().equals(archive.packageName)) {
                clearCachedApk(ctx);
                call.reject("Downloaded APK package mismatch", "INVALID_APK");
                return;
            }
            long archiveCode = getLongVersionCodeCompat(archive);
            if (archiveCode <= localCode) {
                clearCachedApk(ctx);
                call.reject("Downloaded APK is not newer than installed app", "OUTDATED_APK");
                return;
            }
            launchInstaller(ctx, apkFile);
            JSObject res = new JSObject();
            res.put("status", "installing");
            res.put("versionCode", archiveCode);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to launch package installer", "INSTALL_FAILED", e);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        final String rawUrl = call.getString("url", "");
        final int expectedVersionCode = call.getInt("versionCode", 0);
        final String expectedVersionName = call.getString("versionName", "");
        final String expectedSha256 = call.getString("sha256", "").trim().toLowerCase(Locale.US);
        final long expectedSizeBytes = call.getData().optLong("sizeBytes", 0L);

        if (rawUrl == null || !rawUrl.startsWith("https://")) {
            call.reject("Update URL must use HTTPS", "INVALID_URL");
            return;
        }
        if (!isDownloading.compareAndSet(false, true)) {
            call.reject("A download is already in progress", "DOWNLOAD_IN_PROGRESS");
            return;
        }
        cancelRequested = false;

        executor.execute(() -> {
            File dir = getUpdatesDir(ctx);
            File partFile = new File(dir, UPDATE_PART_NAME);
            File apkFile = getApkFile(ctx);
            HttpURLConnection conn = null;

            try {
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("Could not create updates cache directory");
                }
                long localCode = getLocalVersionCode(ctx);
                String localName = getLocalVersionName(ctx);

                if (expectedVersionCode > localCode && apkFile.exists() && apkFile.length() >= MIN_APK_BYTES) {
                    boolean reused = false;
                    try {
                        boolean hashOk = expectedSha256.isEmpty() || expectedSha256.equals(computeSha256(apkFile));
                        PackageInfo existingArch = getPackageArchiveInfoCompat(ctx.getPackageManager(), apkFile.getAbsolutePath());
                        if (hashOk && existingArch != null
                            && ctx.getPackageName().equals(existingArch.packageName)
                            && getLongVersionCodeCompat(existingArch) >= expectedVersionCode) {
                            reused = true;
                        }
                    } catch (Exception ignored) {
                    }
                    if (reused) {
                        emitProgress(100, apkFile.length(), apkFile.length(), "verifying");
                        if (!canInstallPackages(ctx)) {
                            JSObject res = new JSObject();
                            res.put("status", "needs_permission");
                            res.put("versionCode", expectedVersionCode);
                            res.put("sizeBytes", apkFile.length());
                            call.resolve(res);
                            return;
                        }
                        launchInstaller(ctx, apkFile);
                        JSObject res = new JSObject();
                        res.put("status", "installing");
                        res.put("versionCode", expectedVersionCode);
                        res.put("sizeBytes", apkFile.length());
                        call.resolve(res);
                        return;
                    }
                }

                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }

                String currentUrl = rawUrl;
                int statusCode = -1;
                for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                    if (!currentUrl.startsWith("https://")) {
                        throw new SecurityException("Blocked non-HTTPS redirect");
                    }
                    URL u = new URL(currentUrl);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setUseCaches(false);
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    conn.setRequestProperty("User-Agent", "SirajAndroidUpdater/" + localName);
                    conn.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*");
                    statusCode = conn.getResponseCode();

                    if (statusCode == HttpURLConnection.HTTP_MOVED_PERM
                        || statusCode == HttpURLConnection.HTTP_MOVED_TEMP
                        || statusCode == HttpURLConnection.HTTP_SEE_OTHER
                        || statusCode == 307
                        || statusCode == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            throw new IllegalStateException("Redirect missing Location header");
                        }
                        currentUrl = new URL(u, location).toString();
                        continue;
                    }
                    break;
                }

                if (conn == null || statusCode != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("HTTP error " + statusCode);
                }

                long headerBytes = conn.getContentLengthLong();
                long totalBytes = headerBytes > 0 ? headerBytes : (expectedSizeBytes > 0 ? expectedSizeBytes : 0L);
                emitProgress(0, 0L, totalBytes, "downloading");

                long downloaded = 0L;
                int lastPercent = 0;
                long lastEmitMs = System.currentTimeMillis();
                byte[] buffer = new byte[32768];
                MessageDigest digest = expectedSha256.isEmpty() ? null : MessageDigest.getInstance("SHA-256");

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile)) {
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        if (cancelRequested || Thread.currentThread().isInterrupted()) {
                            out.flush();
                            //noinspection ResultOfMethodCallIgnored
                            partFile.delete();
                            JSObject cancelledRes = new JSObject();
                            cancelledRes.put("status", "cancelled");
                            call.resolve(cancelledRes);
                            return;
                        }
                        out.write(buffer, 0, n);
                        if (digest != null) {
                            digest.update(buffer, 0, n);
                        }
                        downloaded += n;

                        long now = System.currentTimeMillis();
                        int percent = totalBytes > 0 ? (int) Math.min(99L, (downloaded * 100L) / totalBytes) : -1;
                        if (percent != lastPercent || (now - lastEmitMs) >= 120L) {
                            lastPercent = percent;
                            lastEmitMs = now;
                            emitProgress(percent, downloaded, totalBytes, "downloading");
                        }
                    }
                    out.flush();
                }

                emitProgress(100, downloaded, Math.max(totalBytes, downloaded), "verifying");

                if (partFile.length() < MIN_APK_BYTES || !hasZipMagic(partFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    throw new IllegalStateException("Downloaded file is not a valid APK");
                }

                if (digest != null) {
                    String actualHash = bytesToHex(digest.digest());
                    if (!expectedSha256.equals(actualHash)) {
                        //noinspection ResultOfMethodCallIgnored
                        partFile.delete();
                        throw new SecurityException("APK SHA-256 mismatch");
                    }
                }

                PackageInfo archive = getPackageArchiveInfoCompat(ctx.getPackageManager(), partFile.getAbsolutePath());
                if (archive == null || !ctx.getPackageName().equals(archive.packageName)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    throw new IllegalStateException("APK package name does not match installed app");
                }
                long archiveCode = getLongVersionCodeCompat(archive);
                if (archiveCode <= localCode || (expectedVersionCode > 0 && archiveCode < expectedVersionCode)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    throw new IllegalStateException("Downloaded APK version is older than expected");
                }

                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                if (!partFile.renameTo(apkFile)) {
                    throw new IllegalStateException("Could not finalize downloaded APK file");
                }

                String savedName = (expectedVersionName != null && !expectedVersionName.isEmpty())
                    ? expectedVersionName
                    : (archive.versionName != null ? archive.versionName : "");
                ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putLong(KEY_APK_VERSION_CODE, archiveCode)
                    .putString(KEY_APK_VERSION_NAME, savedName)
                    .apply();

                emitProgress(100, apkFile.length(), apkFile.length(), "verifying");

                if (!canInstallPackages(ctx)) {
                    JSObject res = new JSObject();
                    res.put("status", "needs_permission");
                    res.put("versionCode", archiveCode);
                    res.put("sizeBytes", apkFile.length());
                    call.resolve(res);
                    return;
                }

                launchInstaller(ctx, apkFile);
                JSObject res = new JSObject();
                res.put("status", "installing");
                res.put("versionCode", archiveCode);
                res.put("sizeBytes", apkFile.length());
                call.resolve(res);
            } catch (Exception e) {
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                call.reject(e.getMessage() != null ? e.getMessage() : "Update download failed", "DOWNLOAD_FAILED", e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                isDownloading.set(false);
            }
        });
    }

    private void emitProgress(int percent, long downloadedBytes, long totalBytes, String stage) {
        JSObject prog = new JSObject();
        prog.put("percent", percent);
        prog.put("downloadedBytes", downloadedBytes);
        prog.put("totalBytes", totalBytes);
        prog.put("stage", stage);
        safeNotify("downloadProgress", prog);
    }

    private void launchInstaller(Context ctx, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Activity act = getActivity();
        if (act != null && !act.isFinishing() && !act.isDestroyed()) {
            act.startActivity(intent);
        } else {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
    }

    private boolean canInstallPackages(Context ctx) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ctx.getPackageManager().canRequestPackageInstalls();
    }

    private File getUpdatesDir(Context ctx) {
        return new File(ctx.getCacheDir(), UPDATE_DIR_NAME);
    }

    private File getApkFile(Context ctx) {
        return new File(getUpdatesDir(ctx), UPDATE_APK_NAME);
    }

    private boolean hasValidCachedApk(Context ctx) {
        File f = getApkFile(ctx);
        return f.exists() && f.length() >= MIN_APK_BYTES;
    }

    private void clearCachedApk(Context ctx) {
        File dir = getUpdatesDir(ctx);
        File apk = new File(dir, UPDATE_APK_NAME);
        File part = new File(dir, UPDATE_PART_NAME);
        if (apk.exists()) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
        }
        if (part.exists()) {
            //noinspection ResultOfMethodCallIgnored
            part.delete();
        }
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply();
    }

    private long getLocalVersionCode(Context ctx) throws PackageManager.NameNotFoundException {
        return getLongVersionCodeCompat(getPackageInfoCompat(ctx.getPackageManager(), ctx.getPackageName()));
    }

    private String getLocalVersionName(Context ctx) {
        try {
            PackageInfo info = getPackageInfoCompat(ctx.getPackageManager(), ctx.getPackageName());
            return info.versionName != null ? info.versionName : "0.0";
        } catch (Exception e) {
            return "0.0";
        }
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo getPackageInfoCompat(PackageManager pm, String packageName)
        throws PackageManager.NameNotFoundException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageInfo(packageName, 0);
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo getPackageArchiveInfoCompat(PackageManager pm, String archivePath) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageArchiveInfo(archivePath, PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageArchiveInfo(archivePath, 0);
    }

    @SuppressWarnings("deprecation")
    private static long getLongVersionCodeCompat(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.getLongVersionCode();
        }
        return info.versionCode;
    }

    private static boolean hasZipMagic(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            int b0 = fis.read();
            int b1 = fis.read();
            return b0 == 0x50 && b1 == 0x4B;
        } catch (Exception e) {
            return false;
        }
    }

    private static String computeSha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[32768];
        try (FileInputStream fis = new FileInputStream(file)) {
            int n;
            while ((n = fis.read(buf)) != -1) {
                digest.update(buf, 0, n);
            }
        }
        return bytesToHex(digest.digest());
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private void safeNotify(String eventName, JSObject data) {
        try {
            if (getBridge() != null) {
                notifyListeners(eventName, data);
            }
        } catch (Exception ignored) {
        }
    }
}
