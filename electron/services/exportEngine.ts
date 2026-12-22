import fs from 'node:fs/promises';
import path from 'node:path';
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
  spreads: ExportSpreadPayload[];
}

export interface ExportResult {
  success: boolean;
  outputFiles: string[];
  errors: Array<{ spreadIndex: number; error: string }>;
}

const CM_TO_INCH = 1 / 2.54;
const CM_TO_PT = 28.3464566929;

function parseHexColor(hex: string): { r: number; g: number; b: number; alpha: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b, alpha: 1 };
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 255;
    const g = parseInt(clean.slice(2, 4), 16) || 255;
    const b = parseInt(clean.slice(4, 6), 16) || 255;
    return { r, g, b, alpha: 1 };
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

function recolorSvg(svgContent: string, color: string): string {
  return svgContent
    .replace(/fill="(?!none|transparent)([^"]+)"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none|transparent)([^"]+)"/gi, `stroke="${color}"`)
    .replace(/fill='(?!none|transparent)([^']+)'/gi, `fill='${color}'`)
    .replace(/stroke='(?!none|transparent)([^']+)'/gi, `stroke='${color}'`);
}

function buildTextSvgBuffer(typo: ExportTypoPayload, spreadW: number): Buffer {
  const fontSize = Math.max(18, Math.round((typo.fontSize ?? 30) * (spreadW / 800) * typo.scale));
  const text = escapeXml(typo.text ?? typo.name);
  const w = Math.max(fontSize * 4, Math.ceil(text.length * fontSize * 0.72) + 40);
  const h = Math.ceil(fontSize * 1.8);
  const family = escapeXml(typo.fontFamily ?? 'Georgia, serif');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="central"
      fill="${typo.color}" fill-opacity="${typo.opacity}" font-family="${family}" font-size="${fontSize}">${text}</text>
  </svg>`;
  return Buffer.from(svg, 'utf-8');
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
  spreadW: number
): Promise<Buffer | null> {
  if (typo.type === 'text') {
    const buf = buildTextSvgBuffer(typo, spreadW);
    let pipeline = sharp(buf).ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    return pipeline.png().toBuffer();
  }

  if (typo.type === 'svg' && typo.svgContent) {
    const recolored = recolorSvg(typo.svgContent, typo.color);
    const targetW = Math.max(64, Math.round(210 * (spreadW / 800) * typo.scale));
    let pipeline = sharp(Buffer.from(recolored, 'utf-8'))
      .resize({ width: targetW })
      .ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    return pipeline.png().toBuffer();
  }

  if (typo.type === 'png' && typo.src) {
    let rawBuf: Buffer;
    if (typo.src.startsWith('data:')) {
      const base64 = typo.src.split(',')[1] ?? '';
      rawBuf = Buffer.from(base64, 'base64');
    } else {
      rawBuf = await fs.readFile(typo.src.replace(/^file:\/\//, ''));
    }
    const targetW = Math.max(64, Math.round(160 * (spreadW / 800) * typo.scale));
    let pipeline = sharp(rawBuf).resize({ width: targetW }).ensureAlpha();
    if (typo.rotation !== 0) {
      pipeline = pipeline.rotate(typo.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    return pipeline.png().toBuffer();
  }

  return null;
}

async function renderSpreadFlatBuffer(
  spread: ExportSpreadPayload,
  widthPx: number,
  heightPx: number,
  dpi: number,
  format: 'jpg' | 'png'
): Promise<Buffer> {
  const composites: sharp.OverlayOptions[] = [];

  for (const slot of spread.slots) {
    const sw = Math.max(1, Math.round((slot.w / 100) * widthPx));
    const sh = Math.max(1, Math.round((slot.h / 100) * heightPx));
    const sx = Math.max(0, Math.round((slot.x / 100) * widthPx));
    const sy = Math.max(0, Math.round((slot.y / 100) * heightPx));
    const slotBuf = await renderSlotBuffer(slot, sw, sh);
    if (slotBuf) {
      composites.push({ input: slotBuf, left: sx, top: sy });
    }
  }

  for (const typo of spread.typoLayers) {
    const typoBuf = await renderTypoBuffer(typo, widthPx);
    if (!typoBuf) continue;
    const tMeta = await sharp(typoBuf).metadata();
    const tw = tMeta.width ?? 100;
    const th = tMeta.height ?? 40;
    const cx = Math.round((typo.x / 100) * widthPx);
    const cy = Math.round((typo.y / 100) * heightPx);
    composites.push({
      input: typoBuf,
      left: Math.round(cx - tw / 2),
      top: Math.round(cy - th / 2),
    });
  }

  const base = sharp({
    create: {
      width: widthPx,
      height: heightPx,
      channels: 4,
      background: parseHexColor(spread.backgroundColor),
    },
  })
    .composite(composites)
    .withMetadata({ density: dpi });

  if (format === 'jpg') {
    return base.flatten({ background: parseHexColor(spread.backgroundColor) }).jpeg({ quality: 95 }).toBuffer();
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
export async function exportAlbum(request: ExportRequest): Promise<ExportResult> {
  await fs.mkdir(request.outputDir, { recursive: true });
  const dpi = request.dpi || 300;
  const widthPx = Math.max(100, Math.round(request.spreadWidthCm * CM_TO_INCH * dpi));
  const heightPx = Math.max(100, Math.round(request.spreadHeightCm * CM_TO_INCH * dpi));
  const safeName = request.projectName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'album';

  const outputFiles: string[] = [];
  const errors: Array<{ spreadIndex: number; error: string }> = [];

  if (request.format === 'pdf') {
    const pdfDoc = await PDFDocument.create();
    const pageW = request.spreadWidthCm * CM_TO_PT;
    const pageH = request.spreadHeightCm * CM_TO_PT;

    for (const spread of request.spreads) {
      try {
        const jpgBuf = await renderSpreadFlatBuffer(spread, widthPx, heightPx, dpi, 'jpg');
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

  for (const spread of request.spreads) {
    const pageLabel = String(spread.index + 1).padStart(2, '0');
    try {
      if (request.format === 'jpg' || request.format === 'png') {
        const buf = await renderSpreadFlatBuffer(spread, widthPx, heightPx, dpi, request.format);
        const outPath = path.join(request.outputDir, `${safeName}_spread_${pageLabel}.${request.format}`);
        await fs.writeFile(outPath, buf);
        outputFiles.push(outPath);
      } else if (request.format === 'psd') {
        const bgColor = parseHexColor(spread.backgroundColor);
        const bgBuf = await sharp({
          create: { width: widthPx, height: heightPx, channels: 4, background: bgColor },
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
            imageData: await rawImageDataFromBuffer(bgBuf, widthPx, heightPx),
          },
        ];

        for (let i = 0; i < spread.slots.length; i++) {
          const slot = spread.slots[i];
          const sw = Math.max(1, Math.round((slot.w / 100) * widthPx));
          const sh = Math.max(1, Math.round((slot.h / 100) * heightPx));
          const sx = Math.max(0, Math.round((slot.x / 100) * widthPx));
          const sy = Math.max(0, Math.round((slot.y / 100) * heightPx));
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
          const typoBuf = await renderTypoBuffer(typo, widthPx);
          if (!typoBuf) continue;
          const tMeta = await sharp(typoBuf).metadata();
          const tw = tMeta.width ?? 100;
          const th = tMeta.height ?? 40;
          const cx = Math.round((typo.x / 100) * widthPx);
          const cy = Math.round((typo.y / 100) * heightPx);
          children.push({
            name: `Typo_${t + 1}_${typo.name}`,
            left: Math.round(cx - tw / 2),
            top: Math.round(cy - th / 2),
            opacity: typo.opacity,
            imageData: await rawImageDataFromBuffer(typoBuf, tw, th),
          });
        }

        const psdBuffer = writePsd({
          width: widthPx,
          height: heightPx,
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
