import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface AppVersionPayload {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256?: string;
  sizeBytes?: number;
  forceUpdate?: boolean;
  minSupportedVersionCode?: number;
  changelogAr?: string[];
  changelogEn?: string[];
  publishedAt?: string;
}

export interface NativeAppInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
  canRequestPackageInstalls: boolean;
  isDownloading: boolean;
  hasDownloadedApk: boolean;
  downloadedVersionCode: number;
  downloadedVersionName: string;
}

export interface DownloadProgressEvent {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  stage?: "downloading" | "verifying";
}

export interface InstallPermissionResultEvent {
  granted: boolean;
  hasDownloadedApk: boolean;
  downloadedVersionCode: number;
}

export interface DownloadAndInstallResult {
  status: "installing" | "needs_permission" | "cancelled";
  versionCode?: number;
  sizeBytes?: number;
}

export interface SirajUpdatePluginContract {
  getAppInfo(): Promise<NativeAppInfo>;
  openInstallPermissionSettings(): Promise<{ opened: boolean; granted: boolean }>;
  cancelDownload(): Promise<{ ok: boolean }>;
  clearDownloadedUpdate(): Promise<{ ok: boolean }>;
  installPendingApk(): Promise<{ status: "installing" | "needs_permission"; versionCode?: number }>;
  downloadAndInstall(options: {
    url: string;
    versionCode: number;
    versionName?: string;
    sha256?: string;
    sizeBytes?: number;
  }): Promise<DownloadAndInstallResult>;
  addListener(
    eventName: "downloadProgress",
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "installPermissionResult",
    listenerFunc: (event: InstallPermissionResultEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export const SirajUpdate = registerPlugin<SirajUpdatePluginContract>("SirajUpdate");

export function isAndroidNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function hasNativeUpdaterPlugin(): boolean {
  try {
    return isAndroidNativeApp() && Capacitor.isPluginAvailable("SirajUpdate");
  } catch {
    return false;
  }
}
