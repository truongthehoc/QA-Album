import { LICENSE_PUBLIC_KEY_PEM } from '@/config/licensePublicKey';
import type { ActivateLicenseResult, LicensePlan, LicenseStatus } from '@/types/electron';

interface LicensePayload {
  v: 1;
  id: string;
  plan: LicensePlan;
  holder: string;
  machineId: string;
  exp: string | null;
  iat: string;
}

interface StoredBrowserLicense {
  key: string;
  apiUrl?: string;
  verifiedMode: 'offline' | 'online';
  activatedAt: string;
  lastSeenAt: string;
}

const STORAGE_KEY_LICENSE = 'albumflow_license_record_v1';
const STORAGE_KEY_MACHINE = 'albumflow_machine_id_v1';
const KEY_PREFIX = 'AFLOW-';
const ONLINE_TIMEOUT_MS = 6000;

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function pemToSpkiBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64UrlToUint8Array(clean.replace(/\+/g, '-').replace(/\//g, '_'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function getBrowserMachineId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY_MACHINE);
    if (existing && /^AF-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(existing)) {
      return existing;
    }
    const rand = new Uint8Array(6);
    crypto.getRandomValues(rand);
    const hex = Array.from(rand)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    const id = `AF-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
    localStorage.setItem(STORAGE_KEY_MACHINE, id);
    return id;
  } catch {
    return 'AF-WEB0-DEMO-0001';
  }
}

async function verifyEd25519Signature(payloadB64: string, sigB64: string): Promise<boolean> {
  try {
    const keyData = pemToSpkiBuffer(LICENSE_PUBLIC_KEY_PEM);
    const publicKey = await crypto.subtle.importKey(
      'spki',
      keyData,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToUint8Array(sigB64);
    const dataBytes = new TextEncoder().encode(payloadB64);
    return await crypto.subtle.verify(
      'Ed25519',
      publicKey,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      dataBytes
    );
  } catch {
    return false;
  }
}

async function verifyKeyOfflineBrowser(
  rawKey: string,
  machineId: string
): Promise<{
  valid: boolean;
  reason: 'active' | 'invalid' | 'expired' | 'machine_mismatch';
  payload: LicensePayload | null;
  daysRemaining: number | null;
  message: string;
}> {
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

  const parts = trimmed.slice(KEY_PREFIX.length).split('.');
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
  const sigOk = await verifyEd25519Signature(payloadB64, sigB64);
  if (!sigOk) {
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
    const jsonStr = new TextDecoder().decode(base64UrlToUint8Array(payloadB64));
    const parsed = JSON.parse(jsonStr) as Partial<LicensePayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.id !== 'string' ||
      typeof parsed.holder !== 'string' ||
      typeof parsed.machineId !== 'string' ||
      (parsed.plan !== 'PRO' && parsed.plan !== 'STUDIO' && parsed.plan !== 'TRIAL')
    ) {
      throw new Error('Invalid payload');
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

  const targetMachine = payload.machineId.trim().toUpperCase();
  const localMachine = machineId.trim().toUpperCase();
  if (targetMachine !== '*' && targetMachine !== localMachine) {
    return {
      valid: false,
      reason: 'machine_mismatch',
      payload,
      daysRemaining: null,
      message: `Key này được cấp riêng cho mã máy ${targetMachine}, không khớp với máy hiện tại (${localMachine}).`,
    };
  }

  let daysRemaining: number | null = null;
  if (payload.exp) {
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
    const diffMs = expEnd.getTime() - Date.now();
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

function defaultUnlicensed(machineId: string): LicenseStatus {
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
    apiUrl: '',
    message: 'Đang dùng chế độ Dùng thử (chỉ khóa Xuất file 300 DPI).',
  };
}

export async function getBrowserLicenseStatus(): Promise<LicenseStatus> {
  const machineId = getBrowserMachineId();
  let record: StoredBrowserLicense | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LICENSE);
    if (raw) record = JSON.parse(raw) as StoredBrowserLicense;
  } catch {
    record = null;
  }
  if (!record?.key) return defaultUnlicensed(machineId);

  const check = await verifyKeyOfflineBrowser(record.key, machineId);
  if (!check.valid || !check.payload) {
    return {
      valid: false,
      status: check.reason,
      machineId,
      plan: check.payload?.plan ?? null,
      holder: check.payload?.holder ?? null,
      licenseId: check.payload?.id ?? null,
      expiresAt: check.payload?.exp ?? null,
      isLifetime: check.payload ? check.payload.exp === null : false,
      daysRemaining: check.daysRemaining,
      verifiedMode: record.verifiedMode,
      apiUrl: record.apiUrl ?? '',
      message: check.message,
    };
  }

  return {
    valid: true,
    status: 'active',
    machineId,
    plan: check.payload.plan,
    holder: check.payload.holder,
    licenseId: check.payload.id,
    expiresAt: check.payload.exp,
    isLifetime: check.payload.exp === null,
    daysRemaining: check.daysRemaining,
    verifiedMode: record.verifiedMode,
    apiUrl: record.apiUrl ?? '',
    message: check.message,
  };
}

export async function activateBrowserLicense(
  key: string,
  apiUrl?: string
): Promise<ActivateLicenseResult> {
  const machineId = getBrowserMachineId();
  const cleanApiUrl = (apiUrl ?? '').trim();
  const check = await verifyKeyOfflineBrowser(key, machineId);

  if (!check.valid || !check.payload) {
    const failedStatus: LicenseStatus = {
      valid: false,
      status: check.reason,
      machineId,
      plan: check.payload?.plan ?? null,
      holder: check.payload?.holder ?? null,
      licenseId: check.payload?.id ?? null,
      expiresAt: check.payload?.exp ?? null,
      isLifetime: check.payload ? check.payload.exp === null : false,
      daysRemaining: check.daysRemaining,
      verifiedMode: null,
      apiUrl: cleanApiUrl,
      message: check.message,
    };
    return { success: false, status: failedStatus, message: check.message };
  }

  let verifiedMode: 'offline' | 'online' = 'offline';
  let extraMsg = '';

  if (cleanApiUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);
    try {
      const res = await fetch(`${cleanApiUrl.replace(/\/+$/, '')}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: key.trim(), machineId, product: 'albumflow-studio' }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const msg = `Máy chủ kích hoạt từ chối (HTTP ${res.status}).`;
        return {
          success: false,
          status: { ...defaultUnlicensed(machineId), status: 'invalid', apiUrl: cleanApiUrl, message: msg },
          message: msg,
        };
      }
      const data = (await res.json()) as { valid?: boolean; message?: string };
      if (data.valid === false) {
        const msg = data.message || 'Key đã bị thu hồi trên máy chủ.';
        return {
          success: false,
          status: { ...defaultUnlicensed(machineId), status: 'invalid', apiUrl: cleanApiUrl, message: msg },
          message: msg,
        };
      }
      verifiedMode = 'online';
      extraMsg = ' (đã đồng bộ Online)';
    } catch {
      verifiedMode = 'offline';
      extraMsg = ' (xác thực Offline — không kết nối được máy chủ)';
    } finally {
      clearTimeout(timer);
    }
  }

  const nowIso = new Date().toISOString();
  const record: StoredBrowserLicense = {
    key: key.trim().replace(/\s+/g, ''),
    apiUrl: cleanApiUrl || undefined,
    verifiedMode,
    activatedAt: nowIso,
    lastSeenAt: nowIso,
  };
  try {
    localStorage.setItem(STORAGE_KEY_LICENSE, JSON.stringify(record));
  } catch {
    // Ignore storage errors
  }

  const activeStatus: LicenseStatus = {
    valid: true,
    status: 'active',
    machineId,
    plan: check.payload.plan,
    holder: check.payload.holder,
    licenseId: check.payload.id,
    expiresAt: check.payload.exp,
    isLifetime: check.payload.exp === null,
    daysRemaining: check.daysRemaining,
    verifiedMode,
    apiUrl: cleanApiUrl,
    message: `${check.message}${extraMsg}`,
  };

  return {
    success: true,
    status: activeStatus,
    message: `Kích hoạt thành công gói ${check.payload.plan} cho ${check.payload.holder}${extraMsg}.`,
  };
}

export async function deactivateBrowserLicense(): Promise<LicenseStatus> {
  const machineId = getBrowserMachineId();
  try {
    localStorage.removeItem(STORAGE_KEY_LICENSE);
  } catch {
    // Ignore
  }
  return defaultUnlicensed(machineId);
}
