import React, { useCallback, useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { LeftSidebar } from '@/components/LeftSidebar';
import { SpreadCanvas } from '@/components/SpreadCanvas';
import { Filmstrip } from '@/components/Filmstrip';
import { PreviewModal } from '@/components/PreviewModal';
import { ExportModal } from '@/components/ExportModal';
import { useAlbumStore } from '@/store/useAlbumStore';

export const App: React.FC = () => {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);

  const undo = useAlbumStore((s) => s.undo);
  const redo = useAlbumStore((s) => s.redo);
  const setCroppingSlotId = useAlbumStore((s) => s.setCroppingSlotId);
  const setSelectedSlotId = useAlbumStore((s) => s.setSelectedSlotId);
  const setSelectedTypoId = useAlbumStore((s) => s.setSelectedTypoId);
  const setPresetsAndTemplates = useAlbumStore((s) => s.setPresetsAndTemplates);
  const exportProjectJson = useAlbumStore((s) => s.exportProjectJson);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);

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
    isPreviewOpen,
    isExportOpen,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#121214] text-[#F2F2F5] overflow-hidden">
      <TopBar
        onOpenPreview={() => setIsPreviewOpen(true)}
        onOpenExport={() => setIsExportOpen(true)}
        onSaveProject={handleSaveProject}
      />
      <main className="flex-1 flex min-h-0 overflow-hidden">
        <LeftSidebar />
        <SpreadCanvas />
      </main>
      <Filmstrip />
      <PreviewModal isOpen={isPreviewOpen} onClose={() => setIsPreviewOpen(false)} />
      <ExportModal isOpen={isExportOpen} onClose={() => setIsExportOpen(false)} />
    </div>
  );
};

export default App;
