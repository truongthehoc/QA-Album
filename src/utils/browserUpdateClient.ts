import type { UpdateCheckResult } from '@/types/electron';

const DEFAULT_GITHUB_REPO = 'truongthehoc/QA-Album';
const TIMEOUT_MS = 5500;

function parseSemver(raw: string): { major: number; minor: number; patch: number; pre: string | null } | null {
  const clean = raw.trim().replace(/^v/i, '');
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ?? null,
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return a.localeCompare(b, undefined, { numeric: true });
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre && pb.pre) return pa.pre.localeCompare(pb.pre, undefined, { numeric: true });
  return 0;
}

export async function checkForUpdateInBrowser(
  currentVersion: string,
  customUrl?: string
): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const cleanCustom = (customUrl ?? '').trim();
  const source: 'github' | 'custom' = cleanCustom ? 'custom' : 'github';
  const endpoint =
    cleanCustom || `https://api.github.com/repos/${DEFAULT_GITHUB_REPO}/releases/latest`;
  const fallbackUrl = `https://github.com/${DEFAULT_GITHUB_REPO}/releases`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json, application/json' },
      signal: controller.signal,
    });

    if (res.status === 404 && source === 'github') {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseName: `v${currentVersion}`,
        releaseNotes: 'Chưa có bản phát hành mới trên GitHub Releases.',
        downloadUrl: fallbackUrl,
        publishedAt: null,
        mandatory: false,
        checkedAt,
        source,
      };
    }

    if (!res.ok) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseName: `v${currentVersion}`,
        releaseNotes: '',
        downloadUrl: fallbackUrl,
        publishedAt: null,
        mandatory: false,
        checkedAt,
        source,
        error: `Không kiểm tra được cập nhật (HTTP ${res.status}).`,
      };
    }

    if (source === 'custom') {
      const data = (await res.json()) as {
        version?: string;
        releaseName?: string;
        releaseNotes?: string;
        downloadUrl?: string;
        publishedAt?: string;
        mandatory?: boolean;
      };
      const latestVersion = (data.version ?? currentVersion).replace(/^v/i, '');
      return {
        hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
        currentVersion,
        latestVersion,
        releaseName: data.releaseName || `v${latestVersion}`,
        releaseNotes: data.releaseNotes || '',
        downloadUrl: data.downloadUrl || fallbackUrl,
        publishedAt: data.publishedAt ?? null,
        mandatory: Boolean(data.mandatory),
        checkedAt,
        source,
      };
    }

    const release = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const latestVersion = (release.tag_name ?? currentVersion).replace(/^v/i, '');
    const asset = (release.assets ?? []).find((a) =>
      /\.(exe|msi|dmg|AppImage|zip)$/i.test(a.name ?? '')
    );
    return {
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      currentVersion,
      latestVersion,
      releaseName: release.name || `v${latestVersion}`,
      releaseNotes: release.body || '',
      downloadUrl: asset?.browser_download_url || release.html_url || fallbackUrl,
      publishedAt: release.published_at ?? null,
      mandatory: false,
      checkedAt,
      source,
    };
  } catch {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseName: `v${currentVersion}`,
      releaseNotes: '',
      downloadUrl: fallbackUrl,
      publishedAt: null,
      mandatory: false,
      checkedAt,
      source,
      error: 'Không thể kết nối máy chủ kiểm tra cập nhật.',
    };
  } finally {
    clearTimeout(timer);
  }
}
