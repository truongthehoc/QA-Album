import { PhotoAsset, getOrientationFromRatio } from '@/types/album';

const SUPPORTED_EXT_RE = /\.(jpe?g|png|webp|tiff?)$/i;
const THUMB_MAX_EDGE = 1000;

function simpleHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `web_${(hash >>> 0).toString(16)}`;
}

async function createWebpThumbFromFile(file: File): Promise<{
  thumbPath: string;
  width: number;
  height: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Không đọc được ảnh ${file.name}`));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || 1000;
    const height = img.naturalHeight || 1000;
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * scale));
    const th = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, tw, th);
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.82)
    );
    const thumbPath = blob ? URL.createObjectURL(blob) : objectUrl;
    if (blob) {
      URL.revokeObjectURL(objectUrl);
    }
    return { thumbPath, width, height };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function importFilesInBrowser(files: FileList | File[]): Promise<PhotoAsset[]> {
  const list = Array.from(files).filter((f) => SUPPORTED_EXT_RE.test(f.name));
  const assets: PhotoAsset[] = [];

  for (const file of list) {
    try {
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const id = simpleHash(`${relPath}|${file.lastModified}|${file.size}`);
      const { thumbPath, width, height } = await createWebpThumbFromFile(file);
      const ratio = width / Math.max(1, height);

      assets.push({
        id,
        fileName: file.name,
        originalPath: relPath,
        thumbPath,
        width,
        height,
        ratio,
        orientation: getOrientationFromRatio(ratio),
        usedCount: 0,
      });
    } catch {
      // Skip unsupported or corrupt file
    }
  }

  return assets;
}
