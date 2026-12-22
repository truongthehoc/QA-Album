import React, { useEffect, useState } from 'react';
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
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (mod && e.key.toLowerCase() === 'z' && e.shiftKey) ||
        (mod && e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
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
