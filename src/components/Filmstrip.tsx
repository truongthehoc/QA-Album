import React, { useMemo, useRef, useState } from 'react';
import { Copy, FolderPlus, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useAlbumStore, type FilmstripFilter } from '@/store/useAlbumStore';
import { importFilesInBrowser } from '@/utils/browserImageImport';

const FILTERS: Array<{ id: FilmstripFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'unused', label: 'Chưa dùng' },
  { id: 'used', label: 'Đã dùng' },
];

export const Filmstrip: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isExternalDrop, setIsExternalDrop] = useState(false);
  const [dragSpreadIdx, setDragSpreadIdx] = useState<number | null>(null);

  const assets = useAlbumStore((s) => s.project.assets);
  const spreads = useAlbumStore((s) => s.project.spreads);
  const activeSpreadId = useAlbumStore((s) => s.project.activeSpreadId);
  const filmstripFilter = useAlbumStore((s) => s.filmstripFilter);

  const setFilmstripFilter = useAlbumStore((s) => s.setFilmstripFilter);
  const addAssets = useAlbumStore((s) => s.addAssets);
  const removeAsset = useAlbumStore((s) => s.removeAsset);
  const setActiveSpread = useAlbumStore((s) => s.setActiveSpread);
  const addSpread = useAlbumStore((s) => s.addSpread);
  const duplicateSpread = useAlbumStore((s) => s.duplicateSpread);
  const reorderSpreads = useAlbumStore((s) => s.reorderSpreads);
  const deleteSpread = useAlbumStore((s) => s.deleteSpread);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);

  const filteredAssets = useMemo(() => {
    if (filmstripFilter === 'unused') return assets.filter((a) => a.usedCount === 0);
    if (filmstripFilter === 'used') return assets.filter((a) => a.usedCount > 0);
    return assets;
  }, [assets, filmstripFilter]);

  const handleImportFiles = async () => {
    if (window.albumflow?.isElectron) {
      setIsImporting(true);
      try {
        const paths = await window.albumflow.selectFiles();
        if (paths.length > 0) {
          const result = await window.albumflow.scanPaths(paths);
          addAssets(result.assets);
          if (result.errors.length > 0) {
            setStatusMessage(
              `Đã nhập ${result.assets.length} ảnh (${result.errors.length} lỗi đọc file)`
            );
          }
        }
      } finally {
        setIsImporting(false);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleImportFolder = async () => {
    if (window.albumflow?.isElectron) {
      setIsImporting(true);
      try {
        const folder = await window.albumflow.selectFolder();
        if (folder) {
          const result = await window.albumflow.scanPaths([folder]);
          addAssets(result.assets);
          if (result.errors.length > 0) {
            setStatusMessage(
              `Đã quét folder: ${result.assets.length} ảnh (${result.errors.length} lỗi)`
            );
          }
        }
      } finally {
        setIsImporting(false);
      }
      return;
    }
    folderInputRef.current?.click();
  };

  const onBrowserFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setIsImporting(true);
    try {
      const imported = await importFilesInBrowser(e.target.files);
      addAssets(imported);
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  const handleStripDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsExternalDrop(true);
    }
  };

  const handleStripDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    setIsExternalDrop(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    setIsImporting(true);
    try {
      if (window.albumflow?.isElectron) {
        const droppedPaths = Array.from(e.dataTransfer.files)
          .map((f) => (f as File & { path?: string }).path)
          .filter((p): p is string => Boolean(p));
        if (droppedPaths.length > 0) {
          const res = await window.albumflow.scanPaths(droppedPaths);
          addAssets(res.assets);
          return;
        }
      }
      const imported = await importFilesInBrowser(e.dataTransfer.files);
      addAssets(imported);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <footer
      onDragOver={handleStripDragOver}
      onDragLeave={() => setIsExternalDrop(false)}
      onDrop={handleStripDrop}
      className={`h-[168px] bg-[#1E1E22] border-t flex flex-col shrink-0 transition-colors ${
        isExternalDrop ? 'border-[#D4A853] bg-[#D4A853]/5' : 'border-[#2E2E35]'
      }`}
    >
      {/* Top bar of Filmstrip: Spread tabs + Import + Filters */}
      <div className="h-9 px-3 border-b border-[#2E2E35] flex items-center justify-between gap-3 shrink-0">
        {/* Spreads list (supports drag-to-reorder & duplicate) */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-[46%]">
          {spreads.map((sp, idx) => {
            const isActive = sp.id === activeSpreadId;
            return (
              <div
                key={sp.id}
                draggable
                onDragStart={() => setDragSpreadIdx(idx)}
                onDragOver={(e) => {
                  if (dragSpreadIdx !== null && dragSpreadIdx !== idx) {
                    e.preventDefault();
                  }
                }}
                onDrop={(e) => {
                  if (dragSpreadIdx !== null && dragSpreadIdx !== idx) {
                    e.preventDefault();
                    reorderSpreads(dragSpreadIdx, idx);
                  }
                  setDragSpreadIdx(null);
                }}
                onDragEnd={() => setDragSpreadIdx(null)}
                className={`group flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer border shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#D4A853]'
                    : 'bg-[#121214] border-[#2E2E35] text-[#C8C8D2] hover:border-[#555562]'
                }`}
                onClick={() => setActiveSpread(sp.id)}
                title="Click để chọn • Kéo để đổi thứ tự trang đôi"
              >
                <span>Spread {sp.index + 1}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateSpread(sp.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 hover:text-[#D4A853] transition-opacity"
                  title="Nhân bản trang đôi"
                >
                  <Copy className="w-2.5 h-2.5" />
                </button>
                {spreads.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSpread(sp.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 hover:text-[#EF4444] transition-opacity"
                    title="Xóa trang đôi"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => addSpread()}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-[#8B8B95] hover:text-[#F2F2F5] hover:bg-[#26262B] shrink-0"
            title="Thêm trang đôi mới"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        {/* Right: Import buttons & Filters */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-[#121214] border border-[#2E2E35] rounded p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilmstripFilter(f.id)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  filmstripFilter === f.id
                    ? 'bg-[#D4A853] text-[#121214]'
                    : 'text-[#8B8B95] hover:text-[#F2F2F5]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleImportFiles}
            disabled={isImporting}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] text-[11px] font-medium text-[#F2F2F5] disabled:opacity-50"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#D4A853]" />
            + Nhập ảnh
          </button>
          <button
            type="button"
            onClick={handleImportFolder}
            disabled={isImporting}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] text-[11px] font-medium text-[#F2F2F5] disabled:opacity-50"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#D4A853]" />
            + Folder
          </button>

          {/* Hidden browser fallback inputs */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,image/*"
            multiple
            className="hidden"
            onChange={onBrowserFileChange}
          />
          <input
            ref={folderInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,image/*"
            multiple
            className="hidden"
            // @ts-expect-error webkitdirectory is supported in Chromium/Electron browsers
            webkitdirectory=""
            onChange={onBrowserFileChange}
          />
        </div>
      </div>

      {/* Horizontal thumbnail strip */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden px-3 py-2 flex items-center gap-2.5">
        {isImporting && (
          <div className="px-3 py-2 rounded border border-[#D4A853]/40 bg-[#D4A853]/10 text-xs text-[#D4A853] shrink-0">
            Đang quét & tạo thumbnail .webp...
          </div>
        )}

        {filteredAssets.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-xs text-[#6E6E78] border border-dashed border-[#2E2E35] rounded-md">
            {assets.length === 0
              ? 'Chưa có ảnh nào — bấm "+ Nhập ảnh", "+ Folder" hoặc kéo thả ảnh từ máy tính vào đây'
              : 'Không có ảnh nào khớp bộ lọc hiện tại'}
          </div>
        ) : (
          filteredAssets.map((asset) => {
            const badgeLabel =
              asset.orientation === 'landscape'
                ? 'L'
                : asset.orientation === 'portrait'
                  ? 'P'
                  : 'S';

            return (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-albumflow-asset', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                title={`${asset.fileName} (${asset.width}×${asset.height}) — kéo lên canvas để đặt ảnh`}
                className="relative h-full aspect-[4/3] bg-[#121214] border border-[#2E2E35] hover:border-[#D4A853] rounded-md overflow-hidden shrink-0 cursor-grab active:cursor-grabbing group transition-colors"
              >
                <img
                  src={asset.thumbPath}
                  alt={asset.fileName}
                  className="w-full h-full object-cover block pointer-events-none"
                />

                {/* Orientation badge */}
                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-[#E5E5EB]">
                  {badgeLabel}
                </span>

                {/* Usage count badge */}
                {asset.usedCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#D4A853] text-[#121214] text-[10px] font-bold flex items-center justify-center shadow group-hover:opacity-0 transition-opacity">
                    {asset.usedCount}
                  </span>
                )}

                {/* Remove asset button on hover */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeAsset(asset.id);
                  }}
                  title={`Xóa ${asset.fileName} khỏi thư viện`}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 hover:bg-[#EF4444] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>

                {/* Filename caption on hover */}
                <div className="absolute inset-x-0 bottom-0 bg-black/75 px-1.5 py-0.5 text-[10px] text-[#E5E5EB] truncate opacity-0 group-hover:opacity-100 transition-opacity">
                  {asset.fileName}
                </div>
              </div>
            );
          })
        )}
      </div>
    </footer>
  );
};
