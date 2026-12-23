import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { writePsd } from 'ag-psd';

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

export interface ExportRequest {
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

const CM_TO_INCH = 1 / 2.54;
const CM_TO_PT = 28.3464566929;

function parseHexChannel(hexPair: string): number {
  const val = parseInt(hexPair, 16);
  return Number.isNaN(val) ? 255 : Math.max(0, Math.min(255, val));
}

export function parseHexColor(hex: string): { r: number; g: number; b: number; alpha: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseHexChannel(clean[0] + clean[0]),
      g: parseHexChannel(clean[1] + clean[1]),
      b: parseHexChannel(clean[2] + clean[2]),
      alpha: 1,
    };
  }
  if (clean.length >= 6) {
    return {
      r: parseHexChannel(clean.slice(0, 2)),
      g: parseHexChannel(clean.slice(2, 4)),
      b: parseHexChannel(clean.slice(4, 6)),
      alpha: 1,
    };
  }
  return { r: 255, g: 255, b: 255, alpha: 1 };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function recolorSvg(svgContent: string, color: string): string {
  let out = svgContent
    .replace(/fill="(?!none|transparent)([^"]+)"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none|transparent)([^"]+)"/gi, `stroke="${color}"`)
    .replace(/fill='(?!none|transparent)([^']+)'/gi, `fill='${color}'`)
    .replace(/stroke='(?!none|transparent)([^']+)'/gi, `stroke='${color}'`)
    .replace(/(fill\s*:\s*)(?!none|transparent)([^;}"']+)/gi, `$1${color}`)
    .replace(/(stroke\s*:\s*)(?!none|transparent)([^;}"']+)/gi, `$1${color}`);

  // If the SVG root does not declare a default fill, set it so shapes relying on implicit black fill inherit the target color
  if (!/<svg\b[^>]*\bfill\s*=/i.test(out)) {
    out = out.replace(/<svg\b/i, `<svg fill="${color}"`);
  }
  return out;
}

function resolveLocalPath(src: string): string {
  if (src.startsWith('file://')) {
    return fileURLToPath(src);
  }
  return src;
}

function buildTextSvgBuffer(
  typo: ExportTypoPayload,
  trimW: number,
  bakeOpacity: boolean
): Buffer {
  const fontSize = Math.max(18, Math.round((typo.fontSize ?? 30) * (trimW / 800) * typo.scale));
  const text = escapeXml(typo.text ?? typo.name);
  const w = Math.max(fontSize * 4, Math.ceil(text.length * fontSize * 0.72) + 40);
  const h = Math.ceil(fontSize * 1.8);
  const family = escapeXml(typo.fontFamily ?? 'Georgia, serif');
  const fillOpacity = bakeOpacity ? Math.max(0, Math.min(1, typo.opacity)) : 1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="central"
      fill="${typo.color}" fill-opacity="${fillOpacity}" font-family="${family}" font-size="${fontSize}">${text}</text>
  </svg>`;
  return Buffer.from(svg, 'utf-8');
}

async function applyAlphaOpacity(pngBuf: Buffer, opacity: number): Promise<Buffer> {
  const clamped = Math.max(0, Math.min(1, opacity));
  if (clamped >= 0.999) return pngBuf;
  const { data, info } = await sharp(pngBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let i = 3; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * clamped);
  }

  return sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

function sortSlots(slots: ExportSlotPayload[]): ExportSlotPayload[] {
  return [...slots].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
}

function computeSlotPixelRect(
  slot: ExportSlotPayload,
  trimW: number,
  trimH: number,
  bleedPx: number
): { sx: number; sy: number; sw: number; sh: number } {
  let sx = bleedPx + Math.round((slot.x / 100) * trimW);
  let sy = bleedPx + Math.round((slot.y / 100) * trimH);
  let sw = Math.max(1, Math.round((slot.w / 100) * trimW));
  let sh = Math.max(1, Math.round((slot.h / 100) * trimH));

  // Extend bleed slots out into the physical bleed area on touching edges
  if (bleedPx > 0 && slot.isBleed) {
    if (slot.x <= 0.5) {
      sx -= bleedPx;
      sw += bleedPx;
    }
    if (slot.x + slot.w >= 99.5) {
      sw += bleedPx;
    }
    if (slot.y <= 0.5) {
      sy -= bleedPx;
      sh += bleedPx;
    }
    if (slot.y + slot.h >= 99.5) {
      sh += bleedPx;
    }
  }

  return { sx, sy, sw, sh };
}

async function renderSlotBuffer(
  slot: ExportSlotPayload,
  slotW: number,
  slotH: number
): Promise<Buffer | null> {
  if (!slot.originalPath) return null;

  const meta = await sharp(slot.originalPath).rotate().metadata();
  const rawW = meta.width ?? 1000;
  const rawH = meta.height ?? 1000;
  const swap = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
  const srcW = swap ? rawH : rawW;
  const srcH = swap ? rawW : rawH;

  const imgRatio = srcW / Math.max(1, srcH);
  const slotRatio = slotW / Math.max(1, slotH);

  let coverW = slotW;
  let coverH = slotH;
  if (imgRatio > slotRatio) {
    coverH = slotH;
    coverW = slotH * imgRatio;
  } else {
    coverW = slotW;
    coverH = slotW / imgRatio;
  }

  const scale = Math.max(1, Math.min(4, slot.crop.scale));
  const scaledW = Math.max(slotW, Math.round(coverW * scale));
  const scaledH = Math.max(slotH, Math.round(coverH * scale));
  const overflowX = Math.max(0, scaledW - slotW);
  const overflowY = Math.max(0, scaledH - slotH);
  const offX = Math.max(-0.5, Math.min(0.5, slot.crop.offsetX));
  const offY = Math.max(-0.5, Math.min(0.5, slot.crop.offsetY));

  const left = Math.max(0, Math.min(overflowX, Math.round(overflowX / 2 - offX * overflowX)));
  const top = Math.max(0, Math.min(overflowY, Math.round(overflowY / 2 - offY * overflowY)));

  return sharp(slot.originalPath)
    .rotate()
    .resize(scaledW, scaledH, { fit: 'fill' })
    .extract({ left, top, width: slotW, height: slotH })
    .toBuffer();
}

async function renderTypoBuffer(
  typo: ExportTypoPayload,
  trimW: number,
  bakeOpacity: boolean
): Promise<Buffer | null> {
  if (typo.type === 'text') {
    const buf = buildTextSvgBuffer(typo, trimW, bakeOpacity);
    let pipeline = sharp(buf).ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    return pipeline.png().toBuffer();
  }

  if (typo.type === 'svg' && typo.svgContent) {
    const recolored = recolorSvg(typo.svgContent, typo.color);
    const targetW = Math.max(64, Math.round(210 * (trimW / 800) * typo.scale));
    let pipeline = sharp(Buffer.from(recolored, 'utf-8'))
      .resize({ width: targetW })
      .ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    const pngBuf = await pipeline.png().toBuffer();
    return bakeOpacity ? applyAlphaOpacity(pngBuf, typo.opacity) : pngBuf;
  }

  if (typo.type === 'png' && typo.src) {
    let rawBuf: Buffer;
    if (typo.src.startsWith('data:')) {
      const base64 = typo.src.split(',')[1] ?? '';
      rawBuf = Buffer.from(base64, 'base64');
    } else {
      rawBuf = await fs.readFile(resolveLocalPath(typo.src));
    }
    const targetW = Math.max(64, Math.round(160 * (trimW / 800) * typo.scale));
    let pipeline = sharp(rawBuf).resize({ width: targetW }).ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    const pngBuf = await pipeline.png().toBuffer();
    return bakeOpacity ? applyAlphaOpacity(pngBuf, typo.opacity) : pngBuf;
  }

  return null;
}

/**
 * Clips an overlay buffer against the canvas bounds [0..canvasW, 0..canvasH]
 * so out-of-bounds typos or slots never cause sharp composite errors.
 */
async function clipOverlayToCanvas(
  buf: Buffer,
  left: number,
  top: number,
  canvasW: number,
  canvasH: number
): Promise<sharp.OverlayOptions | null> {
  const meta = await sharp(buf).metadata();
  const ow = meta.width ?? 0;
  const oh = meta.height ?? 0;
  if (ow <= 0 || oh <= 0) return null;

  const cropLeft = Math.max(0, -left);
  const cropTop = Math.max(0, -top);
  const destLeft = Math.max(0, left);
  const destTop = Math.max(0, top);
  const visW = Math.min(ow - cropLeft, canvasW - destLeft);
  const visH = Math.min(oh - cropTop, canvasH - destTop);

  if (visW <= 0 || visH <= 0) return null;

  if (cropLeft === 0 && cropTop === 0 && visW === ow && visH === oh) {
    return { input: buf, left: destLeft, top: destTop };
  }

  const clipped = await sharp(buf)
    .extract({ left: cropLeft, top: cropTop, width: visW, height: visH })
    .toBuffer();
  return { input: clipped, left: destLeft, top: destTop };
}

async function renderSpreadFlatBuffer(
  spread: ExportSpreadPayload,
  trimW: number,
  trimH: number,
  bleedPx: number,
  dpi: number,
  format: 'jpg' | 'png'
): Promise<Buffer> {
  const canvasW = trimW + bleedPx * 2;
  const canvasH = trimH + bleedPx * 2;
  const composites: sharp.OverlayOptions[] = [];

  for (const slot of sortSlots(spread.slots)) {
    const { sx, sy, sw, sh } = computeSlotPixelRect(slot, trimW, trimH, bleedPx);
    const slotBuf = await renderSlotBuffer(slot, sw, sh);
    if (slotBuf) {
      const overlay = await clipOverlayToCanvas(slotBuf, sx, sy, canvasW, canvasH);
      if (overlay) composites.push(overlay);
    }
  }

  for (const typo of spread.typoLayers) {
    const typoBuf = await renderTypoBuffer(typo, trimW, true);
    if (!typoBuf) continue;
    const tMeta = await sharp(typoBuf).metadata();
    const tw = tMeta.width ?? 100;
    const th = tMeta.height ?? 40;
    const cx = bleedPx + Math.round((typo.x / 100) * trimW);
    const cy = bleedPx + Math.round((typo.y / 100) * trimH);
    const overlay = await clipOverlayToCanvas(
      typoBuf,
      Math.round(cx - tw / 2),
      Math.round(cy - th / 2),
      canvasW,
      canvasH
    );
    if (overlay) composites.push(overlay);
  }

  const bgColor = parseHexColor(spread.backgroundColor);
  const base = sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: bgColor,
    },
  })
    .composite(composites)
    .withMetadata({ density: dpi });

  if (format === 'jpg') {
    return base.flatten({ background: bgColor }).jpeg({ quality: 95 }).toBuffer();
  }
  return base.png().toBuffer();
}

async function rawImageDataFromBuffer(
  buf: Buffer,
  width: number,
  height: number
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const { data } = await sharp(buf)
    .ensureAlpha()
    .resize(width, height, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width,
    height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  };
}

/**
 * Print-ready export engine supporting JPG (300 DPI, q=95), PNG (300 DPI),
 * PDF (exact cm size via pdf-lib), and layered PSD (Background, Photo_i, Typo via ag-psd).
 */
export async function exportAlbum(
  request: ExportRequest,
  onProgress?: (progress: ExportProgress) => void
): Promise<ExportResult> {
  await fs.mkdir(request.outputDir, { recursive: true });
  const dpi = request.dpi || 300;
  const trimW = Math.max(100, Math.round(request.spreadWidthCm * CM_TO_INCH * dpi));
  const trimH = Math.max(100, Math.round(request.spreadHeightCm * CM_TO_INCH * dpi));
  const bleedMm = request.includeBleed && request.bleedMm ? Math.max(0, request.bleedMm) : 0;
  const bleedCm = bleedMm / 10;
  const bleedPx = Math.round(bleedCm * CM_TO_INCH * dpi);
  const canvasW = trimW + bleedPx * 2;
  const canvasH = trimH + bleedPx * 2;

  const safeName = request.projectName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'album';
  const total = request.spreads.length;

  const outputFiles: string[] = [];
  const errors: Array<{ spreadIndex: number; error: string }> = [];

  if (request.format === 'pdf') {
    const pdfDoc = await PDFDocument.create();
    const pageW = (request.spreadWidthCm + bleedCm * 2) * CM_TO_PT;
    const pageH = (request.spreadHeightCm + bleedCm * 2) * CM_TO_PT;

    for (let idx = 0; idx < request.spreads.length; idx++) {
      const spread = request.spreads[idx];
      onProgress?.({ current: idx + 1, total, spreadIndex: spread.index });
      try {
        const jpgBuf = await renderSpreadFlatBuffer(spread, trimW, trimH, bleedPx, dpi, 'jpg');
        const embedded = await pdfDoc.embedJpg(jpgBuf);
        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
      } catch (err) {
        errors.push({
          spreadIndex: spread.index,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const outPath = path.join(request.outputDir, `${safeName}_print_300dpi.pdf`);
    const pdfBytes = await pdfDoc.save();
    await fs.writeFile(outPath, pdfBytes);
    outputFiles.push(outPath);
    return { success: errors.length === 0, outputFiles, errors };
  }

  for (let idx = 0; idx < request.spreads.length; idx++) {
    const spread = request.spreads[idx];
    const pageLabel = String(spread.index + 1).padStart(2, '0');
    onProgress?.({ current: idx + 1, total, spreadIndex: spread.index });

    try {
      if (request.format === 'jpg' || request.format === 'png') {
        const buf = await renderSpreadFlatBuffer(
          spread,
          trimW,
          trimH,
          bleedPx,
          dpi,
          request.format
        );
        const outPath = path.join(
          request.outputDir,
          `${safeName}_spread_${pageLabel}.${request.format}`
        );
        await fs.writeFile(outPath, buf);
        outputFiles.push(outPath);
      } else if (request.format === 'psd') {
        const bgColor = parseHexColor(spread.backgroundColor);
        const bgBuf = await sharp({
          create: { width: canvasW, height: canvasH, channels: 4, background: bgColor },
        })
          .png()
          .toBuffer();

        const children: Array<{
          name: string;
          left: number;
          top: number;
          imageData: { width: number; height: number; data: Uint8ClampedArray };
          opacity?: number;
        }> = [
          {
            name: 'Background',
            left: 0,
            top: 0,
            imageData: await rawImageDataFromBuffer(bgBuf, canvasW, canvasH),
          },
        ];

        const orderedSlots = sortSlots(spread.slots);
        for (let i = 0; i < orderedSlots.length; i++) {
          const slot = orderedSlots[i];
          const { sx, sy, sw, sh } = computeSlotPixelRect(slot, trimW, trimH, bleedPx);
          const slotBuf = await renderSlotBuffer(slot, sw, sh);
          if (slotBuf) {
            children.push({
              name: `Photo_${i + 1}`,
              left: sx,
              top: sy,
              imageData: await rawImageDataFromBuffer(slotBuf, sw, sh),
            });
          }
        }

        for (let t = 0; t < spread.typoLayers.length; t++) {
          const typo = spread.typoLayers[t];
          const typoBuf = await renderTypoBuffer(typo, trimW, false);
          if (!typoBuf) continue;
          const tMeta = await sharp(typoBuf).metadata();
          const tw = tMeta.width ?? 100;
          const th = tMeta.height ?? 40;
          const cx = bleedPx + Math.round((typo.x / 100) * trimW);
          const cy = bleedPx + Math.round((typo.y / 100) * trimH);
          children.push({
            name: `Typo_${t + 1}_${typo.name}`,
            left: Math.round(cx - tw / 2),
            top: Math.round(cy - th / 2),
            opacity: Math.max(0, Math.min(1, typo.opacity)),
            imageData: await rawImageDataFromBuffer(typoBuf, tw, th),
          });
        }

        const psdBuffer = writePsd({
          width: canvasW,
          height: canvasH,
          imageResources: {
            resolutionInfo: {
              horizontalResolution: dpi,
              horizontalResolutionUnit: 'PPI',
              widthUnit: 'Centimeters',
              verticalResolution: dpi,
              verticalResolutionUnit: 'PPI',
              heightUnit: 'Centimeters',
            },
          },
          children,
        });

        const outPath = path.join(request.outputDir, `${safeName}_spread_${pageLabel}.psd`);
        await fs.writeFile(outPath, Buffer.from(psdBuffer));
        outputFiles.push(outPath);
      }
    } catch (err) {
      errors.push({
        spreadIndex: spread.index,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { success: errors.length === 0, outputFiles, errors };
}
