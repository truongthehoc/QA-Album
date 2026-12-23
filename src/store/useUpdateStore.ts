import { create } from 'zustand';
import type { UpdateCheckResult } from '@/types/electron';
import { checkForUpdateInBrowser } from '@/utils/browserUpdateClient';

const STORAGE_DISMISSED_KEY = 'albumflow_dismissed_update_version';
const STORAGE_CUSTOM_URL_KEY = 'albumflow_update_custom_url';

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';

interface UpdateStoreState {
  updateInfo: UpdateCheckResult | null;
  isChecking: boolean;
  customUrl: string;
  dismissedVersion: string;
  setCustomUrl: (url: string) => void;
  checkForUpdate: (overrideUrl?: string) => Promise<UpdateCheckResult>;
  dismissUpdate: (version: string) => void;
}

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  updateInfo: null,
  isChecking: false,
  customUrl: readStorage(STORAGE_CUSTOM_URL_KEY),
  dismissedVersion: readStorage(STORAGE_DISMISSED_KEY),

  setCustomUrl: (url) => {
    const clean = url.trim();
    writeStorage(STORAGE_CUSTOM_URL_KEY, clean);
    set({ customUrl: clean });
  },

  checkForUpdate: async (overrideUrl) => {
    set({ isChecking: true });
    const targetUrl = overrideUrl !== undefined ? overrideUrl.trim() : get().customUrl;
    try {
      const result = window.albumflow?.isElectron
        ? await window.albumflow.checkForUpdate(targetUrl || undefined)
        : await checkForUpdateInBrowser(CURRENT_APP_VERSION, targetUrl || undefined);
      set({ updateInfo: result, isChecking: false });
      return result;
    } catch {
      const fallback: UpdateCheckResult = {
        hasUpdate: false,
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: CURRENT_APP_VERSION,
        releaseName: `v${CURRENT_APP_VERSION}`,
        releaseNotes: '',
        downloadUrl: 'https://github.com/truongthehoc/QA-Album/releases',
        publishedAt: null,
        mandatory: false,
        checkedAt: new Date().toISOString(),
        source: targetUrl ? 'custom' : 'github',
        error: 'Không thể kiểm tra cập nhật lúc này.',
      };
      set({ updateInfo: fallback, isChecking: false });
      return fallback;
    }
  },

  dismissUpdate: (version) => {
    writeStorage(STORAGE_DISMISSED_KEY, version);
    set({ dismissedVersion: version });
  },
}));
