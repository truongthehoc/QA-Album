import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import type Konva from 'konva';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Crop,
  Hand,
  ImageOff,
  Maximize2,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import {
  computeEffectiveDpi,
  resolveSpreadSlots,
  resolveTextZones,
  type EffectiveSlot,
} from '@/utils/layoutMatcher';
import { isTypoTouchingGutter, recolorSvgContent, svgToDataUri } from '@/utils/typoLibrary';
import type { AlbumPreset, CropState, PhotoAsset, TypoLayer } from '@/types/album';

const LOW_DPI_THRESHOLD = 180;
const SNAP_THRESHOLD_PCT = 1.2;

function useHtmlImage(src: string | null): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!src) {
      setImage(null);
      return;
    }
    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setImage(img);
    };
    img.onerror = () => {
      if (!cancelled) setImage(null);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return image;
}

interface SnapGuides {
  vertical: number | null; // 0..100%
  horizontal: number | null; // 0..100%
}

function snapValue(val: number, targets: number[]): { snapped: number; guide: number | null } {
  for (const t of targets) {
    if (Math.abs(val - t) <= SNAP_THRESHOLD_PCT) {
      return { snapped: t, guide: t };
    }
  }
  return { snapped: val, guide: null };
}

interface SlotNodeProps {
  slot: EffectiveSlot;
  asset: PhotoAsset | null;
  crop: CropState;
  preset: AlbumPreset;
  spreadW: number;
  spreadH: number;
  isSelected: boolean;
  isCropping: boolean;
  isDropTarget: boolean;
  isSwapSource: boolean;
  isSwapMode: boolean;
  canDragSlot: boolean;
  snapTargetsX: number[];
  snapTargetsY: number[];
  onSelect: () => void;
  onStartCrop: () => void;
  onCommitHistory: () => void;
  onUpdateCrop: (patch: Partial<CropState>, recordHistory?: boolean) => void;
  onMoveSlot: (resolvedX: number, resolvedY: number) => void;
  onSnapGuidesChange: (guides: SnapGuides) => void;
}

const SlotNode: React.FC<SlotNodeProps> = ({
  slot,
  asset,
  crop,
  preset,
  spreadW,
  spreadH,
  isSelected,
  isCropping,
  isDropTarget,
  isSwapSource,
  isSwapMode,
  canDragSlot,
  snapTargetsX,
  snapTargetsY,
  onSelect,
  onStartCrop,
  onCommitHistory,
  onUpdateCrop,
  onMoveSlot,
  onSnapGuidesChange,
}) => {
  const img = useHtmlImage(asset?.thumbPath ?? null);

  const sx = (slot.resolvedX / 100) * spreadW;
  const sy = (slot.resolvedY / 100) * spreadH;
  const sw = (slot.resolvedW / 100) * spreadW;
  const sh = (slot.resolvedH / 100) * spreadH;

  const effectiveDpi = useMemo(() => {
    if (!asset) return null;
    return computeEffectiveDpi(asset, slot, preset, crop);
  }, [asset, slot, preset, crop]);

  const isLowDpi = effectiveDpi !== null && effectiveDpi < LOW_DPI_THRESHOLD;

  // Compute cover-fit base dimensions inside the slot
  const drawMetrics = useMemo(() => {
    if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return null;
    }
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const slotRatio = sw / Math.max(1, sh);
    let baseW = sw;
    let baseH = sh;
    if (imgRatio > slotRatio) {
      baseH = sh;
      baseW = sh * imgRatio;
    } else {
      baseW = sw;
      baseH = sw / imgRatio;
    }

    const scale = Math.max(1, Math.min(4, crop.scale));
    const renderW = baseW * scale;
    const renderH = baseH * scale;
    const overflowX = Math.max(0, renderW - sw);
    const overflowY = Math.max(0, renderH - sh);

    const clampedOffX = Math.max(-0.5, Math.min(0.5, crop.offsetX));
    const clampedOffY = Math.max(-0.5, Math.min(0.5, crop.offsetY));

    const drawX = (sw - renderW) / 2 + clampedOffX * overflowX;
    const drawY = (sh - renderH) / 2 + clampedOffY * overflowY;

    return { renderW, renderH, drawX, drawY, overflowX, overflowY };
  }, [img, sw, sh, crop.scale, crop.offsetX, crop.offsetY]);

  const handleImageDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    if (!isCropping || !drawMetrics) return;
    e.cancelBubble = true;
    const node = e.target;
    const newX = node.x();
    const newY = node.y();

    const minX = sw - drawMetrics.renderW;
    const minY = sh - drawMetrics.renderH;
    const clampedX = Math.max(minX, Math.min(0, newX));
    const clampedY = Math.max(minY, Math.min(0, newY));

    node.x(clampedX);
    node.y(clampedY);

    const centerX = (sw - drawMetrics.renderW) / 2;
    const centerY = (sh - drawMetrics.renderH) / 2;
    const nextOffX = drawMetrics.overflowX > 0.5 ? (clampedX - centerX) / drawMetrics.overflowX : 0;
    const nextOffY = drawMetrics.overflowY > 0.5 ? (clampedY - centerY) / drawMetrics.overflowY : 0;

    onUpdateCrop({ offsetX: nextOffX, offsetY: nextOffY }, false);
  };

  const borderColor = isCropping
    ? '#22C55E'
    : isSwapSource
      ? '#38BDF8'
      : isSwapMode
        ? '#38BDF8'
        : isDropTarget || isSelected
          ? '#D4A853'
          : 'transparent';

  return (
    <Group
      x={sx}
      y={sy}
      draggable={canDragSlot && isSelected && !isCropping && !isSwapMode}
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDblClick={(e) => {
        e.cancelBubble = true;
        if (asset && !isSwapMode) onStartCrop();
      }}
      onDragStart={(e) => {
        if (e.target !== e.currentTarget) return;
        e.cancelBubble = true;
        onCommitHistory();
      }}
      onDragMove={(e) => {
        if (e.target !== e.currentTarget) return;
        const rawX = Math.max(0, Math.min(100 - slot.resolvedW, (e.target.x() / spreadW) * 100));
        const rawY = Math.max(0, Math.min(100 - slot.resolvedH, (e.target.y() / spreadH) * 100));

        // Snap left edge or right edge to safe margins / center
        const snapL = snapValue(rawX, snapTargetsX);
        const snapR = snapValue(rawX + slot.resolvedW, snapTargetsX);
        let finalX = rawX;
        let guideX: number | null = null;
        if (snapL.guide !== null) {
          finalX = snapL.snapped;
          guideX = snapL.guide;
        } else if (snapR.guide !== null) {
          finalX = snapR.snapped - slot.resolvedW;
          guideX = snapR.guide;
        }

        const snapT = snapValue(rawY, snapTargetsY);
        const snapB = snapValue(rawY + slot.resolvedH, snapTargetsY);
        let finalY = rawY;
        let guideY: number | null = null;
        if (snapT.guide !== null) {
          finalY = snapT.snapped;
          guideY = snapT.guide;
        } else if (snapB.guide !== null) {
          finalY = snapB.snapped - slot.resolvedH;
          guideY = snapB.guide;
        }

        e.target.x((finalX / 100) * spreadW);
        e.target.y((finalY / 100) * spreadH);
        onSnapGuidesChange({ vertical: guideX, horizontal: guideY });
      }}
      onDragEnd={(e) => {
        if (e.target !== e.currentTarget) return;
        const finalX = Math.max(0, Math.min(100 - slot.resolvedW, (e.target.x() / spreadW) * 100));
        const finalY = Math.max(0, Math.min(100 - slot.resolvedH, (e.target.y() / spreadH) * 100));
        onSnapGuidesChange({ vertical: null, horizontal: null });
        onMoveSlot(finalX, finalY);
      }}
    >
      {/* Slot background */}
      <Rect
        x={0}
        y={0}
        width={sw}
        height={sh}
        fill={asset ? '#1E1E22' : '#E9E9EE'}
        stroke={asset ? 'transparent' : '#C6C6D0'}
        strokeWidth={asset ? 0 : 1}
        dash={asset ? undefined : [5, 4]}
      />

      {/* Clipped image area */}
      {img && drawMetrics && (
        <Group clipX={0} clipY={0} clipWidth={sw} clipHeight={sh}>
          <KonvaImage
            image={img}
            x={drawMetrics.drawX}
            y={drawMetrics.drawY}
            width={drawMetrics.renderW}
            height={drawMetrics.renderH}
            draggable={isCropping}
            onDragStart={(e) => {
              e.cancelBubble = true;
              onCommitHistory();
            }}
            onDragMove={handleImageDragMove}
            onDragEnd={handleImageDragMove}
          />
        </Group>
      )}

      {/* Empty placeholder label */}
      {!asset && (
        <Text
          x={0}
          y={sh / 2 - 14}
          width={sw}
          text={`Kéo ảnh vào đây\n(${slot.orientation.toUpperCase()})`}
          fontSize={Math.max(10, Math.min(13, sw * 0.06))}
          fill="#6E6E78"
          align="center"
          lineHeight={1.4}
          listening={false}
        />
      )}

      {/* Low DPI print warning badge */}
      {isLowDpi && !isCropping && (
        <Group x={6} y={6} listening={false}>
          <Rect width={74} height={18} rx={4} fill="rgba(239,68,68,0.9)" />
          <Text
            x={0}
            y={4}
            width={74}
            text={`DPI thấp (${effectiveDpi})`}
            fontSize={9}
            fill="#FFFFFF"
            fontStyle="bold"
            align="center"
          />
        </Group>
      )}

      {/* Selection / Crop / Swap / Drop highlight border */}
      {(isSelected || isCropping || isDropTarget || isSwapMode) && (
        <Rect
          x={0}
          y={0}
          width={sw}
          height={sh}
          stroke={borderColor}
          strokeWidth={isCropping || isSwapSource ? 2.5 : isSwapMode ? 1.5 : 2}
          dash={isCropping || (isSwapMode && !isSwapSource) ? [6, 4] : undefined}
          listening={false}
        />
      )}

      {/* Crop mode hint with generous pill width */}
      {isCropping && (
        <Group x={6} y={6} listening={false}>
          <Rect width={166} height={22} rx={4} fill="rgba(18,18,20,0.88)" />
          <Text
            x={8}
            y={5}
            text="Kéo để căn • Lăn để zoom"
            fontSize={10.5}
            fill="#22C55E"
            fontStyle="bold"
          />
        </Group>
      )}
    </Group>
  );
};

interface TypoNodeProps {
  layer: TypoLayer;
  preset: AlbumPreset;
  spreadW: number;
  spreadH: number;
  isSelected: boolean;
  canDrag: boolean;
  snapTargetsX: number[];
  snapTargetsY: number[];
  onSelect: () => void;
  onCommitHistory: () => void;
  onMove: (xPercent: number, yPercent: number) => void;
  onTransformCommit: (patch: Partial<TypoLayer>) => void;
  onSnapGuidesChange: (guides: SnapGuides) => void;
}

const TypoNode: React.FC<TypoNodeProps> = ({
  layer,
  preset,
  spreadW,
  spreadH,
  isSelected,
  canDrag,
  snapTargetsX,
  snapTargetsY,
  onSelect,
  onCommitHistory,
  onMove,
  onTransformCommit,
  onSnapGuidesChange,
}) => {
  const groupRef = useRef<Konva.Group | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);

  const imageSrc = useMemo(() => {
    if (layer.type === 'svg' && layer.svgContent) {
      return svgToDataUri(recolorSvgContent(layer.svgContent, layer.color));
    }
    if (layer.type === 'png' && layer.src) {
      return layer.src;
    }
    return null;
  }, [layer.type, layer.svgContent, layer.src, layer.color]);

  const img = useHtmlImage(imageSrc);
  const touchesGutter = isTypoTouchingGutter(layer, preset);

  useEffect(() => {
    if (isSelected && trRef.current && groupRef.current) {
      trRef.current.nodes([groupRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [isSelected, layer.scale, layer.rotation, layer.text, img]);

  const lx = (layer.x / 100) * spreadW;
  const ly = (layer.y / 100) * spreadH;

  // Compute display box size scaled to spreadWidth
  const baseScaleFactor = spreadW / 800;
  let boxW = 240 * baseScaleFactor * layer.scale;
  let boxH = 70 * baseScaleFactor * layer.scale;
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const ratio = img.naturalWidth / img.naturalHeight;
    boxW = (layer.type === 'svg' ? 210 : 160) * baseScaleFactor * layer.scale;
    boxH = boxW / ratio;
  } else if (layer.type === 'text') {
    const fontSize = Math.max(12, (layer.fontSize ?? 30) * baseScaleFactor * layer.scale);
    boxW = Math.max(120, (layer.text ?? layer.name).length * fontSize * 0.62);
    boxH = fontSize * 1.45;
  }

  const strokeColor = touchesGutter ? '#EF4444' : isSelected ? '#D4A853' : 'transparent';

  return (
    <>
      <Group
        ref={groupRef}
        x={lx}
        y={ly}
        rotation={layer.rotation}
        opacity={layer.opacity}
        draggable={canDrag}
        onClick={(e) => {
          e.cancelBubble = true;
          onSelect();
        }}
        onDragStart={(e) => {
          e.cancelBubble = true;
          onSelect();
          onCommitHistory();
        }}
        onDragMove={(e) => {
          const rawX = Math.max(0, Math.min(100, (e.target.x() / spreadW) * 100));
          const rawY = Math.max(0, Math.min(100, (e.target.y() / spreadH) * 100));
          const sx = snapValue(rawX, snapTargetsX);
          const sy = snapValue(rawY, snapTargetsY);
          e.target.x((sx.snapped / 100) * spreadW);
          e.target.y((sy.snapped / 100) * spreadH);
          onSnapGuidesChange({ vertical: sx.guide, horizontal: sy.guide });
          onMove(sx.snapped, sy.snapped);
        }}
        onDragEnd={() => {
          onSnapGuidesChange({ vertical: null, horizontal: null });
        }}
        onTransformStart={() => {
          onCommitHistory();
        }}
        onTransformEnd={() => {
          const node = groupRef.current;
          if (!node) return;
          const scaleFactor = Math.max(node.scaleX(), node.scaleY());
          const nextScale = Math.max(0.4, Math.min(2.5, layer.scale * scaleFactor));
          const nextRotation = Math.round(node.rotation());
          const nextX = Math.max(0, Math.min(100, (node.x() / spreadW) * 100));
          const nextY = Math.max(0, Math.min(100, (node.y() / spreadH) * 100));
          node.scaleX(1);
          node.scaleY(1);
          onTransformCommit({
            scale: Math.round(nextScale * 100) / 100,
            rotation: nextRotation,
            x: nextX,
            y: nextY,
          });
        }}
      >
        {layer.type === 'text' ? (
          <Text
            x={-boxW / 2}
            y={-boxH / 2}
            width={boxW}
            height={boxH}
            text={layer.text ?? layer.name}
            fontFamily={layer.fontFamily ?? 'Georgia, serif'}
            fontSize={Math.max(12, (layer.fontSize ?? 30) * baseScaleFactor * layer.scale)}
            fill={layer.color}
            align="center"
            verticalAlign="middle"
          />
        ) : img ? (
          <KonvaImage
            image={img}
            x={-boxW / 2}
            y={-boxH / 2}
            width={boxW}
            height={boxH}
          />
        ) : null}

        {(isSelected || touchesGutter) && (
          <Rect
            x={-boxW / 2 - 4}
            y={-boxH / 2 - 4}
            width={boxW + 8}
            height={boxH + 8}
            stroke={strokeColor}
            strokeWidth={touchesGutter ? 2 : 1.5}
            dash={touchesGutter ? [5, 3] : undefined}
            listening={false}
          />
        )}

        {touchesGutter && (
          <Group x={-48} y={-boxH / 2 - 22} listening={false}>
            <Rect width={96} height={16} rx={3} fill="#EF4444" />
            <Text
              x={0}
              y={3}
              width={96}
              text="CHẠM GÁY!"
              fontSize={9}
              fill="#FFFFFF"
              fontStyle="bold"
              align="center"
            />
          </Group>
        )}
      </Group>

      {isSelected && (
        <Transformer
          ref={trRef}
          rotateEnabled
          keepRatio
          enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
          borderStroke="#D4A853"
          anchorStroke="#D4A853"
          anchorFill="#1E1E22"
          anchorSize={8}
          anchorCornerRadius={2}
          boundBoxFunc={(oldBox, newBox) => {
            if (newBox.width < 30 || newBox.height < 14) return oldBox;
            return newBox;
          }}
        />
      )}
    </>
  );
};

export const SpreadCanvas: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 900, height: 520 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanTool, setIsPanTool] = useState(false);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const panDragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const [showGuides, setShowGuides] = useState(true);
  const [dropHoverSlotId, setDropHoverSlotId] = useState<string | null>(null);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [swapSourceSlotId, setSwapSourceSlotId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuides>({ vertical: null, horizontal: null });

  const preset = useAlbumStore((s) => s.project.preset);
  const assets = useAlbumStore((s) => s.project.assets);
  const templates = useAlbumStore((s) => s.templates);
  const activeSpread = useAlbumStore((s) =>
    s.project.spreads.find((sp) => sp.id === s.project.activeSpreadId)
  );
  const selectedSlotId = useAlbumStore((s) => s.selectedSlotId);
  const selectedTypoId = useAlbumStore((s) => s.selectedTypoId);
  const croppingSlotId = useAlbumStore((s) => s.croppingSlotId);

  const setSelectedSlotId = useAlbumStore((s) => s.setSelectedSlotId);
  const setSelectedTypoId = useAlbumStore((s) => s.setSelectedTypoId);
  const setCroppingSlotId = useAlbumStore((s) => s.setCroppingSlotId);
  const assignAssetToSlot = useAlbumStore((s) => s.assignAssetToSlot);
  const swapSlotAssets = useAlbumStore((s) => s.swapSlotAssets);
  const addSlot = useAlbumStore((s) => s.addSlot);
  const removeSlot = useAlbumStore((s) => s.removeSlot);
  const updateSlotGeometry = useAlbumStore((s) => s.updateSlotGeometry);
  const updateSlotCrop = useAlbumStore((s) => s.updateSlotCrop);
  const resetSlotCrop = useAlbumStore((s) => s.resetSlotCrop);
  const updateTypoLayer = useAlbumStore((s) => s.updateTypoLayer);
  const commitHistory = useAlbumStore((s) => s.commitHistory);

  const isPanMode = isPanTool || isSpaceHeld;

  // Spacebar temporary pan mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpaceHeld(true);
      }
      if (e.key === 'Escape') {
        setSwapSourceSlotId(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false);
        panDragRef.current.active = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Cancel swap mode when switching spread
  useEffect(() => {
    setSwapSourceSlotId(null);
  }, [activeSpread?.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setStageSize({ width: w, height: h });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const template = useMemo(
    () => templates.find((t) => t.id === activeSpread?.templateId),
    [templates, activeSpread?.templateId]
  );

  const effectiveSlots = useMemo(
    () => (activeSpread ? resolveSpreadSlots(activeSpread, template) : []),
    [activeSpread, template]
  );

  const textZones = useMemo(
    () => (activeSpread ? resolveTextZones(activeSpread, template) : []),
    [activeSpread, template]
  );

  const assetsById = useMemo(() => {
    const map = new Map<string, PhotoAsset>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  // Fit spread cleanly inside viewport
  const spreadMetrics = useMemo(() => {
    const padX = 56;
    const padY = 58;
    const availW = Math.max(200, stageSize.width - padX * 2);
    const availH = Math.max(150, stageSize.height - padY * 2);
    const aspect = preset.spreadWidth / Math.max(1, preset.spreadHeight);

    let fitW = availW;
    let fitH = fitW / aspect;
    if (fitH > availH) {
      fitH = availH;
      fitW = fitH * aspect;
    }

    const width = fitW * zoom;
    const height = fitH * zoom;
    const x = (stageSize.width - width) / 2 + pan.x;
    const y = (stageSize.height - height) / 2 + pan.y;

    return { width, height, x, y, fitW, fitH };
  }, [stageSize, preset.spreadWidth, preset.spreadHeight, zoom, pan]);

  const croppingAssignment = useMemo(() => {
    if (!activeSpread || !croppingSlotId) return null;
    return activeSpread.assignments.find((a) => a.slotId === croppingSlotId) ?? null;
  }, [activeSpread, croppingSlotId]);

  const selectedSlotAssignment = useMemo(() => {
    if (!activeSpread || !selectedSlotId) return null;
    return activeSpread.assignments.find((a) => a.slotId === selectedSlotId) ?? null;
  }, [activeSpread, selectedSlotId]);

  const selectedSlotHasAsset = Boolean(selectedSlotAssignment?.assetId);

  const safeMarginPctX = ((preset.safeMarginMm / 10) / preset.spreadWidth) * 100;
  const safeMarginPctY = ((preset.safeMarginMm / 10) / preset.spreadHeight) * 100;

  const snapTargetsX = useMemo(
    () => [0, safeMarginPctX, 25, 50, 75, 100 - safeMarginPctX, 100],
    [safeMarginPctX]
  );
  const snapTargetsY = useMemo(
    () => [0, safeMarginPctY, 50, 100 - safeMarginPctY, 100],
    [safeMarginPctY]
  );

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const getSpreadPercentFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const localX = clientX - rect.left - spreadMetrics.x;
      const localY = clientY - rect.top - spreadMetrics.y;
      const px = (localX / spreadMetrics.width) * 100;
      const py = (localY / spreadMetrics.height) * 100;
      return { px, py };
    },
    [spreadMetrics]
  );

  const findSlotAtPercent = useCallback(
    (px: number, py: number): EffectiveSlot | null => {
      for (let i = effectiveSlots.length - 1; i >= 0; i--) {
        const s = effectiveSlots[i];
        if (
          px >= s.resolvedX &&
          px <= s.resolvedX + s.resolvedW &&
          py >= s.resolvedY &&
          py <= s.resolvedY + s.resolvedH
        ) {
          return s;
        }
      }
      return null;
    },
    [effectiveSlots]
  );

  const handleMoveSlotResolved = useCallback(
    (slot: EffectiveSlot, resolvedX: number, resolvedY: number) => {
      if (!activeSpread) return;
      const dx = resolvedX - slot.resolvedX;
      const dy = resolvedY - slot.resolvedY;
      const padScale =
        !slot.isBleed && activeSpread.paddingPercent > 0
          ? (100 - activeSpread.paddingPercent * 2) / 100
          : 1;
      const baseDx = (activeSpread.isMirroredX ? -dx : dx) / Math.max(0.1, padScale);
      const baseDy = (activeSpread.isMirroredY ? -dy : dy) / Math.max(0.1, padScale);
      const nextX = Math.max(0, Math.min(100 - slot.w, Math.round((slot.x + baseDx) * 10) / 10));
      const nextY = Math.max(0, Math.min(100 - slot.h, Math.round((slot.y + baseDy) * 10) / 10));
      updateSlotGeometry(slot.id, { x: nextX, y: nextY }, false);
    },
    [activeSpread, updateSlotGeometry]
  );

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    if (croppingSlotId && croppingAssignment) {
      const delta = e.evt.deltaY < 0 ? 0.08 : -0.08;
      const nextScale = Math.max(1, Math.min(4, croppingAssignment.crop.scale + delta));
      updateSlotCrop(croppingSlotId, { scale: nextScale }, false);
      return;
    }

    const factor = e.evt.deltaY < 0 ? 1.08 : 0.92;
    setZoom((prev) => Math.max(0.5, Math.min(3, prev * factor)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPanMode || e.button === 1) {
      e.preventDefault();
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current.active) return;
    const dx = e.clientX - panDragRef.current.startX;
    const dy = e.clientY - panDragRef.current.startY;
    setPan({ x: panDragRef.current.origX + dx, y: panDragRef.current.origY + dy });
  };

  const handlePointerUp = () => {
    panDragRef.current.active = false;
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverCanvas(true);
    const pt = getSpreadPercentFromClient(e.clientX, e.clientY);
    if (!pt) return;
    const hit = findSlotAtPercent(pt.px, pt.py);
    setDropHoverSlotId(hit?.id ?? null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverCanvas(false);
    setDropHoverSlotId(null);

    const assetId = e.dataTransfer.getData('application/x-albumflow-asset');
    if (!assetId) return;

    const pt = getSpreadPercentFromClient(e.clientX, e.clientY);
    if (!pt) return;

    const hit = findSlotAtPercent(pt.px, pt.py);
    if (hit) {
      assignAssetToSlot(hit.id, assetId);
      setSelectedSlotId(hit.id);
    } else if (pt.px >= 0 && pt.px <= 100 && pt.py >= 0 && pt.py <= 100) {
      // Drop into empty canvas area => create a new slot non-destructively!
      addSlot({ x: pt.px, y: pt.py }, assetId);
    }
  };

  if (!activeSpread) return null;

  const bleedX = ((preset.bleedMm / 10) / preset.spreadWidth) * spreadMetrics.width;
  const bleedY = ((preset.bleedMm / 10) / preset.spreadHeight) * spreadMetrics.height;
  const safeMarginX = ((preset.safeMarginMm / 10) / preset.spreadWidth) * spreadMetrics.width;
  const safeMarginY = ((preset.safeMarginMm / 10) / preset.spreadHeight) * spreadMetrics.height;
  const gutterHalfW = ((preset.gutterWarningMm / 10) / preset.spreadWidth) * spreadMetrics.width;

  return (
    <section className="flex-1 flex flex-col bg-[#121214] relative overflow-hidden min-w-0">
      {/* Canvas area */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onDragOver={handleDragOver}
        onDragLeave={() => {
          setIsDragOverCanvas(false);
          setDropHoverSlotId(null);
        }}
        onDrop={handleDrop}
        className={`flex-1 relative overflow-hidden ${
          isPanMode ? 'cursor-grab active:cursor-grabbing' : ''
        } ${isDragOverCanvas ? 'ring-2 ring-inset ring-[#D4A853]/60' : ''}`}
      >
        <Stage
          width={stageSize.width}
          height={stageSize.height}
          onWheel={handleWheel}
          onMouseDown={(e) => {
            if (isPanMode || e.evt.button === 1) return;
            if (e.target === e.target.getStage()) {
              setSelectedSlotId(null);
              setSelectedTypoId(null);
              setCroppingSlotId(null);
              setSwapSourceSlotId(null);
            }
          }}
        >
          <Layer>
            <Group x={spreadMetrics.x} y={spreadMetrics.y}>
              {/* Outer Bleed Guide */}
              {showGuides && preset.bleedMm > 0 && (
                <Rect
                  x={-bleedX}
                  y={-bleedY}
                  width={spreadMetrics.width + bleedX * 2}
                  height={spreadMetrics.height + bleedY * 2}
                  stroke="rgba(245,158,11,0.45)"
                  strokeWidth={1}
                  dash={[3, 3]}
                  listening={false}
                />
              )}

              {/* Spread paper shadow */}
              <Rect
                x={0}
                y={0}
                width={spreadMetrics.width}
                height={spreadMetrics.height}
                fill={activeSpread.backgroundColor}
                shadowColor="rgba(0,0,0,0.6)"
                shadowBlur={24}
                shadowOffsetY={8}
                onClick={() => {
                  if (isPanMode) return;
                  setSelectedSlotId(null);
                  setSelectedTypoId(null);
                  setCroppingSlotId(null);
                  setSwapSourceSlotId(null);
                }}
              />

              {/* Subtle textZones indicator */}
              {showGuides &&
                textZones.map((zone, idx) => (
                  <Rect
                    key={idx}
                    x={(zone.x / 100) * spreadMetrics.width}
                    y={(zone.y / 100) * spreadMetrics.height}
                    width={(zone.w / 100) * spreadMetrics.width}
                    height={(zone.h / 100) * spreadMetrics.height}
                    stroke="rgba(212,168,83,0.45)"
                    strokeWidth={1}
                    dash={[4, 3]}
                    fill="rgba(212,168,83,0.05)"
                    listening={false}
                  />
                ))}

              {/* Photo Slots (already sorted by zIndex via resolveSpreadSlots) */}
              {effectiveSlots.map((slot) => {
                const assignment = activeSpread.assignments.find((a) => a.slotId === slot.id);
                const asset = assignment?.assetId
                  ? assetsById.get(assignment.assetId) ?? null
                  : null;
                const crop = assignment?.crop ?? { scale: 1, offsetX: 0, offsetY: 0 };

                return (
                  <SlotNode
                    key={slot.id}
                    slot={slot}
                    asset={asset}
                    crop={crop}
                    preset={preset}
                    spreadW={spreadMetrics.width}
                    spreadH={spreadMetrics.height}
                    isSelected={selectedSlotId === slot.id}
                    isCropping={croppingSlotId === slot.id}
                    isDropTarget={dropHoverSlotId === slot.id}
                    isSwapSource={swapSourceSlotId === slot.id}
                    isSwapMode={Boolean(swapSourceSlotId)}
                    canDragSlot={!isPanMode}
                    snapTargetsX={snapTargetsX}
                    snapTargetsY={snapTargetsY}
                    onSelect={() => {
                      if (isPanMode) return;
                      if (swapSourceSlotId) {
                        if (swapSourceSlotId !== slot.id) {
                          swapSlotAssets(swapSourceSlotId, slot.id);
                        }
                        setSwapSourceSlotId(null);
                        setSelectedSlotId(slot.id);
                        return;
                      }
                      setSelectedSlotId(slot.id);
                    }}
                    onStartCrop={() => setCroppingSlotId(slot.id)}
                    onCommitHistory={commitHistory}
                    onUpdateCrop={(patch, rec) => updateSlotCrop(slot.id, patch, rec)}
                    onMoveSlot={(rx, ry) => handleMoveSlotResolved(slot, rx, ry)}
                    onSnapGuidesChange={setSnapGuides}
                  />
                );
              })}

              {/* Interactive Typo layers (SVG / PNG / Text) with Transformer */}
              {activeSpread.typoLayers.map((layer) => (
                <TypoNode
                  key={layer.id}
                  layer={layer}
                  preset={preset}
                  spreadW={spreadMetrics.width}
                  spreadH={spreadMetrics.height}
                  isSelected={selectedTypoId === layer.id}
                  canDrag={!isPanMode}
                  snapTargetsX={snapTargetsX}
                  snapTargetsY={snapTargetsY}
                  onSelect={() => {
                    if (isPanMode) return;
                    setSwapSourceSlotId(null);
                    setSelectedTypoId(layer.id);
                  }}
                  onCommitHistory={commitHistory}
                  onMove={(x, y) => updateTypoLayer(layer.id, { x, y }, false)}
                  onTransformCommit={(patch) => updateTypoLayer(layer.id, patch, false)}
                  onSnapGuidesChange={setSnapGuides}
                />
              ))}

              {/* Active magnetic snap lines */}
              {snapGuides.vertical !== null && (
                <Line
                  points={[
                    (snapGuides.vertical / 100) * spreadMetrics.width,
                    0,
                    (snapGuides.vertical / 100) * spreadMetrics.width,
                    spreadMetrics.height,
                  ]}
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  listening={false}
                />
              )}
              {snapGuides.horizontal !== null && (
                <Line
                  points={[
                    0,
                    (snapGuides.horizontal / 100) * spreadMetrics.height,
                    spreadMetrics.width,
                    (snapGuides.horizontal / 100) * spreadMetrics.height,
                  ]}
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  listening={false}
                />
              )}

              {/* Safe margin & gutter warning guides */}
              {showGuides && (
                <>
                  <Rect
                    x={safeMarginX}
                    y={safeMarginY}
                    width={Math.max(0, spreadMetrics.width - safeMarginX * 2)}
                    height={Math.max(0, spreadMetrics.height - safeMarginY * 2)}
                    stroke="rgba(59,130,246,0.4)"
                    strokeWidth={1}
                    dash={[4, 4]}
                    listening={false}
                  />
                  <Rect
                    x={spreadMetrics.width / 2 - gutterHalfW}
                    y={0}
                    width={gutterHalfW * 2}
                    height={spreadMetrics.height}
                    fill="rgba(239,68,68,0.06)"
                    listening={false}
                  />
                  <Line
                    points={[
                      spreadMetrics.width / 2,
                      0,
                      spreadMetrics.width / 2,
                      spreadMetrics.height,
                    ]}
                    stroke="rgba(239,68,68,0.65)"
                    strokeWidth={1.2}
                    dash={[6, 5]}
                    listening={false}
                  />
                </>
              )}
            </Group>
          </Layer>
        </Stage>

        {/* Contextual Crop Toolbar */}
        {croppingSlotId && croppingAssignment && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 bg-[#1E1E22]/95 border border-[#22C55E]/60 rounded-lg px-3 py-1.5 shadow-xl flex items-center gap-3 backdrop-blur-sm z-10">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#22C55E]">
              <Crop className="w-3.5 h-3.5" />
              Chế độ Crop nội bộ
            </span>
            <div className="flex items-center gap-2 text-xs text-[#C8C8D2]">
              <span>Zoom:</span>
              <input
                type="range"
                min={1}
                max={4}
                step={0.05}
                value={croppingAssignment.crop.scale}
                onPointerDown={commitHistory}
                onChange={(e) =>
                  updateSlotCrop(croppingSlotId, { scale: Number(e.target.value) }, false)
                }
                className="w-24 accent-[#22C55E]"
              />
              <span className="w-9 text-right">{croppingAssignment.crop.scale.toFixed(2)}x</span>
            </div>
            <button
              type="button"
              onClick={() => resetSlotCrop(croppingSlotId)}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262B] hover:bg-[#32323A] text-xs text-[#E5E5EB]"
              title="Reset crop"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setCroppingSlotId(null)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#22C55E] text-[#121214] text-xs font-semibold hover:bg-[#34D36E]"
            >
              <Check className="w-3 h-3" />
              Xong
            </button>
          </div>
        )}

        {/* Swap mode banner */}
        {swapSourceSlotId && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 bg-[#0EA5E9]/90 border border-[#7DD3FC]/70 rounded-lg px-3 py-1.5 shadow-xl flex items-center gap-2 text-xs font-semibold text-white z-10">
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Click vào slot khác để hoán đổi ảnh
            <button
              type="button"
              onClick={() => setSwapSourceSlotId(null)}
              className="ml-1 px-1.5 py-0.5 rounded bg-black/25 hover:bg-black/40 text-[11px]"
            >
              Hủy
            </button>
          </div>
        )}

        {/* Gutter warning banner if any typo overlaps center fold */}
        {activeSpread.typoLayers.some((t) => isTypoTouchingGutter(t, preset)) && (
          <div className="absolute top-2.5 left-3 bg-[#EF4444]/90 border border-[#FCA5A5]/60 rounded-lg px-2.5 py-1 shadow-lg flex items-center gap-1.5 text-[11px] font-semibold text-white z-10">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Có Typo chạm vùng gáy ({preset.gutterWarningMm}mm)
          </div>
        )}

        {/* Selected slot quick actions */}
        {selectedSlotId && !croppingSlotId && (
          <div className="absolute top-2.5 right-3 bg-[#1E1E22]/92 border border-[#2E2E35] rounded-lg px-2 py-1.5 shadow-lg flex items-center gap-1.5 z-10">
            {selectedSlotHasAsset && (
              <>
                <button
                  type="button"
                  onClick={() => setCroppingSlotId(selectedSlotId)}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262B] hover:border-[#D4A853] border border-transparent text-[11px] text-[#E5E5EB]"
                  title="Click đúp ảnh để Crop nội bộ"
                >
                  <Crop className="w-3 h-3 text-[#D4A853]" />
                  Crop
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSwapSourceSlotId((cur) =>
                      cur === selectedSlotId ? null : selectedSlotId
                    )
                  }
                  className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                    swapSourceSlotId === selectedSlotId
                      ? 'bg-[#0EA5E9]/20 border-[#38BDF8] text-[#7DD3FC]'
                      : 'bg-[#26262B] border-transparent hover:border-[#38BDF8] text-[#E5E5EB]'
                  }`}
                  title="Hoán đổi ảnh với một slot khác"
                >
                  <ArrowLeftRight className="w-3 h-3 text-[#38BDF8]" />
                  Đổi ảnh
                </button>
                <button
                  type="button"
                  onClick={() => assignAssetToSlot(selectedSlotId, null)}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262B] hover:bg-[#F59E0B]/20 hover:text-[#FBBF24] text-[11px] text-[#C8C8D2]"
                  title="Gỡ ảnh khỏi slot (giữ nguyên khung)"
                >
                  <ImageOff className="w-3 h-3" />
                  Gỡ ảnh
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => removeSlot(selectedSlotId)}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262B] hover:bg-[#EF4444]/20 hover:text-[#EF4444] text-[11px] text-[#C8C8D2]"
              title="Xóa slot đang chọn"
            >
              <Trash2 className="w-3 h-3" />
              Xóa slot
            </button>
          </div>
        )}

        {/* Bottom-right Pan, Zoom & Guide bar */}
        <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-[#1E1E22]/90 border border-[#2E2E35] rounded-lg px-2 py-1 shadow-lg">
          <button
            type="button"
            onClick={() => setIsPanTool((p) => !p)}
            className={`p-1 rounded transition-colors ${
              isPanMode ? 'bg-[#D4A853]/20 text-[#D4A853]' : 'text-[#C8C8D2] hover:bg-[#26262B]'
            }`}
            title="Kéo di chuyển canvas (hoặc giữ phím Space)"
          >
            <Hand className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowGuides((g) => !g)}
            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              showGuides ? 'bg-[#D4A853]/20 text-[#D4A853]' : 'text-[#8B8B95] hover:text-[#F2F2F5]'
            }`}
            title="Hiện/Ẩn đường bù xén (Bleed), vùng an toàn & vạch gáy"
          >
            Lưới & Gáy
          </button>
          <div className="h-4 w-px bg-[#2E2E35]" />
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.15))}
            className="p-1 rounded text-[#C8C8D2] hover:bg-[#26262B]"
            title="Thu nhỏ"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] text-[#C8C8D2] w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, z + 0.15))}
            className="p-1 rounded text-[#C8C8D2] hover:bg-[#26262B]"
            title="Phóng to"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="p-1 rounded text-[#C8C8D2] hover:bg-[#26262B]"
            title="Vừa màn hình"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bottom-left Spread dimension info */}
        <div className="absolute bottom-3 left-3 text-[11px] text-[#8B8B95] bg-[#1E1E22]/85 border border-[#2E2E35] rounded px-2.5 py-1 pointer-events-none">
          Spread #{activeSpread.index + 1} • {preset.spreadWidth}×{preset.spreadHeight} {preset.unit} •{' '}
          {preset.dpi} DPI • Giữ Space để Pan • Click đúp ảnh để Crop
        </div>
      </div>
    </section>
  );
};
