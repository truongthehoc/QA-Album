import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { LICENSE_PUBLIC_KEY_PEM } from './licensePublicKey';

export type LicensePlan = 'PRO' | 'STUDIO' | 'TRIAL';

export interface LicensePayload {
  v: 1;
  id: string;
  plan: LicensePlan;
  holder: string;
  /** Exact Machine ID ("AF-XXXX-XXXX-XXXX") or "*" for multi-machine */
  machineId: string;
  /** ISO date string "YYYY-MM-DD" or null for lifetime */
  exp: string | null;
  /** ISO date string "YYYY-MM-DD" */
  iat: string;
}

export interface StoredLicenseRecord {
  key: string;
  apiUrl?: string;
  verifiedMode: 'offline' | 'online';
  activatedAt: string;
  lastOnlineCheck?: string;
  lastSeenAt: string;
}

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

export interface ActivateLicenseRequest {
  key: string;
  apiUrl?: string;
}

export interface ActivateLicenseResult {
  success: boolean;
  status: LicenseStatus;
  message: string;
}

const KEY_PREFIX = 'AFLOW-';
const ONLINE_TIMEOUT_MS = 6000;

let cachedMachineId: string | null = null;

function readOsMachineIdentifier(): string {
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        'reg query HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography /v MachineGuid',
        { encoding: 'utf-8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (match?.[1]) return match[1].trim();
    } else if (process.platform === 'linux') {
      // Synchronous fallback not needed; try reading machine-id safely
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fsSync = require('node:fs') as typeof import('node:fs');
      if (fsSync.existsSync('/etc/machine-id')) {
        const id = fsSync.readFileSync('/etc/machine-id', 'utf-8').trim();
        if (id) return id;
      }
    } else if (process.platform === 'darwin') {
      const out = execSync("ioreg -rd1 -c IOPlatformExpertDevice | awk '/IOPlatformUUID/'", {
        encoding: 'utf-8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      if (out.trim()) return out.trim();
    }
  } catch {
    // Fall back to deterministic OS hardware fingerprint below
  }

  const netInterfaces = os.networkInterfaces();
  const macs: string[] = [];
  for (const entries of Object.values(netInterfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (!entry.internal && entry.mac && entry.mac !== '00:00:00:00:00:00') {
        macs.push(entry.mac.toLowerCase());
      }
    }
  }
  macs.sort();

  const cpuModel = os.cpus()[0]?.model ?? 'cpu';
  return `${os.hostname()}|${os.platform()}|${os.arch()}|${cpuModel}|${macs[0] ?? 'nomac'}`;
}

/**
 * Computes a deterministic, customer-friendly Hardware Machine ID formatted as AF-XXXX-XXXX-XXXX.
 */
export function getMachineId(): string {
  if (cachedMachineId) return cachedMachineId;
  const raw = readOsMachineIdentifier();
  const digest = crypto
    .createHash('sha256')
    .update(`albumflow-studio-v1|${raw}`)
    .digest('hex')
    .toUpperCase();
  cachedMachineId = `AF-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
  return cachedMachineId;
}

export interface OfflineVerifyResult {
  valid: boolean;
  reason: 'active' | 'invalid' | 'expired' | 'machine_mismatch';
  payload: LicensePayload | null;
  daysRemaining: number | null;
  message: string;
}

/**
 * Cryptographically verifies an Ed25519-signed AFLOW-<payloadB64>.<sigB64> key offline.
 */
export function verifyLicenseKeyOffline(
  rawKey: string,
  currentMachineId: string,
  options?: { publicKeyPem?: string; now?: Date }
): OfflineVerifyResult {
  const trimmed = rawKey.trim().replace(/\s+/g, '');
  if (!trimmed.startsWith(KEY_PREFIX)) {
    return {
      valid: false,
      reason: 'invalid',
      payload: null,
      daysRemaining: null,
      message: 'Định dạng key không hợp lệ (key phải bắt đầu bằng AFLOW-).',
    };
  }

  const body = trimmed.slice(KEY_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      valid: false,
      reason: 'invalid',
      payload: null,
      daysRemaining: null,
      message: 'Cấu trúc key không hợp lệ (thiếu chữ ký số).',
    };
  }

  const [payloadB64, sigB64] = parts;
  const publicKeyPem = options?.publicKeyPem ?? LICENSE_PUBLIC_KEY_PEM;

  let signatureValid = false;
  try {
    const sigBuf = Buffer.from(sigB64, 'base64url');
    signatureValid = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf-8'),
      publicKeyPem,
      sigBuf
    );
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return {
      valid: false,
      reason: 'invalid',
      payload: null,
      daysRemaining: null,
      message: 'Chữ ký số của key không hợp lệ hoặc key đã bị chỉnh sửa.',
    };
  }

  let payload: LicensePayload;
  try {
    const decoded = Buffer.from(payloadB64, 'base64url').toString('utf-8');
    const parsed = JSON.parse(decoded) as Partial<LicensePayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.id !== 'string' ||
      typeof parsed.holder !== 'string' ||
      typeof parsed.machineId !== 'string' ||
      (parsed.plan !== 'PRO' && parsed.plan !== 'STUDIO' && parsed.plan !== 'TRIAL')
    ) {
      throw new Error('Invalid payload schema');
    }
    payload = parsed as LicensePayload;
  } catch {
    return {
      valid: false,
      reason: 'invalid',
      payload: null,
      daysRemaining: null,
      message: 'Dữ liệu bên trong key không hợp lệ.',
    };
  }

  // Machine ID binding check
  const targetMachine = payload.machineId.trim().toUpperCase();
  const localMachine = currentMachineId.trim().toUpperCase();
  if (targetMachine !== '*' && targetMachine !== localMachine) {
    return {
      valid: false,
      reason: 'machine_mismatch',
      payload,
      daysRemaining: null,
      message: `Key này được cấp riêng cho mã máy ${targetMachine}, không khớp với máy hiện tại (${localMachine}).`,
    };
  }

  // Expiry check (inclusive of the entire exp date UTC/local end-of-day)
  let daysRemaining: number | null = null;
  if (payload.exp) {
    const now = options?.now ?? new Date();
    const expEnd = new Date(`${payload.exp}T23:59:59.999Z`);
    if (Number.isNaN(expEnd.getTime())) {
      return {
        valid: false,
        reason: 'invalid',
        payload,
        daysRemaining: null,
        message: 'Ngày hết hạn của key không hợp lệ.',
      };
    }
    const diffMs = expEnd.getTime() - now.getTime();
    daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (diffMs < 0) {
      return {
        valid: false,
        reason: 'expired',
        payload,
        daysRemaining: 0,
        message: `Key bản quyền đã hết hạn vào ngày ${payload.exp}.`,
      };
    }
  }

  return {
    valid: true,
    reason: 'active',
    payload,
    daysRemaining,
    message: payload.exp
      ? `Bản quyền ${payload.plan} hợp lệ đến ${payload.exp}.`
      : `Bản quyền ${payload.plan} vĩnh viễn hợp lệ.`,
  };
}

/**
 * Signs a LicensePayload into an AFLOW-... key using an Ed25519 private key PEM.
 */
export function signLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf-8'), privateKeyPem);
  const sigB64 = signature.toString('base64url');
  return `${KEY_PREFIX}${payloadB64}.${sigB64}`;
}

interface OnlineCheckResult {
  reachable: boolean;
  valid: boolean;
  message?: string;
}

async function verifyLicenseOnline(
  apiUrl: string,
  key: string,
  machineId: string
): Promise<OnlineCheckResult> {
  const cleanUrl = apiUrl.trim().replace(/\/+$/, '');
  if (!cleanUrl) return { reachable: false, valid: true };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);
  try {
    const res = await fetch(`${cleanUrl}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, machineId, product: 'albumflow-studio' }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let errMsg = `Máy chủ kích hoạt phản hồi lỗi HTTP ${res.status}.`;
      try {
        const body = (await res.json()) as { message?: string };
        if (body.message) errMsg = body.message;
      } catch {
        // Ignore JSON parse error
      }
      return { reachable: true, valid: false, message: errMsg };
    }

    const data = (await res.json()) as { valid?: boolean; message?: string };
    return {
      reachable: true,
      valid: data.valid !== false,
      message: data.message,
    };
  } catch {
    // Network unreachable or timeout -> allow hybrid fallback to offline Ed25519 signature
    return { reachable: false, valid: true };
  } finally {
    clearTimeout(timer);
  }
}

function getLicenseFilePath(storageDir: string): string {
  return path.join(storageDir, 'license.json');
}

function defaultUnlicensedStatus(machineId: string, apiUrl: string): LicenseStatus {
  return {
    valid: false,
    status: 'unlicensed',
    machineId,
    plan: null,
    holder: null,
    licenseId: null,
    expiresAt: null,
    isLifetime: false,
    daysRemaining: null,
    verifiedMode: null,
    apiUrl,
    message: 'Đang dùng chế độ Dùng thử (chỉ khóa Xuất file 300 DPI).',
  };
}

/**
 * Reads and re-verifies the persisted license on disk (including clock-rollback guard).
 */
export async function getStoredLicenseStatus(
  storageDir: string,
  options?: { machineId?: string; publicKeyPem?: string; now?: Date }
): Promise<LicenseStatus> {
  const machineId = options?.machineId ?? getMachineId();
  const defaultApiUrl = process.env.ALBUMFLOW_LICENSE_API_URL ?? '';
  const filePath = getLicenseFilePath(storageDir);

  let record: StoredLicenseRecord;
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    record = JSON.parse(raw) as StoredLicenseRecord;
    if (!record?.key) {
      return defaultUnlicensedStatus(machineId, defaultApiUrl);
    }
  } catch {
    return defaultUnlicensedStatus(machineId, defaultApiUrl);
  }

  const now = options?.now ?? new Date();
  const apiUrl = record.apiUrl ?? defaultApiUrl;

  // Basic clock rollback detection (> 24h backward jump for time-limited keys)
  const offlineCheck = verifyLicenseKeyOffline(record.key, machineId, {
    publicKeyPem: options?.publicKeyPem,
    now,
  });

  if (offlineCheck.valid && offlineCheck.payload?.exp && record.lastSeenAt) {
    const lastSeen = new Date(record.lastSeenAt);
    if (!Number.isNaN(lastSeen.getTime()) && now.getTime() < lastSeen.getTime() - 24 * 60 * 60 * 1000) {
      return {
        valid: false,
        status: 'clock_tampered',
        machineId,
        plan: offlineCheck.payload.plan,
        holder: offlineCheck.payload.holder,
        licenseId: offlineCheck.payload.id,
        expiresAt: offlineCheck.payload.exp,
        isLifetime: false,
        daysRemaining: 0,
        verifiedMode: record.verifiedMode,
        apiUrl,
        message: 'Phát hiện đồng hồ hệ thống bị chỉnh lùi ngày. Vui lòng đồng bộ lại thời gian.',
      };
    }
  }

  if (!offlineCheck.valid || !offlineCheck.payload) {
    return {
      valid: false,
      status: offlineCheck.reason,
      machineId,
      plan: offlineCheck.payload?.plan ?? null,
      holder: offlineCheck.payload?.holder ?? null,
      licenseId: offlineCheck.payload?.id ?? null,
      expiresAt: offlineCheck.payload?.exp ?? null,
      isLifetime: offlineCheck.payload ? offlineCheck.payload.exp === null : false,
      daysRemaining: offlineCheck.daysRemaining,
      verifiedMode: record.verifiedMode,
      apiUrl,
      message: offlineCheck.message,
    };
  }

  // Advance monotonic lastSeenAt timestamp silently
  if (!record.lastSeenAt || now.getTime() > new Date(record.lastSeenAt).getTime()) {
    try {
      record.lastSeenAt = now.toISOString();
      await fs.writeFile(filePath, JSON.stringify(record, null, 2), 'utf-8');
    } catch {
      // Ignore write failures
    }
  }

  return {
    valid: true,
    status: 'active',
    machineId,
    plan: offlineCheck.payload.plan,
    holder: offlineCheck.payload.holder,
    licenseId: offlineCheck.payload.id,
    expiresAt: offlineCheck.payload.exp,
    isLifetime: offlineCheck.payload.exp === null,
    daysRemaining: offlineCheck.daysRemaining,
    verifiedMode: record.verifiedMode,
    apiUrl,
    message: offlineCheck.message,
  };
}

/**
 * Hybrid activation: verifies Ed25519 signature + machine binding + expiry offline,
 * then optionally validates against the online activation API if configured and reachable.
 */
export async function activateLicenseKey(
  storageDir: string,
  request: ActivateLicenseRequest,
  options?: { machineId?: string; publicKeyPem?: string; now?: Date }
): Promise<ActivateLicenseResult> {
  const machineId = options?.machineId ?? getMachineId();
  const now = options?.now ?? new Date();
  const apiUrl = (request.apiUrl ?? process.env.ALBUMFLOW_LICENSE_API_URL ?? '').trim();

  const offlineCheck = verifyLicenseKeyOffline(request.key, machineId, {
    publicKeyPem: options?.publicKeyPem,
    now,
  });

  if (!offlineCheck.valid || !offlineCheck.payload) {
    const failedStatus: LicenseStatus = {
      valid: false,
      status: offlineCheck.reason,
      machineId,
      plan: offlineCheck.payload?.plan ?? null,
      holder: offlineCheck.payload?.holder ?? null,
      licenseId: offlineCheck.payload?.id ?? null,
      expiresAt: offlineCheck.payload?.exp ?? null,
      isLifetime: offlineCheck.payload ? offlineCheck.payload.exp === null : false,
      daysRemaining: offlineCheck.daysRemaining,
      verifiedMode: null,
      apiUrl,
      message: offlineCheck.message,
    };
    return { success: false, status: failedStatus, message: offlineCheck.message };
  }

  let verifiedMode: 'offline' | 'online' = 'offline';
  let lastOnlineCheck: string | undefined;
  let extraMsg = '';

  if (apiUrl) {
    const online = await verifyLicenseOnline(apiUrl, request.key.trim(), machineId);
    if (online.reachable && !online.valid) {
      const msg = online.message || 'Key đã bị thu hồi hoặc vượt quá số thiết bị trên máy chủ.';
      const rejectedStatus: LicenseStatus = {
        valid: false,
        status: 'invalid',
        machineId,
        plan: offlineCheck.payload.plan,
        holder: offlineCheck.payload.holder,
        licenseId: offlineCheck.payload.id,
        expiresAt: offlineCheck.payload.exp,
        isLifetime: offlineCheck.payload.exp === null,
        daysRemaining: offlineCheck.daysRemaining,
        verifiedMode: null,
        apiUrl,
        message: msg,
      };
      return { success: false, status: rejectedStatus, message: msg };
    }
    if (online.reachable && online.valid) {
      verifiedMode = 'online';
      lastOnlineCheck = now.toISOString();
      extraMsg = ' (đã đồng bộ Online)';
    } else {
      verifiedMode = 'offline';
      extraMsg = ' (xác thực Offline — không kết nối được máy chủ)';
    }
  }

  await fs.mkdir(storageDir, { recursive: true });
  const record: StoredLicenseRecord = {
    key: request.key.trim().replace(/\s+/g, ''),
    apiUrl: apiUrl || undefined,
    verifiedMode,
    activatedAt: now.toISOString(),
    lastOnlineCheck,
    lastSeenAt: now.toISOString(),
  };
  await fs.writeFile(getLicenseFilePath(storageDir), JSON.stringify(record, null, 2), 'utf-8');

  const activeStatus: LicenseStatus = {
    valid: true,
    status: 'active',
    machineId,
    plan: offlineCheck.payload.plan,
    holder: offlineCheck.payload.holder,
    licenseId: offlineCheck.payload.id,
    expiresAt: offlineCheck.payload.exp,
    isLifetime: offlineCheck.payload.exp === null,
    daysRemaining: offlineCheck.daysRemaining,
    verifiedMode,
    apiUrl,
    message: `${offlineCheck.message}${extraMsg}`,
  };

  return {
    success: true,
    status: activeStatus,
    message: `Kích hoạt thành công gói ${offlineCheck.payload.plan} cho ${offlineCheck.payload.holder}${extraMsg}.`,
  };
}

/**
 * Deactivates and removes the stored license (optionally notifying the online API).
 */
export async function deactivateLicense(
  storageDir: string,
  options?: { machineId?: string }
): Promise<LicenseStatus> {
  const machineId = options?.machineId ?? getMachineId();
  const filePath = getLicenseFilePath(storageDir);
  let apiUrl = process.env.ALBUMFLOW_LICENSE_API_URL ?? '';

  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const record = JSON.parse(raw) as StoredLicenseRecord;
    apiUrl = record.apiUrl ?? apiUrl;
    if (apiUrl && record.key) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        await fetch(`${apiUrl.replace(/\/+$/, '')}/deactivate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: record.key, machineId }),
          signal: controller.signal,
        });
      } catch {
        // Ignore network errors during local deactivation
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Ignore missing file
  }

  try {
    await fs.unlink(filePath);
  } catch {
    // Already removed
  }

  return defaultUnlicensedStatus(machineId, apiUrl);
}
