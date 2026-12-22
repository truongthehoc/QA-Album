import React from 'react';
import {
  BookOpen,
  Download,
  Eye,
  Redo2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';

interface TopBarProps {
  onOpenPreview: () => void;
  onOpenExport: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenPreview, onOpenExport }) => {
  const presets = useAlbumStore((s) => s.presets);
  const activePreset = useAlbumStore((s) => s.project.preset);
  const assets = useAlbumStore((s) => s.project.assets);
  const spreads = useAlbumStore((s) => s.project.spreads);
  const historyLen = useAlbumStore((s) => s.history.length);
  const futureLen = useAlbumStore((s) => s.future.length);
  const statusMessage = useAlbumStore((s) => s.statusMessage);

  const setPreset = useAlbumStore((s) => s.setPreset);
  const autoFillUnused = useAlbumStore((s) => s.autoFillUnused);
  const undo = useAlbumStore((s) => s.undo);
  const redo = useAlbumStore((s) => s.redo);

  const unusedCount = assets.filter((a) => a.usedCount === 0).length;

  return (
    <header className="h-13 min-h-[52px] bg-[#1E1E22] border-b border-[#2E2E35] px-4 flex items-center justify-between gap-4 shrink-0">
      {/* Left: Brand & Preset */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/40 flex items-center justify-center">
            <BookOpen className="w-4 h-4 text-[#D4A853]" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-[#F2F2F5]">
              AlbumFlow Studio
            </div>
            <div className="text-[10px] text-[#8B8B95] uppercase tracking-wider">
              Auto-Layout Engine
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-[#2E2E35] mx-1" />

        <label className="flex items-center gap-2 text-xs text-[#8B8B95]">
          <span className="hidden xl:inline">Khổ album:</span>
          <select
            value={activePreset.id}
            onChange={(e) => setPreset(e.target.value)}
            className="bg-[#121214] border border-[#2E2E35] hover:border-[#45454F] rounded-md px-2.5 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853] max-w-[260px]"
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
      <div className="hidden lg:flex items-center gap-2 text-xs text-[#8B8B95] truncate">
        <span className="px-2 py-0.5 rounded bg-[#121214] border border-[#2E2E35] text-[#C8C8D2]">
          {spreads.length} trang đôi
        </span>
        <span className="px-2 py-0.5 rounded bg-[#121214] border border-[#2E2E35] text-[#C8C8D2]">
          {assets.length} ảnh ({unusedCount} chưa dùng)
        </span>
        {statusMessage && (
          <span className="text-[#D4A853] truncate max-w-[280px]" title={statusMessage}>
            • {statusMessage}
          </span>
        )}
      </div>

      {/* Right: Undo/Redo + Actions */}
      <div className="flex items-center gap-2 shrink-0">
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
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#D4A853] text-[#121214] hover:bg-[#E5BC6A] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          title="Tự động chia cụm 2–5 ảnh và chọn layout tối ưu"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Auto-Fill
        </button>

        <button
          type="button"
          onClick={onOpenPreview}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#26262B] border border-[#35353E] text-[#E5E5EB] hover:bg-[#303038] transition-colors"
        >
          <Eye className="w-3.5 h-3.5" />
          Preview
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#26262B] border border-[#35353E] text-[#E5E5EB] hover:bg-[#303038] transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
      </div>
    </header>
  );
};
