import { create } from 'zustand';
import type { ActivateLicenseResult, LicenseStatus } from '@/types/electron';
import {
  activateBrowserLicense,
  deactivateBrowserLicense,
  getBrowserLicenseStatus,
} from '@/utils/browserLicenseClient';

interface LicenseStoreState {
  license: LicenseStatus;
  isLoading: boolean;
  isSubmitting: boolean;
  refreshLicense: () => Promise<LicenseStatus>;
  activate: (key: string, apiUrl?: string) => Promise<ActivateLicenseResult>;
  deactivate: () => Promise<LicenseStatus>;
}

const INITIAL_LICENSE: LicenseStatus = {
  valid: false,
  status: 'unlicensed',
  machineId: 'AF-....-....-....',
  plan: null,
  holder: null,
  licenseId: null,
  expiresAt: null,
  isLifetime: false,
  daysRemaining: null,
  verifiedMode: null,
  apiUrl: '',
  message: 'Đang kiểm tra trạng thái bản quyền...',
};

export const useLicenseStore = create<LicenseStoreState>((set) => ({
  license: INITIAL_LICENSE,
  isLoading: false,
  isSubmitting: false,

  refreshLicense: async () => {
    set({ isLoading: true });
    try {
      const status = window.albumflow?.isElectron
        ? await window.albumflow.getLicenseStatus()
        : await getBrowserLicenseStatus();
      set({ license: status, isLoading: false });
      return status;
    } catch {
      set({ isLoading: false });
      return INITIAL_LICENSE;
    }
  },

  activate: async (key, apiUrl) => {
    set({ isSubmitting: true });
    try {
      const res = window.albumflow?.isElectron
        ? await window.albumflow.activateLicense({ key, apiUrl })
        : await activateBrowserLicense(key, apiUrl);
      if (res.success) {
        set({ license: res.status });
      }
      return res;
    } finally {
      set({ isSubmitting: false });
    }
  },

  deactivate: async () => {
    set({ isSubmitting: true });
    try {
      const nextStatus = window.albumflow?.isElectron
        ? await window.albumflow.deactivateLicense()
        : await deactivateBrowserLicense();
      set({ license: nextStatus });
      return nextStatus;
    } finally {
      set({ isSubmitting: false });
    }
  },
}));
