import type { AlbumPreset, TypoLayer } from '@/types/album';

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
 * Recolor an SVG string by replacing fill/stroke hex colors (preserving "none" and "transparent").
 */
export function recolorSvgContent(svgContent: string, color: string): string {
  return svgContent
    .replace(/fill="(?!none|transparent)([^"]+)"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none|transparent)([^"]+)"/gi, `stroke="${color}"`)
    .replace(/fill='(?!none|transparent)([^']+)'/gi, `fill='${color}'`)
    .replace(/stroke='(?!none|transparent)([^']+)'/gi, `stroke='${color}'`);
}

export function svgToDataUri(svgContent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgContent)}`;
}

/**
 * Estimate normalized bounding box (0..100 % of spread) for a TypoLayer
 * to check whether it collides with the center gutterWarningMm zone.
 */
export function getTypoNormalizedBounds(layer: TypoLayer): {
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

  return {
    left: layer.x - halfW,
    right: layer.x + halfW,
    top: layer.y - halfH,
    bottom: layer.y + halfH,
  };
}

/**
 * Returns true if the typo layer overlaps the center gutterWarningMm zone.
 */
export function isTypoTouchingGutter(layer: TypoLayer, preset: AlbumPreset): boolean {
  const gutterHalfPercent = ((preset.gutterWarningMm / 10) / preset.spreadWidth) * 100;
  const zoneLeft = 50 - gutterHalfPercent;
  const zoneRight = 50 + gutterHalfPercent;
  const bounds = getTypoNormalizedBounds(layer);
  return bounds.right > zoneLeft && bounds.left < zoneRight;
}

export function createTypoFromPreset(item: TypoPresetItem): TypoLayer {
  return {
    id: `typo_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: item.name,
    type: 'svg',
    svgContent: item.svgContent,
    color: '#1F1F24',
    x: 26, // Place safely on left page by default (avoids gutter!)
    y: 80,
    scale: 1,
    rotation: 0,
    opacity: 1,
    anchor: 'center',
  };
}
