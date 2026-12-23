import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

export interface ScannedPhotoAsset {
  id: string;
  fileName: string;
  originalPath: string;
  thumbPath: string;
  width: number;
  height: number;
  ratio: number;
  orientation: 'landscape' | 'portrait' | 'square';
  usedCount: number;
}

export interface ScanResult {
  assets: ScannedPhotoAsset[];
  errors: Array<{ filePath: string; error: string }>;
}

const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff']);
const THUMB_MAX_EDGE = 1000;
const SCAN_CONCURRENCY = 4;

function getOrientation(ratio: number): 'landscape' | 'portrait' | 'square' {
  if (ratio > 1.12) return 'landscape';
  if (ratio < 0.88) return 'portrait';
  return 'square';
}

function hashFileSignature(filePath: string, mtimeMs: number, size: number): string {
  return crypto
    .createHash('md5')
    .update(`${filePath}|${mtimeMs}|${size}`)
    .digest('hex');
}

async function collectImagePaths(inputPaths: string[]): Promise<string[]> {
  const results: string[] = [];

  const walk = async (targetPath: string) => {
    const stat = await fs.stat(targetPath);
    if (stat.isDirectory()) {
      const entries = await fs.readdir(targetPath, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        await walk(path.join(targetPath, entry.name));
      }
      return;
    }

    if (stat.isFile()) {
      const ext = path.extname(targetPath).toLowerCase();
      if (SUPPORTED_EXTENSIONS.has(ext)) {
        results.push(targetPath);
      }
    }
  };

  for (const p of inputPaths) {
    try {
      await walk(p);
    } catch {
      // Skip inaccessible entries
    }
  }

  return results;
}

async function processSingleImage(
  originalPath: string,
  cacheDir: string
): Promise<ScannedPhotoAsset> {
  const stat = await fs.stat(originalPath);
  const id = hashFileSignature(originalPath, stat.mtimeMs, stat.size);
  const thumbFile = path.join(cacheDir, `${id}.webp`);

  // Read metadata with EXIF orientation taken into account
  const meta = await sharp(originalPath).rotate().metadata();
  const rawW = meta.width ?? 1000;
  const rawH = meta.height ?? 1000;
  // After .rotate(), dimensions for EXIF orientations 5-8 are swapped
  const needsSwap = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
  const width = needsSwap ? rawH : rawW;
  const height = needsSwap ? rawW : rawH;
  const ratio = width / Math.max(1, height);

  // Generate cached .webp thumbnail if not already present
  let exists = false;
  try {
    await fs.access(thumbFile);
    exists = true;
  } catch {
    exists = false;
  }

  if (!exists) {
    await sharp(originalPath)
      .rotate()
      .resize({
        width: THUMB_MAX_EDGE,
        height: THUMB_MAX_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toFile(thumbFile);
  }

  return {
    id,
    fileName: path.basename(originalPath),
    originalPath,
    thumbPath: pathToFileURL(thumbFile).href,
    width,
    height,
    ratio,
    orientation: getOrientation(ratio),
    usedCount: 0,
  };
}

/**
 * Recursively scans folders/files for supported images, computes md5(path + mtimeMs + size),
 * applies EXIF auto-rotation, and caches .webp thumbnails with max edge 1000px.
 */
export async function scanAndCacheImages(
  inputPaths: string[],
  cacheDir: string
): Promise<ScanResult> {
  await fs.mkdir(cacheDir, { recursive: true });
  const filePaths = await collectImagePaths(inputPaths);
  const orderedAssets: Array<ScannedPhotoAsset | null> = new Array(filePaths.length).fill(null);
  const errors: Array<{ filePath: string; error: string }> = [];

  let cursor = 0;
  const workerCount = Math.min(SCAN_CONCURRENCY, Math.max(1, filePaths.length));

  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < filePaths.length) {
      const idx = cursor++;
      const originalPath = filePaths[idx];
      try {
        orderedAssets[idx] = await processSingleImage(originalPath, cacheDir);
      } catch (err) {
        errors.push({
          filePath: originalPath,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });

  await Promise.all(workers);

  const assets = orderedAssets.filter((a): a is ScannedPhotoAsset => a !== null);
  return { assets, errors };
}
