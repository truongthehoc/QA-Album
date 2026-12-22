import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import { resolveSpreadSlots } from '@/utils/layoutMatcher';
import { isTypoTouchingGutter, recolorSvgContent, svgToDataUri } from '@/utils/typoLibrary';

interface PreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PreviewModal: React.FC<PreviewModalProps> = ({ isOpen, onClose }) => {
  const project = useAlbumStore((s) => s.project);
  const templates = useAlbumStore((s) => s.templates);
  const setActiveSpread = useAlbumStore((s) => s.setActiveSpread);

  if (!isOpen) return null;

  const aspect = project.preset.spreadWidth / Math.max(1, project.preset.spreadHeight);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[90vh] bg-[#1E1E22] border border-[#2E2E35] rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#2E2E35] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-[#F2F2F5]">
              Xem trước toàn bộ Album ({project.spreads.length} trang đôi)
            </h2>
            <p className="text-[11px] text-[#8B8B95]">
              Khổ {project.preset.name} • {project.preset.dpi} DPI • Click vào trang đôi để chỉnh sửa
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#8B8B95] hover:text-[#F2F2F5] hover:bg-[#2A2A32]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Grid of spreads */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {project.spreads.map((spread) => {
              const template = templates.find((t) => t.id === spread.templateId);
              const slots = resolveSpreadSlots(spread, template);
              const isCurrent = spread.id === project.activeSpreadId;
              const hasGutterWarn = spread.typoLayers.some((t) =>
                isTypoTouchingGutter(t, project.preset)
              );

              return (
                <button
                  key={spread.id}
                  type="button"
                  onClick={() => {
                    setActiveSpread(spread.id);
                    onClose();
                  }}
                  className={`group text-left rounded-lg p-2.5 bg-[#121214] border transition-all ${
                    isCurrent
                      ? 'border-[#D4A853] ring-1 ring-[#D4A853]/40'
                      : 'border-[#2E2E35] hover:border-[#D4A853]/70'
                  }`}
                >
                  <div
                    className="relative w-full overflow-hidden rounded-sm shadow-md"
                    style={{
                      aspectRatio: String(aspect),
                      backgroundColor: spread.backgroundColor,
                    }}
                  >
                    {/* Slots */}
                    {slots.map((slot) => {
                      const assignment = spread.assignments.find((a) => a.slotId === slot.id);
                      const asset = assignment?.assetId
                        ? project.assets.find((a) => a.id === assignment.assetId)
                        : undefined;
                      return (
                        <div
                          key={slot.id}
                          className="absolute overflow-hidden"
                          style={{
                            left: `${slot.resolvedX}%`,
                            top: `${slot.resolvedY}%`,
                            width: `${slot.resolvedW}%`,
                            height: `${slot.resolvedH}%`,
                            backgroundColor: asset ? '#1E1E22' : '#E5E5EA',
                          }}
                        >
                          {asset && (
                            <img
                              src={asset.thumbPath}
                              alt={asset.fileName}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Typos */}
                    {spread.typoLayers.map((layer) => {
                      if (layer.type === 'text') {
                        return (
                          <div
                            key={layer.id}
                            className="absolute pointer-events-none whitespace-nowrap text-center"
                            style={{
                              left: `${layer.x}%`,
                              top: `${layer.y}%`,
                              transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale * 0.45})`,
                              color: layer.color,
                              opacity: layer.opacity,
                              fontFamily: layer.fontFamily ?? 'Georgia, serif',
                              fontSize: `${layer.fontSize ?? 28}px`,
                            }}
                          >
                            {layer.text ?? layer.name}
                          </div>
                        );
                      }

                      const src =
                        layer.type === 'svg' && layer.svgContent
                          ? svgToDataUri(recolorSvgContent(layer.svgContent, layer.color))
                          : layer.src;
                      if (!src) return null;

                      return (
                        <img
                          key={layer.id}
                          src={src}
                          alt={layer.name}
                          className="absolute pointer-events-none max-w-[32%]"
                          style={{
                            left: `${layer.x}%`,
                            top: `${layer.y}%`,
                            transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale})`,
                            opacity: layer.opacity,
                          }}
                        />
                      );
                    })}

                    {/* Center fold line */}
                    <div
                      className="absolute inset-y-0 left-1/2 -translate-x-px w-0 border-l border-dashed border-[#EF4444]/60 pointer-events-none"
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#E5E5EB]">
                      Spread #{spread.index + 1}
                      {spread.overrideSlots && (
                        <span className="ml-1.5 text-[10px] text-[#D4A853]">(Custom)</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#8B8B95]">
                      {hasGutterWarn && (
                        <span className="flex items-center gap-0.5 text-[#EF4444]">
                          <AlertTriangle className="w-3 h-3" />
                          Gáy
                        </span>
                      )}
                      <span>
                        {spread.assignments.filter((a) => a.assetId !== null).length}/
                        {slots.length} ảnh
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
