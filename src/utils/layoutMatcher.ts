import type {
  AlbumPreset,
  CropState,
  LayoutTemplate,
  Orientation,
  PhotoAsset,
  SlotDefinition,
  SpreadState,
  TextZone,
} from '@/types/album';

export interface EffectiveSlot extends SlotDefinition {
  /** Resolved slot coordinates in 0..100 % of spread after mirror, padding, and gap */
  resolvedX: number;
  resolvedY: number;
  resolvedW: number;
  resolvedH: number;
}

export interface MatchedLayoutResult {
  template: LayoutTemplate;
  isMirroredX: boolean;
  score: number;
  /** Ordered asset IDs matching template.slots order */
  orderedAssetIds: string[];
}

export function sortSlotsByZIndex<T extends { zIndex?: number }>(slots: T[]): T[] {
  return [...slots].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
}

/**
 * Resolve effective slots from template or overrideSlots, applying mirrorX/mirrorY,
 * paddingPercent, and gapPercent in normalized 0..100 coordinates, sorted by zIndex.
 */
export function resolveSpreadSlots(
  spread: SpreadState,
  template: LayoutTemplate | undefined
): EffectiveSlot[] {
  const baseSlots = sortSlotsByZIndex(spread.overrideSlots ?? template?.slots ?? []);
  const pad = Math.max(0, Math.min(12, spread.paddingPercent));
  const gap = Math.max(0, Math.min(6, spread.gapPercent));

  return baseSlots.map((slot) => {
    let x = slot.x;
    let y = slot.y;
    let w = slot.w;
    let h = slot.h;

    if (spread.isMirroredX) {
      x = 100 - (x + w);
    }
    if (spread.isMirroredY) {
      y = 100 - (y + h);
    }

    // Apply padding around non-bleed edges
    if (!slot.isBleed && pad > 0) {
      const scaleX = (100 - pad * 2) / 100;
      const scaleY = (100 - pad * 2) / 100;
      x = pad + x * scaleX;
      y = pad + y * scaleY;
      w = w * scaleX;
      h = h * scaleY;
    }

    // Apply internal gap (inset edges slightly except true bleed outer edges)
    if (gap > 0) {
      const half = gap / 2;
      const touchesLeft =
        slot.isBleed && (spread.isMirroredX ? slot.x + slot.w >= 99.5 : slot.x <= 0.5);
      const touchesRight =
        slot.isBleed && (spread.isMirroredX ? slot.x <= 0.5 : slot.x + slot.w >= 99.5);
      const touchesTop =
        slot.isBleed && (spread.isMirroredY ? slot.y + slot.h >= 99.5 : slot.y <= 0.5);
      const touchesBottom =
        slot.isBleed && (spread.isMirroredY ? slot.y <= 0.5 : slot.y + slot.h >= 99.5);

      const leftInset = touchesLeft ? 0 : half;
      const rightInset = touchesRight ? 0 : half;
      const topInset = touchesTop ? 0 : half;
      const bottomInset = touchesBottom ? 0 : half;

      x += leftInset;
      y += topInset;
      w = Math.max(4, w - leftInset - rightInset);
      h = Math.max(4, h - topInset - bottomInset);
    }

    return {
      ...slot,
      resolvedX: x,
      resolvedY: y,
      resolvedW: w,
      resolvedH: h,
    };
  });
}

/**
 * Convert a visual canvas drop position (0..100%) back into un-mirrored base slot coordinates
 * so that resolveSpreadSlots places the new slot right under the drop cursor even when mirrored.
 */
export function unmirrorPointForSpread(
  pt: { x: number; y: number },
  spread: Pick<SpreadState, 'isMirroredX' | 'isMirroredY'>
): { x: number; y: number } {
  return {
    x: spread.isMirroredX ? 100 - pt.x : pt.x,
    y: spread.isMirroredY ? 100 - pt.y : pt.y,
  };
}

/**
 * Compute effective print DPI for an asset placed in a resolved slot (accounting for cover-fit + crop zoom).
 */
export function computeEffectiveDpi(
  asset: PhotoAsset,
  slot: Pick<EffectiveSlot, 'resolvedW' | 'resolvedH'>,
  preset: AlbumPreset,
  crop?: CropState
): number {
  const slotWidthInch = ((slot.resolvedW / 100) * preset.spreadWidth) / 2.54;
  const slotHeightInch = ((slot.resolvedH / 100) * preset.spreadHeight) / 2.54;
  if (slotWidthInch <= 0 || slotHeightInch <= 0) return preset.dpi;

  const imgRatio = asset.width / Math.max(1, asset.height);
  const slotRatio = slotWidthInch / slotHeightInch;
  const scale = Math.max(1, crop?.scale ?? 1);

  // Under cover-fit, the limiting dimension is the one fitted exactly to the slot before crop zoom
  const baseDpi =
    imgRatio > slotRatio ? asset.height / slotHeightInch : asset.width / slotWidthInch;

  return Math.round(baseDpi / scale);
}

export function resolveTextZones(
  spread: SpreadState,
  template: LayoutTemplate | undefined
): TextZone[] {
  const zones = template?.textZones ?? [];
  return zones.map((zone) => ({
    ...zone,
    x: spread.isMirroredX ? 100 - (zone.x + zone.w) : zone.x,
    y: spread.isMirroredY ? 100 - (zone.y + zone.h) : zone.y,
    align: spread.isMirroredX
      ? zone.align === 'left'
        ? 'right'
        : zone.align === 'right'
          ? 'left'
          : zone.align
      : zone.align,
  }));
}

/**
 * Compute real aspect ratio of a slot given spread physical aspect ratio (spreadWidth / spreadHeight).
 */
export function getSlotPhysicalRatio(slot: SlotDefinition, spreadAspect: number): number {
  const wNorm = Math.max(0.01, slot.w);
  const hNorm = Math.max(0.01, slot.h);
  return (wNorm / hNorm) * spreadAspect;
}

function orientationScore(
  assetOrientation: Orientation,
  slotOrientation: SlotDefinition['orientation']
): number {
  if (slotOrientation === 'any') return 18;
  if (assetOrientation === slotOrientation) return 30;
  if (assetOrientation === 'square' || slotOrientation === 'square') return 12;
  return -12;
}

function ratioPenalty(assetRatio: number, slotRatio: number): number {
  const diff = Math.max(assetRatio / slotRatio, slotRatio / assetRatio);
  if (diff <= 1.15) return 22;
  if (diff <= 1.35) return 12; // SPEC threshold < 1.35
  if (diff <= 1.6) return -4;
  return -24 * (diff - 1.35);
}

/**
 * Best greedy matching of assets to slots to maximize orientation + aspect ratio compatibility.
 */
export function assignAssetsToSlots(
  assets: PhotoAsset[],
  slots: SlotDefinition[],
  spreadAspect: number
): { orderedAssetIds: string[]; score: number } {
  const remaining = [...assets];
  const orderedAssetIds: string[] = new Array(slots.length).fill('');
  let totalScore = 0;

  // Assign largest / most constrained slots first
  const slotIndices = slots
    .map((slot, index) => ({ slot, index, area: slot.w * slot.h }))
    .sort((a, b) => b.area - a.area);

  for (const { slot, index } of slotIndices) {
    if (remaining.length === 0) break;

    const slotRatio = getSlotPhysicalRatio(slot, spreadAspect);
    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const asset = remaining[i];
      const s =
        orientationScore(asset.orientation, slot.orientation) +
        ratioPenalty(asset.ratio, slotRatio);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    orderedAssetIds[index] = chosen.id;
    totalScore += bestScore;
  }

  return { orderedAssetIds, score: totalScore };
}

/**
 * Score and pick the best LayoutTemplate (with optional mirrorX variant) for a group of photos.
 * When `preferMirrored` is true, asymmetric templates with `allowMirror: true` prefer the mirrored
 * variant to alternate left/right visual rhythm across consecutive spreads.
 */
export function matchBestTemplate(
  assets: PhotoAsset[],
  templates: LayoutTemplate[],
  spreadAspect: number,
  excludeTemplateId?: string,
  preferMirrored = false
): MatchedLayoutResult | null {
  if (templates.length === 0) return null;
  const count = assets.length;

  const exactMatches = templates.filter((t) => t.photoCount === count);
  const candidates =
    exactMatches.length > 0
      ? exactMatches
      : templates.filter((t) => Math.abs(t.photoCount - count) <= 1);
  const pool = candidates.length > 0 ? candidates : templates;

  let best: MatchedLayoutResult | null = null;

  for (const template of pool) {
    const mirrorOptions = template.allowMirror ? [false, true] : [false];
    for (const isMirroredX of mirrorOptions) {
      const { orderedAssetIds, score } = assignAssetsToSlots(
        assets,
        template.slots,
        spreadAspect
      );
      const countBonus =
        template.photoCount === count ? 50 : -Math.abs(template.photoCount - count) * 30;
      const mirrorRhythmBonus =
        template.allowMirror && isMirroredX === preferMirrored ? 1.5 : 0;
      const excludePenalty = template.id === excludeTemplateId && pool.length > 1 ? -40 : 0;
      const finalScore = score + countBonus + mirrorRhythmBonus + excludePenalty;

      if (!best || finalScore > best.score) {
        best = {
          template,
          isMirroredX,
          score: finalScore,
          orderedAssetIds,
        };
      }
    }
  }

  return best;
}

/**
 * Partition unused assets into magazine-style groups of 2–5 photos (fallback to 1 if only 1 left).
 */
export function partitionAssetsForAutoFill(assets: PhotoAsset[]): PhotoAsset[][] {
  const groups: PhotoAsset[][] = [];
  let cursor = 0;
  const pattern = [3, 2, 4, 3, 5, 2];
  let pIdx = 0;

  while (cursor < assets.length) {
    const remaining = assets.length - cursor;
    if (remaining <= 5) {
      if (remaining === 1 && groups.length > 0 && groups[groups.length - 1].length < 5) {
        groups[groups.length - 1].push(assets[cursor]);
      } else {
        groups.push(assets.slice(cursor));
      }
      break;
    }

    let size = pattern[pIdx % pattern.length];
    pIdx++;
    // Avoid leaving a single orphan photo at the end
    if (remaining - size === 1) {
      size = Math.max(2, size - 1);
    }
    groups.push(assets.slice(cursor, cursor + size));
    cursor += size;
  }

  return groups;
}

/**
 * Find next template candidate for Shuffle while keeping the same photo count when possible.
 */
export function getShuffleTemplate(
  currentTemplateId: string,
  targetCount: number,
  templates: LayoutTemplate[]
): LayoutTemplate | null {
  const exact = templates.filter((t) => t.photoCount === targetCount);
  const pool = exact.length > 0 ? exact : templates;
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const currentIdx = pool.findIndex((t) => t.id === currentTemplateId);
  const nextIdx = (currentIdx + 1) % pool.length;
  return pool[nextIdx];
}

/**
 * Generate a new SlotDefinition when the user clicks "+ Slot" or drops an asset into empty canvas area.
 * Preserves existing slots completely untouched in overrideSlots!
 */
export function createAddedSlot(
  existingSlots: SlotDefinition[],
  dropPos?: { x: number; y: number }
): SlotDefinition {
  const id = `slot_custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const maxZ = existingSlots.reduce((acc, s) => Math.max(acc, s.zIndex ?? 0), 0);

  if (dropPos) {
    const w = 22;
    const h = 34;
    const x = Math.max(2, Math.min(100 - w - 2, dropPos.x - w / 2));
    const y = Math.max(2, Math.min(100 - h - 2, dropPos.y - h / 2));
    return {
      id,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      w,
      h,
      orientation: 'portrait',
      zIndex: maxZ + 1,
    };
  }

  // Cascade default placement so the new slot is immediately visible and doesn't hide existing ones
  const step = existingSlots.length % 4;
  const x = Math.min(72, 10 + step * 18);
  const y = Math.min(60, 12 + (step % 2) * 18);
  return {
    id,
    x,
    y,
    w: 22,
    h: 36,
    orientation: 'portrait',
    zIndex: maxZ + 1,
  };
}
