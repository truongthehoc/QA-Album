import type { LayoutTemplate, SlotDefinition, TextZone } from '@/types/album';

const svgCache = new Map<string, string>();

function orientationBadge(orientation: SlotDefinition['orientation']): string {
  if (orientation === 'landscape') return 'L';
  if (orientation === 'portrait') return 'P';
  if (orientation === 'square') return 'S';
  return 'A';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generate a cached inline SVG string for a LayoutTemplate mini thumbnail.
 * Renders dashed center fold (gáy), L/P/S slot boxes, bleed indicator, and textZones.
 */
export function generateLayoutThumbSvg(
  template: LayoutTemplate,
  options?: { width?: number; height?: number; isMirroredX?: boolean }
): string {
  const width = options?.width ?? 160;
  const height = options?.height ?? 84;
  const isMirroredX = options?.isMirroredX ?? false;
  const cacheKey = `${template.id}_${width}x${height}_${isMirroredX ? 'mx' : 'n'}`;

  const cached = svgCache.get(cacheKey);
  if (cached) return cached;

  const sx = width / 100;
  const sy = height / 100;

  const slotRects = template.slots
    .map((slot) => {
      const rawX = isMirroredX ? 100 - (slot.x + slot.w) : slot.x;
      const x = rawX * sx;
      const y = slot.y * sy;
      const w = slot.w * sx;
      const h = slot.h * sy;
      const fill = slot.isBleed ? '#3B3F4C' : '#2F333D';
      const stroke = slot.isBleed ? '#D4A853' : '#6A7182';
      const label = orientationBadge(slot.orientation);
      const fontSize = Math.max(7, Math.min(12, Math.min(w, h) * 0.42));

      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, w).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}"
          rx="${slot.isBleed ? 0 : 1.5}" fill="${fill}" stroke="${stroke}" stroke-width="0.9" />
        <text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2).toFixed(1)}"
          fill="#E5E7EB" font-family="Inter, system-ui, sans-serif" font-size="${fontSize.toFixed(1)}"
          font-weight="600" text-anchor="middle" dominant-baseline="central">${label}</text>
      `;
    })
    .join('');

  const textZoneRects = (template.textZones ?? [])
    .map((zone: TextZone) => {
      const rawX = isMirroredX ? 100 - (zone.x + zone.w) : zone.x;
      const x = rawX * sx;
      const y = zone.y * sy;
      const w = zone.w * sx;
      const h = zone.h * sy;
      const midY = y + h / 2;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, w).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}"
          rx="1" fill="rgba(212,168,83,0.12)" stroke="#D4A853" stroke-width="0.6" stroke-dasharray="2 1.5" />
        <line x1="${(x + 3).toFixed(1)}" y1="${(midY - 1.5).toFixed(1)}" x2="${(x + w - 3).toFixed(1)}" y2="${(midY - 1.5).toFixed(1)}"
          stroke="#D4A853" stroke-opacity="0.7" stroke-width="0.8" />
        <line x1="${(x + 3).toFixed(1)}" y1="${(midY + 2).toFixed(1)}" x2="${(x + w * 0.65).toFixed(1)}" y2="${(midY + 2).toFixed(1)}"
          stroke="#D4A853" stroke-opacity="0.45" stroke-width="0.8" />
      `;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(template.name)}">
    <rect x="0" y="0" width="${width}" height="${height}" rx="3" fill="#17171B" stroke="#2E2E35" stroke-width="1" />
    ${slotRects}
    ${textZoneRects}
    <line x1="${(width / 2).toFixed(1)}" y1="0" x2="${(width / 2).toFixed(1)}" y2="${height}"
      stroke="#EF4444" stroke-opacity="0.65" stroke-width="0.9" stroke-dasharray="3 2.5" />
  </svg>`;

  svgCache.set(cacheKey, svg);
  return svg;
}

export function generateLayoutThumbDataUri(
  template: LayoutTemplate,
  options?: { width?: number; height?: number; isMirroredX?: boolean }
): string {
  const svg = generateLayoutThumbSvg(template, options);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function clearLayoutThumbCache(): void {
  svgCache.clear();
}
