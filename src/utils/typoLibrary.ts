import type { AlbumPreset, TextZone, TypoLayer } from '@/types/album';

export interface TypoPresetItem {
  id: string;
  name: string;
  svgContent: string;
}

// Eagerly bundle all sample SVGs from assets/typos/ as raw strings
const svgModules = import.meta.glob<string>('../../assets/typos/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});

function formatTypoName(filePath: string): string {
  const file = filePath.split('/').pop() ?? 'typo';
  return file
    .replace(/\.svg$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const TYPO_PRESETS: TypoPresetItem[] = Object.entries(svgModules)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([filePath, svgContent]) => ({
    id: `preset_${filePath.split('/').pop()?.replace(/\.svg$/i, '') ?? 'typo'}`,
    name: formatTypoName(filePath),
    svgContent,
  }));

/**
 * Recolor an SVG string by replacing fill/stroke attributes, inline CSS styles,
 * and setting root SVG default fill when missing (preserving "none" and "transparent").
 */
export function recolorSvgContent(svgContent: string, color: string): string {
  let out = svgContent
    .replace(/fill="(?!none|transparent)([^"]+)"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none|transparent)([^"]+)"/gi, `stroke="${color}"`)
    .replace(/fill='(?!none|transparent)([^']+)'/gi, `fill='${color}'`)
    .replace(/stroke='(?!none|transparent)([^']+)'/gi, `stroke='${color}'`)
    .replace(/(fill\s*:\s*)(?!none|transparent)([^;}"']+)/gi, `$1${color}`)
    .replace(/(stroke\s*:\s*)(?!none|transparent)([^;}"']+)/gi, `$1${color}`);

  if (!/<svg\b[^>]*\bfill\s*=/i.test(out)) {
    out = out.replace(/<svg\b/i, `<svg fill="${color}"`);
  }
  return out;
}

export function svgToDataUri(svgContent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgContent)}`;
}

/**
 * Pick a high-contrast default typo color based on the spread's background luminance.
 */
export function getContrastingTypoColor(backgroundColor: string): string {
  const clean = backgroundColor.replace('#', '').trim();
  let r = 255;
  let g = 255;
  let b = 255;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    const pr = parseInt(clean.slice(0, 2), 16);
    const pg = parseInt(clean.slice(2, 4), 16);
    const pb = parseInt(clean.slice(4, 6), 16);
    r = Number.isNaN(pr) ? 255 : pr;
    g = Number.isNaN(pg) ? 255 : pg;
    b = Number.isNaN(pb) ? 255 : pb;
  }
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45 ? '#FFFFFF' : '#1F1F24';
}

/**
 * Compute a smart initial position for a newly added typo so it lands inside a template textZone
 * (if available and off-gutter) or staggers cleanly without stacking on previous typos.
 */
export function getSmartTypoPosition(
  existingLayers: TypoLayer[],
  textZones?: TextZone[]
): { x: number; y: number } {
  const count = existingLayers.length;
  if (textZones && textZones.length > 0 && count < textZones.length) {
    const zone = textZones[count];
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    // Avoid spawning directly on the center fold (45..55%)
    const safeX = cx > 42 && cx < 58 ? 26 : cx;
    return { x: Math.round(safeX * 10) / 10, y: Math.round(cy * 10) / 10 };
  }

  // Stagger safely across left/right pages away from the center gutter
  const candidates = [
    { x: 25, y: 80 },
    { x: 75, y: 20 },
    { x: 25, y: 20 },
    { x: 75, y: 80 },
    { x: 25, y: 50 },
    { x: 75, y: 50 },
  ];
  const base = candidates[count % candidates.length];
  const cycle = Math.floor(count / candidates.length);
  return {
    x: base.x,
    y: Math.max(10, Math.min(90, base.y + cycle * 6)),
  };
}

/**
 * Estimate normalized axis-aligned bounding box (0..100 % of spread) for a TypoLayer,
 * accounting for rotation so rotated elements are checked accurately against the gutter zone.
 */
export function getTypoNormalizedBounds(
  layer: TypoLayer,
  spreadAspect = 2
): {
  left: number;
  right: number;
  top: number;
  bottom: number;
} {
  const scale = Math.max(0.2, layer.scale);
  let halfW = 11 * scale;
  let halfH = 4 * scale;

  if (layer.type === 'text') {
    const len = Math.max(4, (layer.text ?? layer.name).length);
    halfW = Math.min(28, Math.max(6, len * 0.75 * scale * ((layer.fontSize ?? 28) / 28)));
    halfH = Math.max(2.5, 3.2 * scale * ((layer.fontSize ?? 28) / 28));
  } else if (layer.type === 'svg') {
    halfW = 13 * scale;
    halfH = 3.8 * scale;
  } else if (layer.type === 'png') {
    halfW = 10 * scale;
    halfH = 6 * scale;
  }

  const rad = ((layer.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  // Convert normalized % into physical square space before rotating, then project back to %
  const physHalfW = halfW * spreadAspect;
  const physHalfH = halfH;
  const rotHalfW = (physHalfW * cos + physHalfH * sin) / Math.max(0.1, spreadAspect);
  const rotHalfH = physHalfW * sin + physHalfH * cos;

  return {
    left: layer.x - rotHalfW,
    right: layer.x + rotHalfW,
    top: layer.y - rotHalfH,
    bottom: layer.y + rotHalfH,
  };
}

/**
 * Returns true if the typo layer overlaps the center gutterWarningMm zone.
 */
export function isTypoTouchingGutter(layer: TypoLayer, preset: AlbumPreset): boolean {
  const gutterHalfPercent = ((preset.gutterWarningMm / 10) / preset.spreadWidth) * 100;
  const zoneLeft = 50 - gutterHalfPercent;
  const zoneRight = 50 + gutterHalfPercent;
  const spreadAspect = preset.spreadWidth / Math.max(1, preset.spreadHeight);
  const bounds = getTypoNormalizedBounds(layer, spreadAspect);
  return bounds.right > zoneLeft && bounds.left < zoneRight;
}

export function createTypoFromPreset(
  item: TypoPresetItem,
  options?: { color?: string; x?: number; y?: number }
): TypoLayer {
  return {
    id: `typo_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: item.name,
    type: 'svg',
    svgContent: item.svgContent,
    color: options?.color ?? '#1F1F24',
    x: options?.x ?? 26,
    y: options?.y ?? 80,
    scale: 1,
    rotation: 0,
    opacity: 1,
    anchor: 'center',
  };
}
