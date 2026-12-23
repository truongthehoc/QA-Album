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

export interface UpdateCheckOptions {
  /** Custom JSON manifest URL (overrides GitHub Releases API) */
  customUrl?: string;
  /** GitHub repository in owner/repo format */
  githubRepo?: string;
  timeoutMs?: number;
}

const DEFAULT_GITHUB_REPO = 'truongthehoc/QA-Album';
const DEFAULT_TIMEOUT_MS = 5500;

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseSemver(raw: string): ParsedSemver | null {
  const clean = raw.trim().replace(/^v/i, '');
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

/**
 * Compares two SemVer strings. Returns:
 *  > 0 if a > b
 *  < 0 if a < b
 *  0 if equal
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return a.localeCompare(b, undefined, { numeric: true });
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  // Release version > prerelease version (e.g. 1.0.0 > 1.0.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    return pa.prerelease.localeCompare(pb.prerelease, undefined, { numeric: true });
  }
  return 0;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

interface CustomManifestResponse {
  version?: string;
  releaseName?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  publishedAt?: string;
  mandatory?: boolean;
}

function pickInstallerDownloadUrl(release: GitHubReleaseResponse): string {
  const assets = release.assets ?? [];
  const preferred = assets.find((a) => /\.(exe|msi|dmg|AppImage|zip)$/i.test(a.name ?? ''));
  return preferred?.browser_download_url || release.html_url || '';
}

/**
 * Checks for a newer version from a custom JSON manifest URL or GitHub Releases API.
 */
export async function checkForAppUpdate(
  currentVersion: string,
  options?: UpdateCheckOptions
): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const customUrl = (options?.customUrl ?? process.env.ALBUMFLOW_UPDATE_URL ?? '').trim();
  const repo = (options?.githubRepo ?? DEFAULT_GITHUB_REPO).trim();
  const source: 'github' | 'custom' = customUrl ? 'custom' : 'github';
  const endpoint = customUrl || `https://api.github.com/repos/${repo}/releases/latest`;
  const fallbackUrl = `https://github.com/${repo}/releases`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json, application/json',
        'User-Agent': `AlbumFlow-Studio/${currentVersion}`,
      },
      signal: controller.signal,
    });

    // GitHub returns 404 when no releases have been published yet -> treat cleanly as up-to-date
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
      const data = (await res.json()) as CustomManifestResponse;
      const latestVersion = (data.version ?? currentVersion).replace(/^v/i, '');
      const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
      return {
        hasUpdate,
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

    const release = (await res.json()) as GitHubReleaseResponse;
    const latestVersion = (release.tag_name ?? currentVersion).replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    return {
      hasUpdate,
      currentVersion,
      latestVersion,
      releaseName: release.name || `v${latestVersion}`,
      releaseNotes: release.body || '',
      downloadUrl: pickInstallerDownloadUrl(release) || fallbackUrl,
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
      error: 'Không thể kết nối máy chủ kiểm tra cập nhật (kiểm tra kết nối mạng).',
    };
  } finally {
    clearTimeout(timer);
  }
}
