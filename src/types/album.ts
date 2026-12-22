export type Orientation = 'landscape' | 'portrait' | 'square';

export type SlotOrientation = Orientation | 'any';

export interface PhotoAsset {
  id: string;
  fileName: string;
  originalPath: string;
  thumbPath: string;
  width: number;
  height: number;
  ratio: number;
  orientation: Orientation;
  usedCount: number;
}

export interface AlbumPreset {
  id: string;
  name: string;
  unit: 'cm';
  dpi: number;
  singleWidth: number;
  singleHeight: number;
  spreadWidth: number;
  spreadHeight: number;
  bindingType: 'layflat' | 'gutter';
  bleedMm: number;
  safeMarginMm: number;
  gutterWarningMm: number;
}

export interface SlotDefinition {
  id: string;
  x: number; // 0..100 (% of spread width)
  y: number; // 0..100 (% of spread height)
  w: number; // 0..100
  h: number; // 0..100
  orientation: SlotOrientation;
  isBleed?: boolean;
  zIndex?: number;
}

export interface TextZone {
  x: number;
  y: number;
  w: number;
  h: number;
  align?: 'left' | 'center' | 'right';
}

export interface LayoutTemplate {
  id: string;
  name: string;
  category: string;
  photoCount: number;
  slots: SlotDefinition[];
  textZones?: TextZone[];
  allowMirror?: boolean;
}

export interface CropState {
  scale: number;
  offsetX: number; // normalized -1..1 or fraction relative to overflow
  offsetY: number;
}

export interface SlotAssignment {
  slotId: string;
  assetId: string | null;
  crop: CropState;
}

export interface TypoLayer {
  id: string;
  name: string;
  type: 'svg' | 'png' | 'text';
  src?: string;
  svgContent?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  color: string;
  x: number; // 0..100 (% of spread width)
  y: number; // 0..100 (% of spread height)
  scale: number;
  rotation: number;
  opacity: number;
  anchor: 'top-left' | 'center' | 'top-center' | 'bottom-center' | 'left' | 'right';
}

export interface SpreadState {
  id: string;
  index: number;
  layoutMode: 'auto' | 'manual';
  templateId: string;
  isMirroredX: boolean;
  isMirroredY: boolean;
  gapPercent: number;
  paddingPercent: number;
  backgroundColor: string;
  overrideSlots?: SlotDefinition[];
  assignments: SlotAssignment[];
  typoLayers: TypoLayer[];
}

export interface AlbumProject {
  id: string;
  name: string;
  preset: AlbumPreset;
  assets: PhotoAsset[];
  spreads: SpreadState[];
  activeSpreadId: string;
}

export function getOrientationFromRatio(ratio: number): Orientation {
  if (ratio > 1.12) return 'landscape';
  if (ratio < 0.88) return 'portrait';
  return 'square';
}

export function createDefaultCrop(): CropState {
  return { scale: 1, offsetX: 0, offsetY: 0 };
}
