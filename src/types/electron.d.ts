import type { AlbumPreset, LayoutTemplate, PhotoAsset } from '@/types/album';

export interface ImportResult {
  assets: PhotoAsset[];
  errors: Array<{ filePath: string; error: string }>;
}

export type ExportFormat = 'jpg' | 'png' | 'pdf' | 'psd';

export interface ExportSlotPayload {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isBleed?: boolean;
  zIndex?: number;
  originalPath: string | null;
  crop: { scale: number; offsetX: number; offsetY: number };
}

export interface ExportTypoPayload {
  id: string;
  name: string;
  type: 'svg' | 'png' | 'text';
  src?: string;
  svgContent?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  color: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface ExportSpreadPayload {
  index: number;
  backgroundColor: string;
  slots: ExportSlotPayload[];
  typoLayers: ExportTypoPayload[];
}

export interface ExportRequestPayload {
  format: ExportFormat;
  outputDir: string;
  projectName: string;
  spreadWidthCm: number;
  spreadHeightCm: number;
  dpi: number;
  includeBleed?: boolean;
  bleedMm?: number;
  spreads: ExportSpreadPayload[];
}

export interface ExportProgress {
  current: number;
  total: number;
  spreadIndex: number;
}

export interface ExportResult {
  success: boolean;
  outputFiles: string[];
  errors: Array<{ spreadIndex: number; error: string }>;
}

export type LicensePlan = 'PRO' | 'STUDIO' | 'TRIAL';

export interface LicenseStatus {
  valid: boolean;
  status: 'active' | 'unlicensed' | 'expired' | 'invalid' | 'machine_mismatch' | 'clock_tampered';
  machineId: string;
  plan: LicensePlan | null;
  holder: string | null;
  licenseId: string | null;
  expiresAt: string | null;
  isLifetime: boolean;
  daysRemaining: number | null;
  verifiedMode: 'offline' | 'online' | null;
  apiUrl: string;
  message: string;
}

export interface ActivateLicenseResult {
  success: boolean;
  status: LicenseStatus;
  message: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  downloadUrl: string;
  publishedAt: string | null;
  mandatory: boolean;
  checkedAt: string;
  source: 'github' | 'custom';
  error?: string;
}

export interface AlbumFlowAPI {
  isElectron: boolean;
  selectFolder: () => Promise<string | null>;
  selectFiles: () => Promise<string[]>;
  selectOutputDir: () => Promise<string | null>;
  scanPaths: (paths: string[]) => Promise<ImportResult>;
  exportAlbum: (payload: ExportRequestPayload) => Promise<ExportResult>;
  onExportProgress: (callback: (progress: ExportProgress) => void) => () => void;
  openPath: (targetPath: string) => Promise<string>;
  openExternal: (url: string) => Promise<boolean>;
  saveProject: (defaultName: string, content: string) => Promise<string | null>;
  openProject: () => Promise<{ filePath: string; content: string } | null>;
  getLicenseStatus: () => Promise<LicenseStatus>;
  activateLicense: (payload: { key: string; apiUrl?: string }) => Promise<ActivateLicenseResult>;
  deactivateLicense: () => Promise<LicenseStatus>;
  checkForUpdate: (customUrl?: string) => Promise<UpdateCheckResult>;
  getPresets: () => Promise<AlbumPreset[]>;
  getTemplates: () => Promise<LayoutTemplate[]>;
}

declare global {
  const __APP_VERSION__: string;
  interface Window {
    albumflow?: AlbumFlowAPI;
  }
}

export {};
