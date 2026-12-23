import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FlipHorizontal,
  FlipVertical,
  LayoutGrid,
  Minus,
  Plus,
  Shuffle,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useAlbumStore } from '@/store/useAlbumStore';
import { resolveTextZones } from '@/utils/layoutMatcher';
import { generateLayoutThumbDataUri } from '@/utils/thumbGenerator';
import {
  TYPO_PRESETS,
  createTypoFromPreset,
  getContrastingTypoColor,
  getSmartTypoPosition,
  isTypoTouchingGutter,
  recolorSvgContent,
  svgToDataUri,
} from '@/utils/typoLibrary';

const BG_SWATCHES = ['#FFFFFF', '#FAF7F2', '#ECE7DF', '#2A2A2F', '#141416'];
const TYPO_COLOR_SWATCHES = ['#1F1F24', '#FFFFFF', '#D4A853', '#8C6D46', '#B91C1C', '#374151'];
const COUNT_FILTERS: Array<number | 'all'> = ['all', 1, 2, 3, 4, 5, 6];

export const LeftSidebar: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'layout' | 'typo'>('layout');
  const [newTypoText, setNewTypoText] = useState('Forever & Always');
  const typoFileInputRef = useRef<HTMLInputElement | null>(null);

  const preset = useAlbumStore((s) => s.project.preset);
  const templates = useAlbumStore((s) => s.templates);
  const activeSpread = useAlbumStore((s) =>
    s.project.spreads.find((sp) => sp.id === s.project.activeSpreadId)
  );
  const selectedTypoId = useAlbumStore((s) => s.selectedTypoId);
  const layoutCountFilter = useAlbumStore((s) => s.layoutCountFilter);
  const setLayoutCountFilter = useAlbumStore((s) => s.setLayoutCountFilter);
  const setSelectedTypoId = useAlbumStore((s) => s.setSelectedTypoId);
  const applyTemplate = useAlbumStore((s) => s.applyTemplate);
  const shuffleLayout = useAlbumStore((s) => s.shuffleLayout);
  const toggleMirrorX = useAlbumStore((s) => s.toggleMirrorX);
  const toggleMirrorY = useAlbumStore((s) => s.toggleMirrorY);
  const addSlot = useAlbumStore((s) => s.addSlot);
  const removeSlot = useAlbumStore((s) => s.removeSlot);
  const setGapPercent = useAlbumStore((s) => s.setGapPercent);
  const setPaddingPercent = useAlbumStore((s) => s.setPaddingPercent);
  const setBackgroundColor = useAlbumStore((s) => s.setBackgroundColor);
  const addTypoLayer = useAlbumStore((s) => s.addTypoLayer);
  const updateTypoLayer = useAlbumStore((s) => s.updateTypoLayer);
  const removeTypoLayer = useAlbumStore((s) => s.removeTypoLayer);
  const commitHistory = useAlbumStore((s) => s.commitHistory);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);

  const filteredTemplates = useMemo(() => {
    if (layoutCountFilter === 'all') return templates;
    return templates.filter((t) => t.photoCount === layoutCountFilter);
  }, [templates, layoutCountFilter]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === activeSpread?.templateId),
    [templates, activeSpread?.templateId]
  );

  const resolvedZones = useMemo(
    () => (activeSpread ? resolveTextZones(activeSpread, activeTemplate) : []),
    [activeSpread, activeTemplate]
  );

  const currentSlotCount = useMemo(() => {
    if (!activeSpread) return 0;
    if (activeSpread.overrideSlots) return activeSpread.overrideSlots.length;
    return activeTemplate?.slots.length ?? 0;
  }, [activeSpread, activeTemplate]);

  const selectedTypo = useMemo(() => {
    if (!activeSpread || !selectedTypoId) return null;
    return activeSpread.typoLayers.find((t) => t.id === selectedTypoId) ?? null;
  }, [activeSpread, selectedTypoId]);

  if (!activeSpread) return null;

  const defaultTypoColor = getContrastingTypoColor(activeSpread.backgroundColor);

  const handleAddTextTypo = () => {
    const trimmed = newTypoText.trim() || 'Love Story';
    const id = `typo_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const pos = getSmartTypoPosition(activeSpread.typoLayers, resolvedZones);
    addTypoLayer({
      id,
      name: trimmed.slice(0, 22),
      type: 'text',
      text: trimmed,
      fontFamily: 'Georgia, serif',
      fontSize: 32,
      color: defaultTypoColor,
      x: pos.x,
      y: pos.y,
      scale: 1,
      rotation: 0,
      opacity: 1,
      anchor: 'center',
    });
    setSelectedTypoId(id);
    setStatusMessage(`Đã thêm text "${trimmed}"`);
  };

  const handleImportTypoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const ext = file.name.toLowerCase();
    const id = `typo_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const pos = getSmartTypoPosition(activeSpread.typoLayers, resolvedZones);

    if (ext.endsWith('.svg')) {
      const svgContent = await file.text();
      addTypoLayer({
        id,
        name: file.name.replace(/\.svg$/i, ''),
        type: 'svg',
        svgContent,
        color: defaultTypoColor,
        x: pos.x,
        y: pos.y,
        scale: 1,
        rotation: 0,
        opacity: 1,
        anchor: 'center',
      });
      setSelectedTypoId(id);
      setStatusMessage(`Đã import Typo SVG: ${file.name}`);
      return;
    }

    if (ext.endsWith('.png')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        addTypoLayer({
          id,
          name: file.name.replace(/\.png$/i, ''),
          type: 'png',
          src: reader.result,
          color: defaultTypoColor,
          x: pos.x,
          y: pos.y,
          scale: 1,
          rotation: 0,
          opacity: 1,
          anchor: 'center',
        });
        setSelectedTypoId(id);
        setStatusMessage(`Đã import Typo PNG: ${file.name}`);
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <aside className="w-[300px] min-w-[280px] bg-[#1E1E22] border-r border-[#2E2E35] flex flex-col shrink-0 overflow-hidden">
      {/* Tabs */}
      <div className="grid grid-cols-2 border-b border-[#2E2E35] shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('layout')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors border-b-2 ${
            activeTab === 'layout'
              ? 'text-[#D4A853] border-[#D4A853] bg-[#26262B]/60'
              : 'text-[#8B8B95] border-transparent hover:text-[#F2F2F5]'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          Layout
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('typo')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors border-b-2 ${
            activeTab === 'typo'
              ? 'text-[#D4A853] border-[#D4A853] bg-[#26262B]/60'
              : 'text-[#8B8B95] border-transparent hover:text-[#F2F2F5]'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          Typo
          {activeSpread.typoLayers.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#D4A853]/20 text-[#D4A853] text-[10px] leading-none">
              {activeSpread.typoLayers.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'layout' ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Quick Layout Controls */}
          <div className="p-3 border-b border-[#2E2E35] space-y-2.5 shrink-0">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={shuffleLayout}
                className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] text-xs font-medium text-[#F2F2F5] transition-colors"
                title="Đổi layout cùng số ảnh, giữ nguyên danh sách ảnh & crop"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#D4A853]" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={toggleMirrorX}
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded border text-xs font-medium transition-colors ${
                  activeSpread.isMirroredX
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#D4A853]'
                    : 'bg-[#26262B] border-[#34343D] text-[#F2F2F5] hover:border-[#555562]'
                }`}
                title="Lật ngang layout (Mirror X)"
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
                Lật X
              </button>
              <button
                type="button"
                onClick={toggleMirrorY}
                className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded border text-xs font-medium transition-colors ${
                  activeSpread.isMirroredY
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#D4A853]'
                    : 'bg-[#26262B] border-[#34343D] text-[#F2F2F5] hover:border-[#555562]'
                }`}
                title="Lật dọc layout (Mirror Y)"
              >
                <FlipVertical className="w-3.5 h-3.5" />
                Lật Y
              </button>
            </div>

            {/* Custom slot count (+ / -) preserving crop & typoLayers */}
            <div className="flex items-center justify-between bg-[#121214] border border-[#2E2E35] rounded-md px-2.5 py-1.5">
              <div className="text-[11px] text-[#C8C8D2]">
                Số slot:{' '}
                <span className="font-semibold text-[#F2F2F5]">{currentSlotCount}</span>
                {activeSpread.overrideSlots && (
                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[#D4A853]/15 text-[#D4A853]">
                    Custom
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => removeSlot()}
                  disabled={currentSlotCount <= 1}
                  title="Bớt 1 slot (giữ nguyên crop & typo của các slot còn lại)"
                  className="w-6 h-6 rounded bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] flex items-center justify-center text-[#F2F2F5] disabled:opacity-35"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => addSlot()}
                  title="Thêm 1 slot (ghi vào overrideSlots, giữ nguyên crop & typo)"
                  className="w-6 h-6 rounded bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] flex items-center justify-center text-[#F2F2F5]"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Gap & Padding sliders */}
            <div className="space-y-2 pt-0.5">
              <div>
                <div className="flex justify-between text-[11px] text-[#8B8B95] mb-1">
                  <span>Khoảng hở (Gap)</span>
                  <span className="text-[#C8C8D2]">{activeSpread.gapPercent.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.1}
                  value={activeSpread.gapPercent}
                  onPointerDown={commitHistory}
                  onChange={(e) => setGapPercent(Number(e.target.value), false)}
                  className="w-full accent-[#D4A853] h-1.5 bg-[#2E2E35] rounded-lg cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-[#8B8B95] mb-1">
                  <span>Lề trang (Padding)</span>
                  <span className="text-[#C8C8D2]">{activeSpread.paddingPercent.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.5}
                  value={activeSpread.paddingPercent}
                  onPointerDown={commitHistory}
                  onChange={(e) => setPaddingPercent(Number(e.target.value), false)}
                  className="w-full accent-[#D4A853] h-1.5 bg-[#2E2E35] rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Background Color */}
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[11px] text-[#8B8B95]">Màu nền</span>
              <div className="flex items-center gap-1.5">
                {BG_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setBackgroundColor(swatch, true)}
                    title={swatch}
                    className={`w-5 h-5 rounded border transition-transform ${
                      activeSpread.backgroundColor.toLowerCase() === swatch.toLowerCase()
                        ? 'border-[#D4A853] scale-110'
                        : 'border-[#3E3E48]'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
                <input
                  type="color"
                  value={activeSpread.backgroundColor}
                  onPointerDown={commitHistory}
                  onChange={(e) => setBackgroundColor(e.target.value, false)}
                  className="w-5 h-5 rounded bg-transparent border border-[#3E3E48] cursor-pointer p-0"
                  title="Chọn màu nền tùy chỉnh"
                />
              </div>
            </div>
          </div>

          {/* Photo count filter */}
          <div className="px-3 pt-2.5 pb-2 flex items-center gap-1 flex-wrap shrink-0">
            {COUNT_FILTERS.map((cnt) => (
              <button
                key={String(cnt)}
                type="button"
                onClick={() => setLayoutCountFilter(cnt)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  layoutCountFilter === cnt
                    ? 'bg-[#D4A853] text-[#121214]'
                    : 'bg-[#121214] text-[#8B8B95] border border-[#2E2E35] hover:text-[#F2F2F5]'
                }`}
              >
                {cnt === 'all' ? 'Tất cả' : `${cnt} ảnh`}
              </button>
            ))}
          </div>

          {/* Template SVG thumbnail grid */}
          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {filteredTemplates.map((tpl) => {
                const isActive = activeSpread.templateId === tpl.id && !activeSpread.overrideSlots;
                const thumbSrc = generateLayoutThumbDataUri(tpl, {
                  width: 148,
                  height: 76,
                  isMirroredX: activeSpread.isMirroredX && Boolean(tpl.allowMirror),
                });

                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className={`group rounded-md p-1.5 text-left border transition-all bg-[#141417] ${
                      isActive
                        ? 'border-[#D4A853] ring-1 ring-[#D4A853]/40'
                        : 'border-[#2E2E35] hover:border-[#555562]'
                    }`}
                    title={tpl.name}
                  >
                    <img
                      src={thumbSrc}
                      alt={tpl.name}
                      className="w-full h-auto rounded-sm block"
                      draggable={false}
                    />
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="text-[10px] text-[#C8C8D2] truncate">{tpl.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-y-auto p-3 space-y-3">
          {/* Import & Custom Text */}
          <div className="space-y-2">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTypoText}
                onChange={(e) => setNewTypoText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddTextTypo();
                }}
                placeholder="Nhập chữ tùy chỉnh..."
                className="flex-1 min-w-0 bg-[#121214] border border-[#2E2E35] rounded-md px-2.5 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853]"
              />
              <button
                type="button"
                onClick={handleAddTextTypo}
                className="px-2.5 py-1.5 rounded-md bg-[#D4A853] text-[#121214] text-xs font-semibold hover:bg-[#E5BC6A] shrink-0"
              >
                + Text
              </button>
            </div>

            <button
              type="button"
              onClick={() => typoFileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] text-xs font-medium text-[#F2F2F5] transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#D4A853]" />
              Import SVG / PNG ngoài
            </button>
            <input
              ref={typoFileInputRef}
              type="file"
              accept=".svg,.png,image/svg+xml,image/png"
              className="hidden"
              onChange={handleImportTypoFile}
            />
          </div>

          {/* Preset SVG Typo Library */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#C8C8D2]">
              Kho Typo mẫu ({TYPO_PRESETS.length})
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {TYPO_PRESETS.map((item) => {
                const previewUri = svgToDataUri(recolorSvgContent(item.svgContent, '#1F1F24'));
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const pos = getSmartTypoPosition(activeSpread.typoLayers, resolvedZones);
                      const layer = createTypoFromPreset(item, {
                        color: defaultTypoColor,
                        x: pos.x,
                        y: pos.y,
                      });
                      addTypoLayer(layer);
                      setSelectedTypoId(layer.id);
                      setStatusMessage(`Đã thêm typo: ${item.name}`);
                    }}
                    className="rounded-md bg-[#F2F0EC] border border-[#35353E] hover:border-[#D4A853] p-1.5 flex flex-col items-center justify-center gap-1 transition-colors"
                    title={`Thêm "${item.name}"`}
                  >
                    <img
                      src={previewUri}
                      alt={item.name}
                      className="w-full h-9 object-contain pointer-events-none"
                    />
                    <span className="text-[9px] font-medium text-[#3B3B42] truncate w-full text-center">
                      {item.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Typo Inspector */}
          {selectedTypo && (
            <div className="bg-[#121214] border border-[#D4A853]/40 rounded-md p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#D4A853] truncate">
                  Đang chỉnh: {selectedTypo.name}
                </span>
                <button
                  type="button"
                  onClick={() => removeTypoLayer(selectedTypo.id)}
                  className="p-1 rounded text-[#8B8B95] hover:text-[#EF4444] hover:bg-[#26262B]"
                  title="Xóa typo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {isTypoTouchingGutter(selectedTypo, preset) && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#EF4444]/15 border border-[#EF4444]/40 text-[10px] text-[#FCA5A5]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#EF4444]" />
                  Cảnh báo: đang chạm vùng gáy ({preset.gutterWarningMm}mm)
                </div>
              )}

              {selectedTypo.type === 'text' && (
                <input
                  type="text"
                  value={selectedTypo.text ?? ''}
                  onFocus={commitHistory}
                  onChange={(e) =>
                    updateTypoLayer(
                      selectedTypo.id,
                      {
                        text: e.target.value,
                        name: e.target.value.slice(0, 22) || 'Text',
                      },
                      false
                    )
                  }
                  className="w-full bg-[#1E1E22] border border-[#2E2E35] rounded px-2 py-1 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853]"
                />
              )}

              {selectedTypo.type !== 'png' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#8B8B95]">
                    <span>Màu sắc</span>
                    <span>{selectedTypo.color}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {TYPO_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => updateTypoLayer(selectedTypo.id, { color: swatch }, true)}
                        className={`w-5 h-5 rounded border ${
                          selectedTypo.color.toLowerCase() === swatch.toLowerCase()
                            ? 'border-[#D4A853] scale-110'
                            : 'border-[#3E3E48]'
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selectedTypo.color}
                      onPointerDown={commitHistory}
                      onChange={(e) =>
                        updateTypoLayer(selectedTypo.id, { color: e.target.value }, false)
                      }
                      className="w-5 h-5 rounded bg-transparent border border-[#3E3E48] cursor-pointer p-0"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5 text-[10px] text-[#8B8B95]">
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span>Tỷ lệ (Scale)</span>
                    <span className="text-[#C8C8D2]">{selectedTypo.scale.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.5}
                    step={0.05}
                    value={selectedTypo.scale}
                    onPointerDown={commitHistory}
                    onChange={(e) =>
                      updateTypoLayer(selectedTypo.id, { scale: Number(e.target.value) }, false)
                    }
                    className="w-full accent-[#D4A853] h-1"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span>Xoay (Rotation)</span>
                    <span className="text-[#C8C8D2]">{Math.round(selectedTypo.rotation)}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={selectedTypo.rotation}
                    onPointerDown={commitHistory}
                    onChange={(e) =>
                      updateTypoLayer(selectedTypo.id, { rotation: Number(e.target.value) }, false)
                    }
                    className="w-full accent-[#D4A853] h-1"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span>Độ mờ (Opacity)</span>
                    <span className="text-[#C8C8D2]">{Math.round(selectedTypo.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedTypo.opacity}
                    onPointerDown={commitHistory}
                    onChange={(e) =>
                      updateTypoLayer(selectedTypo.id, { opacity: Number(e.target.value) }, false)
                    }
                    className="w-full accent-[#D4A853] h-1"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Active typo layers list */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#C8C8D2]">
              Lớp Typo trên trang ({activeSpread.typoLayers.length})
            </div>
            {activeSpread.typoLayers.length === 0 ? (
              <div className="text-[11px] text-[#6E6E78] italic py-4 text-center border border-dashed border-[#2E2E35] rounded-md">
                Chưa có typo trên trang đôi này
              </div>
            ) : (
              activeSpread.typoLayers.map((layer) => {
                const touchesGutter = isTypoTouchingGutter(layer, preset);
                const isSelected = selectedTypoId === layer.id;
                return (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedTypoId(layer.id)}
                    className={`flex items-center justify-between rounded-md px-2.5 py-2 border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#D4A853]/10 border-[#D4A853]'
                        : touchesGutter
                          ? 'bg-[#EF4444]/10 border-[#EF4444]/50'
                          : 'bg-[#121214] border-[#2E2E35] hover:border-[#4B4B56]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[#F2F2F5] truncate">
                          {layer.text ?? layer.name}
                        </span>
                        {touchesGutter && (
                          <span title="Chạm vùng gáy">
                            <AlertTriangle className="w-3 h-3 text-[#EF4444] shrink-0" />
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#8B8B95]">
                        {layer.type.toUpperCase()} • x:{Math.round(layer.x)}% y:{Math.round(layer.y)}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeTypoLayer(layer.id);
                      }}
                      className="p-1 rounded text-[#8B8B95] hover:text-[#EF4444] hover:bg-[#26262B]"
                      title="Xóa typo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
