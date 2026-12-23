import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, X } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { LeftSidebar } from '@/components/LeftSidebar';
import { SpreadCanvas } from '@/components/SpreadCanvas';
import { Filmstrip } from '@/components/Filmstrip';
import { PreviewModal } from '@/components/PreviewModal';
import { ExportModal } from '@/components/ExportModal';
import { LicenseModal } from '@/components/LicenseModal';
import { UpdateModal } from '@/components/UpdateModal';
import { useAlbumStore } from '@/store/useAlbumStore';
import { useLicenseStore } from '@/store/useLicenseStore';
import { useUpdateStore } from '@/store/useUpdateStore';

export const App: React.FC = () => {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isLicenseOpen, setIsLicenseOpen] = useState(false);
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);

  const undo = useAlbumStore((s) => s.undo);
  const redo = useAlbumStore((s) => s.redo);
  const setCroppingSlotId = useAlbumStore((s) => s.setCroppingSlotId);
  const setSelectedSlotId = useAlbumStore((s) => s.setSelectedSlotId);
  const setSelectedTypoId = useAlbumStore((s) => s.setSelectedTypoId);
  const setPresetsAndTemplates = useAlbumStore((s) => s.setPresetsAndTemplates);
  const exportProjectJson = useAlbumStore((s) => s.exportProjectJson);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);
  const refreshLicense = useLicenseStore((s) => s.refreshLicense);

  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const dismissedVersion = useUpdateStore((s) => s.dismissedVersion);
  const checkForUpdate = useUpdateStore((s) => s.checkForUpdate);
  const dismissUpdate = useUpdateStore((s) => s.dismissUpdate);

  // Hydrate license status on startup
  useEffect(() => {
    void refreshLicense();
  }, [refreshLicense]);

  // Automatic background update check shortly after launch
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForUpdate();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [checkForUpdate]);

  // Hydrate dynamic presets & templates from Electron assets directory when running on Desktop
  useEffect(() => {
    if (!window.albumflow?.isElectron) return;
    Promise.all([
      window.albumflow.getPresets().catch(() => null),
      window.albumflow.getTemplates().catch(() => null),
    ]).then(([presets, templates]) => {
      if (presets || templates) {
        setPresetsAndTemplates(presets ?? undefined, templates ?? undefined);
      }
    });
  }, [setPresetsAndTemplates]);

  const handleSaveProject = useCallback(async () => {
    const content = exportProjectJson();
    const projectName = useAlbumStore.getState().project.name.trim() || 'AlbumFlow_Project';

    if (window.albumflow?.isElectron) {
      const savedPath = await window.albumflow.saveProject(projectName, content);
      if (savedPath) {
        setStatusMessage(`Đã lưu dự án: ${savedPath.split(/[\\/]/).pop()}`);
      }
      return;
    }

    // Browser download fallback
    const safeName = projectName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'album';
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.aflow`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMessage(`Đã tải xuống file dự án ${safeName}.aflow`);
  }, [exportProjectJson, setStatusMessage]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.key === 'Escape') {
        if (isUpdateOpen) {
          setIsUpdateOpen(false);
          return;
        }
        if (isLicenseOpen) {
          setIsLicenseOpen(false);
          return;
        }
        if (isPreviewOpen) {
          setIsPreviewOpen(false);
          return;
        }
        if (isExportOpen) {
          setIsExportOpen(false);
          return;
        }
        setCroppingSlotId(null);
        setSelectedSlotId(null);
        setSelectedTypoId(null);
        return;
      }

      if (isInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveProject();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }

      if (
        (mod && e.key.toLowerCase() === 'z' && e.shiftKey) ||
        (mod && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        redo();
        return;
      }

      // Delete/Backspace removes selected Typo or clears selected Slot photo
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const state = useAlbumStore.getState();
        if (state.croppingSlotId) return;
        if (state.selectedTypoId) {
          e.preventDefault();
          state.removeTypoLayer(state.selectedTypoId);
          return;
        }
        if (state.selectedSlotId) {
          const activeSpread = state.project.spreads.find(
            (s) => s.id === state.project.activeSpreadId
          );
          const assign = activeSpread?.assignments.find((a) => a.slotId === state.selectedSlotId);
          if (assign?.assetId) {
            e.preventDefault();
            state.assignAssetToSlot(state.selectedSlotId, null);
          }
          return;
        }
      }

      // Alt + Left / Right navigates between spreads
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const state = useAlbumStore.getState();
        const spreads = state.project.spreads;
        if (spreads.length <= 1) return;
        const curIdx = spreads.findIndex((s) => s.id === state.project.activeSpreadId);
        if (curIdx === -1) return;
        const nextIdx =
          e.key === 'ArrowRight'
            ? Math.min(spreads.length - 1, curIdx + 1)
            : Math.max(0, curIdx - 1);
        if (nextIdx !== curIdx) {
          e.preventDefault();
          state.setActiveSpread(spreads[nextIdx].id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    handleSaveProject,
    setCroppingSlotId,
    setSelectedSlotId,
    setSelectedTypoId,
    isUpdateOpen,
    isLicenseOpen,
    isPreviewOpen,
    isExportOpen,
  ]);

  const showUpdateBanner = Boolean(
    updateInfo?.hasUpdate &&
      (updateInfo.mandatory || dismissedVersion !== updateInfo.latestVersion)
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#121214] text-[#F2F2F5] overflow-hidden">
      <TopBar
        onOpenPreview={() => setIsPreviewOpen(true)}
        onOpenExport={() => setIsExportOpen(true)}
        onOpenLicense={() => setIsLicenseOpen(true)}
        onOpenUpdate={() => setIsUpdateOpen(true)}
        onSaveProject={handleSaveProject}
      />

      {/* Non-intrusive new version alert banner */}
      {showUpdateBanner && updateInfo && (
        <div className="bg-[#0C2538] border-b border-[#38BDF8]/40 px-4 py-1.5 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-[#E0F2FE]">
            <ArrowUpCircle className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <span className="truncate">
              Đã có phiên bản mới{' '}
              <strong className="text-[#7DD3FC]">v{updateInfo.latestVersion}</strong> (bạn đang dùng
              v{updateInfo.currentVersion})
              {updateInfo.mandatory ? ' — Khuyên cập nhật ngay' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsUpdateOpen(true)}
              className="px-2.5 py-1 rounded bg-[#38BDF8] hover:bg-[#7DD3FC] text-[#0B1220] text-[11px] font-semibold transition-colors"
            >
              Xem & Cập nhật
            </button>
            {!updateInfo.mandatory && (
              <button
                type="button"
                onClick={() => dismissUpdate(updateInfo.latestVersion)}
                title="Bỏ qua thông báo phiên bản này"
                className="p-1 rounded text-[#7DD3FC]/80 hover:text-white hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <LeftSidebar />
        <SpreadCanvas />
      </main>
      <Filmstrip />
      <PreviewModal isOpen={isPreviewOpen} onClose={() => setIsPreviewOpen(false)} />
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        onOpenLicense={() => {
          setIsExportOpen(false);
          setIsLicenseOpen(true);
        }}
      />
      <LicenseModal isOpen={isLicenseOpen} onClose={() => setIsLicenseOpen(false)} />
      <UpdateModal isOpen={isUpdateOpen} onClose={() => setIsUpdateOpen(false)} />
    </div>
  );
};

export default App;
