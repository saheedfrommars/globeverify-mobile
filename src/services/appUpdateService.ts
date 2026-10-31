import { Platform, Linking } from 'react-native';
import Constants from 'expo-constants';
import apiClient from '../api/client';

export interface AppUpdateInfo {
  updateAvailable: boolean;
  forceUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  minimumVersion: string;
  title: string;
  message: string;
  releaseNotes: string[];
  storeUrl: string;
  apkUrl?: string;
}

/**
 * Robust semantic version comparator
 * Returns:
 *   1 if v1 > v2
 *  -1 if v1 < v2
 *   0 if v1 === v2
 */
export function compareVersions(v1: string, v2: string): number {
  if (!v1 || !v2) return 0;
  const clean1 = String(v1).trim().replace(/^[vV]/, '');
  const clean2 = String(v2).trim().replace(/^[vV]/, '');

  const parts1 = clean1.split('.').map((n) => parseInt(n, 10) || 0);
  const parts2 = clean2.split('.').map((n) => parseInt(n, 10) || 0);

  const maxLen = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < maxLen; i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}

/**
 * Returns the current installed version of the app from expo config
 */
export function getCurrentAppVersion(): string {
  return Constants.expoConfig?.version || '1.0.0';
}

/**
 * Queries backend to check whether an app update is available
 */
export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  const currentVersion = getCurrentAppVersion();
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';

  const defaultResult: AppUpdateInfo = {
    updateAvailable: false,
    forceUpdate: false,
    currentVersion,
    latestVersion: currentVersion,
    minimumVersion: currentVersion,
    title: 'GlobeVerify is Up to Date',
    message: `You are running the latest version (${currentVersion}).`,
    releaseNotes: [],
    storeUrl:
      platform === 'ios'
        ? 'https://apps.apple.com/app/globeverify/id6742398711'
        : 'https://play.google.com/store/apps/details?id=com.globeverify.app',
  };

  try {
    const response = await apiClient.get('/app/check', {
      params: { platform, version: currentVersion },
      timeout: 8000,
    });

    const data = response?.data;
    if (!data || typeof data !== 'object') {
      return defaultResult;
    }

    const latest = data.latestVersion || currentVersion;
    const min = data.minimumVersion || currentVersion;

    const hasNewer = compareVersions(latest, currentVersion) > 0;
    const isBelowMin = compareVersions(min, currentVersion) > 0;
    const forceUpdate = isBelowMin || Boolean(data.forceUpdate);
    const updateAvailable = hasNewer || isBelowMin || Boolean(data.updateAvailable);

    return {
      updateAvailable,
      forceUpdate,
      currentVersion,
      latestVersion: latest,
      minimumVersion: min,
      title: data.title || (forceUpdate ? 'Critical Update Required' : 'New Update Available'),
      message:
        data.message ||
        (forceUpdate
          ? 'Please update GlobeVerify to continue using the service securely.'
          : 'A new version of GlobeVerify is available with new features and improvements.'),
      releaseNotes: Array.isArray(data.releaseNotes) && data.releaseNotes.length > 0
        ? data.releaseNotes
        : ['Enhanced SMS verification delivery', 'Performance and stability improvements', 'Bug fixes'],
      storeUrl:
        data.storeUrl ||
        (platform === 'ios'
          ? 'https://apps.apple.com/app/globeverify/id6742398711'
          : 'https://play.google.com/store/apps/details?id=com.globeverify.app'),
      apkUrl: data.apkUrl,
    };
  } catch (error) {
    // Offline or network error: never block app launch
    if (__DEV__) {
      console.log('[AppUpdateService] Check update skipped/failed gracefully:', error);
    }
    return defaultResult;
  }
}

/**
 * Opens the native store (App Store / Play Store) or download URL
 */
export async function openStoreUpdate(storeUrl?: string): Promise<boolean> {
  const platform = Platform.OS;

  // 1. If explicit URL provided, attempt opening
  if (storeUrl) {
    try {
      const supported = await Linking.canOpenURL(storeUrl);
      if (supported) {
        await Linking.openURL(storeUrl);
        return true;
      }
    } catch {}
  }

  // 2. Native store protocol fallback
  if (platform === 'ios') {
    const itmsUrl = 'itms-apps://apps.apple.com/app/globeverify/id6742398711';
    try {
      await Linking.openURL(itmsUrl);
      return true;
    } catch {
      await Linking.openURL('https://apps.apple.com/app/globeverify/id6742398711');
      return true;
    }
  } else {
    const marketUrl = 'market://details?id=com.globeverify.app';
    try {
      await Linking.openURL(marketUrl);
      return true;
    } catch {
      await Linking.openURL('https://play.google.com/store/apps/details?id=com.globeverify.app');
      return true;
    }
  }
}
