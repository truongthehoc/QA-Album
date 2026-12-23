import React, { useRef } from 'react';
import {
  ArrowUpCircle,
  BookOpen,
  Download,
  Eye,
  FolderOpen,
  KeyRound,
  Redo2,
  Save,
  ShieldCheck,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import { useLicenseStore } from '@/store/useLicenseStore';
import { CURRENT_APP_VERSION, useUpdateStore } from '@/store/useUpdateStore';

interface TopBarProps {
  onOpenPreview: () => void;
  onOpenExport: () => void;
  onOpenLicense: () => void;
  onOpenUpdate: () => void;
  onSaveProject: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenPreview,
  onOpenExport,
  onOpenLicense,
  onOpenUpdate,
  onSaveProject,
}) => {
  const projectFileInputRef = useRef<HTMLInputElement | null>(null);

  const presets = useAlbumStore((s) => s.presets);
  const activePreset = useAlbumStore((s) => s.project.preset);
  const assets = useAlbumStore((s) => s.project.assets);
  const spreads = useAlbumStore((s) => s.project.spreads);
  const historyLen = useAlbumStore((s) => s.history.length);
  const futureLen = useAlbumStore((s) => s.future.length);
  const statusMessage = useAlbumStore((s) => s.statusMessage);
  const license = useLicenseStore((s) => s.license);
  const updateInfo = useUpdateStore((s) => s.updateInfo);

  const setPreset = useAlbumStore((s) => s.setPreset);
  const autoFillUnused = useAlbumStore((s) => s.autoFillUnused);
  const loadProjectJson = useAlbumStore((s) => s.loadProjectJson);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);
  const undo = useAlbumStore((s) => s.undo);
  const redo = useAlbumStore((s) => s.redo);

  const unusedCount = assets.filter((a) => a.usedCount === 0).length;

  const handleOpenProject = async () => {
    if (window.albumflow?.isElectron) {
      const opened = await window.albumflow.openProject();
      if (!opened) return;
      const ok = loadProjectJson(opened.content);
      if (!ok) {
        setStatusMessage('File dự án không hợp lệ hoặc bị hỏng');
      }
      return;
    }
    projectFileInputRef.current?.click();
  };

  const onBrowserProjectFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const ok = loadProjectJson(text);
    if (!ok) {
      setStatusMessage('File dự án không hợp lệ hoặc bị hỏng');
    }
  };

  return (
    <header className="h-[52px] bg-[#1E1E22] border-b border-[#2E2E35] px-3.5 flex items-center justify-between gap-3 shrink-0 overflow-hidden">
      {/* Left: Brand & Preset */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/40 flex items-center justify-center">
            <BookOpen className="w-4 h-4 text-[#D4A853]" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-[#F2F2F5] whitespace-nowrap">
              AlbumFlow Studio
            </div>
            <div className="text-[10px] text-[#8B8B95] uppercase tracking-wider whitespace-nowrap">
              Auto-Layout Engine
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-[#2E2E35] shrink-0" />

        <label className="flex items-center gap-1.5 text-xs text-[#8B8B95] shrink-0">
          <span className="hidden 2xl:inline whitespace-nowrap">Khổ album:</span>
          <select
            value={activePreset.id}
            onChange={(e) => setPreset(e.target.value)}
            title={`Khổ album: ${activePreset.name}`}
            className="bg-[#121214] border border-[#2E2E35] hover:border-[#45454F] rounded-md px-2 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853] w-[205px] xl:w-[240px]"
          >
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Center: Live status / summary */}
      <div className="hidden lg:flex flex-1 min-w-0 items-center justify-center gap-2 text-xs text-[#8B8B95] overflow-hidden px-1">
        <span className="px-2 py-0.5 rounded bg-[#121214] border border-[#2E2E35] text-[#C8C8D2] whitespace-nowrap shrink-0">
          {spreads.length} trang đôi
        </span>
        <span className="px-2 py-0.5 rounded bg-[#121214] border border-[#2E2E35] text-[#C8C8D2] whitespace-nowrap shrink-0">
          {assets.length} ảnh ({unusedCount} chưa dùng)
        </span>
        {statusMessage && (
          <span
            className="text-[#D4A853] truncate min-w-0 max-w-[260px]"
            title={statusMessage}
          >
            • {statusMessage}
          </span>
        )}
      </div>

      {/* Right: Project Save/Open + Undo/Redo + Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center bg-[#121214] border border-[#2E2E35] rounded-md p-0.5">
          <button
            type="button"
            onClick={handleOpenProject}
            title="Mở dự án (.aflow / .json)"
            className="p-1.5 rounded text-[#C8C8D2] hover:bg-[#26262B] hover:text-[#F2F2F5] transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveProject}
            title="Lưu dự án (Ctrl+S)"
            className="p-1.5 rounded text-[#C8C8D2] hover:bg-[#26262B] hover:text-[#F2F2F5] transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
          </button>
        </div>

        <input
          ref={projectFileInputRef}
          type="file"
          accept=".aflow,.json,application/json"
          className="hidden"
          onChange={onBrowserProjectFileChange}
        />

        <div className="flex items-center bg-[#121214] border border-[#2E2E35] rounded-md p-0.5">
          <button
            type="button"
            onClick={undo}
            disabled={historyLen === 0}
            title="Hoàn tác (Ctrl+Z)"
            className="p-1.5 rounded text-[#C8C8D2] hover:bg-[#26262B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={futureLen === 0}
            title="Làm lại (Ctrl+Y)"
            className="p-1.5 rounded text-[#C8C8D2] hover:bg-[#26262B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={autoFillUnused}
          disabled={unusedCount === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#D4A853] text-[#121214] hover:bg-[#E5BC6A] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          title="Tự động chia cụm 2–5 ảnh và chọn layout tối ưu"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Auto-Fill
        </button>

        <button
          type="button"
          onClick={onOpenPreview}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#26262B] border border-[#35353E] text-[#E5E5EB] hover:bg-[#303038] transition-colors whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5" />
          Preview
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#26262B] border border-[#35353E] text-[#E5E5EB] hover:bg-[#303038] transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>

        <button
          type="button"
          onClick={onOpenLicense}
          title={
            license.valid
              ? `Bản quyền ${license.plan} (${license.holder}) — ${license.isLifetime ? 'Vĩnh viễn' : `đến ${license.expiresAt}`}`
              : 'Chế độ Dùng thử — Nhập Key kích hoạt để mở khóa Xuất file'
          }
          className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
            license.valid
              ? 'bg-[#22C55E]/15 border-[#22C55E]/45 text-[#86EFAC] hover:bg-[#22C55E]/25'
              : 'bg-[#D4A853]/15 border-[#D4A853]/45 text-[#F3D792] hover:bg-[#D4A853]/25'
          }`}
        >
          {license.valid ? (
            <>
              <ShieldCheck className="w-3.5 h-3.5 text-[#22C55E]" />
              {license.plan}
            </>
          ) : (
            <>
              <KeyRound className="w-3.5 h-3.5 text-[#D4A853]" />
              Kích hoạt
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenUpdate}
          title={
            updateInfo?.hasUpdate
              ? `Có bản cập nhật mới v${updateInfo.latestVersion} (hiện tại v${CURRENT_APP_VERSION})`
              : `Kiểm tra cập nhật (hiện tại v${CURRENT_APP_VERSION})`
          }
          className={`relative p-1.5 rounded-md border transition-colors ${
            updateInfo?.hasUpdate
              ? 'bg-[#38BDF8]/15 border-[#38BDF8]/50 text-[#7DD3FC] hover:bg-[#38BDF8]/25'
              : 'bg-[#121214] border-[#2E2E35] text-[#8B8B95] hover:text-[#F2F2F5] hover:border-[#45454F]'
          }`}
        >
          <ArrowUpCircle className="w-3.5 h-3.5" />
          {updateInfo?.hasUpdate && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#38BDF8] animate-pulse" />
          )}
        </button>
      </div>
    </header>
  );
};
