import React, { useState } from 'react';
import { CheckCircle2, Download, FileImage, FileText, Layers, Loader2, X } from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import { resolveSpreadSlots } from '@/utils/layoutMatcher';
import type { ExportFormat, ExportRequestPayload, ExportResult } from '@/types/electron';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'jpg', label: 'JPG (300 DPI)', desc: 'Chất lượng cao q=95, xuất từng trang đôi', icon: FileImage },
  { id: 'png', label: 'PNG (300 DPI)', desc: 'Không nén mất dữ liệu, sắc nét', icon: FileImage },
  { id: 'pdf', label: 'PDF Print-Ready', desc: 'pdf-lib đúng kích thước cm in ấn', icon: FileText },
  { id: 'psd', label: 'PSD Tách Layer', desc: 'ag-psd: Background, Photo_i, Typo', icon: Layers },
];

export const ExportModal: React.FC<ExportModalProps> = ({ isOpen, onClose }) => {
  const [format, setFormat] = useState<ExportFormat>('jpg');
  const [isExporting, setIsExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const project = useAlbumStore((s) => s.project);
  const templates = useAlbumStore((s) => s.templates);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);

  if (!isOpen) return null;

  const pxW = Math.round((project.preset.spreadWidth / 2.54) * project.preset.dpi);
  const pxH = Math.round((project.preset.spreadHeight / 2.54) * project.preset.dpi);

  const handleRunExport = async () => {
    setResult(null);
    setInfoMsg(null);

    if (!window.albumflow?.isElectron) {
      setInfoMsg(
        'Xuất 300 DPI (sharp / pdf-lib / ag-psd) yêu cầu chạy trong ứng dụng Electron Desktop (npm run build && npm run dev:electron).'
      );
      return;
    }

    const outputDir = await window.albumflow.selectOutputDir();
    if (!outputDir) return;

    setIsExporting(true);
    try {
      const assetsById = new Map(project.assets.map((a) => [a.id, a]));

      const payload: ExportRequestPayload = {
        format,
        outputDir,
        projectName: project.name,
        spreadWidthCm: project.preset.spreadWidth,
        spreadHeightCm: project.preset.spreadHeight,
        dpi: project.preset.dpi,
        spreads: project.spreads.map((sp) => {
          const tpl = templates.find((t) => t.id === sp.templateId);
          const resolvedSlots = resolveSpreadSlots(sp, tpl);
          return {
            index: sp.index,
            backgroundColor: sp.backgroundColor,
            slots: resolvedSlots.map((slot) => {
              const assign = sp.assignments.find((a) => a.slotId === slot.id);
              const asset = assign?.assetId ? assetsById.get(assign.assetId) : undefined;
              return {
                id: slot.id,
                x: slot.resolvedX,
                y: slot.resolvedY,
                w: slot.resolvedW,
                h: slot.resolvedH,
                originalPath: asset?.originalPath ?? null,
                crop: assign?.crop ?? { scale: 1, offsetX: 0, offsetY: 0 },
              };
            }),
            typoLayers: sp.typoLayers.map((t) => ({
              id: t.id,
              name: t.name,
              type: t.type,
              src: t.src,
              svgContent: t.svgContent,
              text: t.text,
              fontFamily: t.fontFamily,
              fontSize: t.fontSize,
              color: t.color,
              x: t.x,
              y: t.y,
              scale: t.scale,
              rotation: t.rotation,
              opacity: t.opacity,
            })),
          };
        }),
      };

      const res = await window.albumflow.exportAlbum(payload);
      setResult(res);
      setStatusMessage(
        res.success
          ? `Xuất ${format.toUpperCase()} thành công: ${res.outputFiles.length} file`
          : `Xuất hoàn tất với ${res.errors.length} lỗi`
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#1E1E22] border border-[#2E2E35] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#2E2E35] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F2F2F5]">Xuất Album In Ấn (300 DPI)</h2>
            <p className="text-[11px] text-[#8B8B95]">
              {project.spreads.length} trang đôi • {project.preset.spreadWidth}×{project.preset.spreadHeight}{' '}
              cm ({pxW}×{pxH} px)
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

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            {FORMAT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isActive = format === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setFormat(opt.id);
                    setResult(null);
                    setInfoMsg(null);
                  }}
                  className={`p-3 rounded-lg border text-left transition-all ${
                    isActive
                      ? 'bg-[#D4A853]/15 border-[#D4A853] text-[#F2F2F5]'
                      : 'bg-[#121214] border-[#2E2E35] text-[#C8C8D2] hover:border-[#4B4B56]'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-[#D4A853]' : 'text-[#8B8B95]'}`} />
                    <span className="text-xs font-semibold">{opt.label}</span>
                  </div>
                  <p className="text-[10px] text-[#8B8B95] leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {infoMsg && (
            <div className="p-3 rounded-md bg-[#D4A853]/10 border border-[#D4A853]/40 text-xs text-[#F3D792]">
              {infoMsg}
            </div>
          )}

          {result && (
            <div
              className={`p-3 rounded-md border text-xs space-y-1 ${
                result.success
                  ? 'bg-[#22C55E]/10 border-[#22C55E]/40 text-[#86EFAC]'
                  : 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                {result.success
                  ? `Đã xuất thành công ${result.outputFiles.length} file!`
                  : `Xuất hoàn tất (${result.outputFiles.length} thành công, ${result.errors.length} lỗi)`}
              </div>
              {result.outputFiles.slice(0, 3).map((file) => (
                <div key={file} className="text-[10px] opacity-85 truncate">
                  • {file}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2E2E35] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs font-medium text-[#C8C8D2] hover:bg-[#26262B]"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handleRunExport}
            disabled={isExporting}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#E5BC6A] text-[#121214] text-xs font-semibold disabled:opacity-50"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang xuất 300 DPI...
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                Chọn thư mục & Xuất
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
