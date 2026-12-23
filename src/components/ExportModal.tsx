import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileImage,
  FileText,
  FolderOpen,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import { useLicenseStore } from '@/store/useLicenseStore';
import { resolveSpreadSlots } from '@/utils/layoutMatcher';
import type {
  ExportFormat,
  ExportProgress,
  ExportRequestPayload,
  ExportResult,
} from '@/types/electron';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenLicense: () => void;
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

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  onOpenLicense,
}) => {
  const [format, setFormat] = useState<ExportFormat>('jpg');
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [includeBleed, setIncludeBleed] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [lastOutputDir, setLastOutputDir] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const project = useAlbumStore((s) => s.project);
  const templates = useAlbumStore((s) => s.templates);
  const setProjectName = useAlbumStore((s) => s.setProjectName);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);
  const license = useLicenseStore((s) => s.license);

  useEffect(() => {
    if (!isOpen || !window.albumflow?.onExportProgress) return;
    return window.albumflow.onExportProgress((p) => {
      setProgress(p);
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const targetSpreads =
    scope === 'current'
      ? project.spreads.filter((s) => s.id === project.activeSpreadId)
      : project.spreads;

  const bleedCm = includeBleed ? project.preset.bleedMm / 10 : 0;
  const totalWidthCm = project.preset.spreadWidth + bleedCm * 2;
  const totalHeightCm = project.preset.spreadHeight + bleedCm * 2;
  const pxW = Math.round((totalWidthCm / 2.54) * project.preset.dpi);
  const pxH = Math.round((totalHeightCm / 2.54) * project.preset.dpi);

  const handleRunExport = async () => {
    setResult(null);
    setInfoMsg(null);
    setProgress(null);

    if (!license.valid) {
      onOpenLicense();
      return;
    }

    if (!window.albumflow?.isElectron) {
      setInfoMsg(
        'Xuất 300 DPI (sharp / pdf-lib / ag-psd) yêu cầu chạy trong ứng dụng Electron Desktop (npm run build && npm run dev:electron).'
      );
      return;
    }

    const outputDir = await window.albumflow.selectOutputDir();
    if (!outputDir) return;
    setLastOutputDir(outputDir);

    setIsExporting(true);
    try {
      const assetsById = new Map(project.assets.map((a) => [a.id, a]));

      const payload: ExportRequestPayload = {
        format,
        outputDir,
        projectName: project.name.trim() || 'AlbumFlow_Project',
        spreadWidthCm: project.preset.spreadWidth,
        spreadHeightCm: project.preset.spreadHeight,
        dpi: project.preset.dpi,
        includeBleed,
        bleedMm: project.preset.bleedMm,
        spreads: targetSpreads.map((sp) => {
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
                isBleed: slot.isBleed,
                zIndex: slot.zIndex,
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
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#F2F2F5]">Xuất Album In Ấn (300 DPI)</h2>
              {license.valid && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#22C55E]/15 border border-[#22C55E]/40 text-[10px] font-semibold text-[#86EFAC]">
                  <ShieldCheck className="w-3 h-3" />
                  {license.plan}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#8B8B95]">
              {targetSpreads.length} trang đôi • {totalWidthCm.toFixed(1)}×{totalHeightCm.toFixed(1)}{' '}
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
          {/* Trial Lock Banner when unlicensed */}
          {!license.valid && (
            <div className="p-3 rounded-lg bg-[#D4A853]/12 border border-[#D4A853]/45 flex items-start gap-2.5 text-xs text-[#F3D792]">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#D4A853]" />
              <div className="space-y-0.5">
                <div className="font-semibold">Cần kích hoạt Key bản quyền để xuất file</div>
                <p className="text-[11px] text-[#F3D792]/85 leading-snug">
                  Chế độ Dùng thử cho phép dàn trang, chỉnh Typo và Preview không giới hạn nhưng khóa xuất file 300 DPI.
                </p>
              </div>
            </div>
          )}

          {/* Project name & export scope */}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[#8B8B95]">Tên dự án / tiền tố file</span>
              <input
                type="text"
                value={project.name}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Album_Cuoi_2026"
                className="w-full bg-[#121214] border border-[#2E2E35] rounded-md px-2.5 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[11px] text-[#8B8B95]">Phạm vi xuất</span>
              <div className="grid grid-cols-2 gap-1 bg-[#121214] border border-[#2E2E35] rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    scope === 'all'
                      ? 'bg-[#D4A853] text-[#121214]'
                      : 'text-[#8B8B95] hover:text-[#F2F2F5]'
                  }`}
                >
                  Tất cả ({project.spreads.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScope('current')}
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    scope === 'current'
                      ? 'bg-[#D4A853] text-[#121214]'
                      : 'text-[#8B8B95] hover:text-[#F2F2F5]'
                  }`}
                >
                  Trang hiện tại
                </button>
              </div>
            </div>
          </div>

          {/* Format cards */}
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

          {/* Bleed option */}
          <label className="flex items-center justify-between bg-[#121214] border border-[#2E2E35] rounded-md px-3 py-2 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-[#E5E5EB]">
                Bao gồm vùng bù xén (Bleed +{project.preset.bleedMm}mm mỗi cạnh)
              </div>
              <div className="text-[10px] text-[#8B8B95]">
                Mở rộng kích thước in và tự kéo dài các khung ảnh tràn viền ra mép cắt
              </div>
            </div>
            <input
              type="checkbox"
              checked={includeBleed}
              onChange={(e) => setIncludeBleed(e.target.checked)}
              className="accent-[#D4A853] w-4 h-4 cursor-pointer"
            />
          </label>

          {/* Progress bar */}
          {isExporting && progress && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[#C8C8D2]">
                <span>Đang render Spread #{progress.spreadIndex + 1}...</span>
                <span>
                  {progress.current}/{progress.total}
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#121214] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#D4A853] transition-all"
                  style={{
                    width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {infoMsg && (
            <div className="p-3 rounded-md bg-[#D4A853]/10 border border-[#D4A853]/40 text-xs text-[#F3D792]">
              {infoMsg}
            </div>
          )}

          {result && (
            <div
              className={`p-3 rounded-md border text-xs space-y-1.5 ${
                result.success
                  ? 'bg-[#22C55E]/10 border-[#22C55E]/40 text-[#86EFAC]'
                  : 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  {result.success ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  {result.success
                    ? `Đã xuất thành công ${result.outputFiles.length} file!`
                    : `Xuất hoàn tất (${result.outputFiles.length} thành công, ${result.errors.length} lỗi)`}
                </div>
                {lastOutputDir && window.albumflow?.openPath && (
                  <button
                    type="button"
                    onClick={() => window.albumflow?.openPath(lastOutputDir)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-black/25 hover:bg-black/40 text-[10px] font-medium text-white shrink-0"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Mở thư mục
                  </button>
                )}
              </div>
              {result.outputFiles.slice(0, 3).map((file) => (
                <div key={file} className="text-[10px] opacity-85 truncate">
                  • {file}
                </div>
              ))}
              {result.errors.length > 0 && (
                <div className="pt-1 border-t border-white/10 space-y-0.5">
                  {result.errors.slice(0, 4).map((e, i) => (
                    <div key={i} className="text-[10px] text-[#FCA5A5] truncate">
                      Lỗi Spread #{e.spreadIndex + 1}: {e.error}
                    </div>
                  ))}
                </div>
              )}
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
          {license.valid ? (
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
          ) : (
            <button
              type="button"
              onClick={onOpenLicense}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#E5BC6A] text-[#121214] text-xs font-semibold"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Kích hoạt Key để Xuất
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
