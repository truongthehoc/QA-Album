import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import presetsData from '@assets/presets.json';
import templatesData from '@assets/templates.json';
import {
  AlbumPreset,
  AlbumProject,
  CropState,
  LayoutTemplate,
  PhotoAsset,
  SlotAssignment,
  SlotDefinition,
  SpreadState,
  TypoLayer,
  createDefaultCrop,
} from '@/types/album';
import {
  createAddedSlot,
  getShuffleTemplate,
  matchBestTemplate,
  partitionAssetsForAutoFill,
} from '@/utils/layoutMatcher';

export type FilmstripFilter = 'all' | 'unused' | 'used';

export const ALBUM_PRESETS = presetsData as AlbumPreset[];
export const LAYOUT_TEMPLATES = templatesData as LayoutTemplate[];

const MAX_HISTORY = 40;

interface HistorySnapshot {
  spreads: SpreadState[];
  activeSpreadId: string;
}

function createInitialSpread(index: number, templateId = 'tpl_2_asym_landscape'): SpreadState {
  const tpl = LAYOUT_TEMPLATES.find((t) => t.id === templateId) ?? LAYOUT_TEMPLATES[0];
  return {
    id: `spread_${Date.now()}_${index}_${Math.floor(Math.random() * 1000)}`,
    index,
    layoutMode: 'manual',
    templateId: tpl.id,
    isMirroredX: false,
    isMirroredY: false,
    gapPercent: 1.5,
    paddingPercent: 0,
    backgroundColor: '#FFFFFF',
    assignments: tpl.slots.map((slot) => ({
      slotId: slot.id,
      assetId: null,
      crop: createDefaultCrop(),
    })),
    typoLayers: [],
  };
}

function recomputeUsedCounts(project: AlbumProject): void {
  const counts = new Map<string, number>();
  for (const spread of project.spreads) {
    for (const assignment of spread.assignments) {
      if (assignment.assetId) {
        counts.set(assignment.assetId, (counts.get(assignment.assetId) ?? 0) + 1);
      }
    }
  }
  for (const asset of project.assets) {
    asset.usedCount = counts.get(asset.id) ?? 0;
  }
}

function getTemplateById(id: string): LayoutTemplate | undefined {
  return LAYOUT_TEMPLATES.find((t) => t.id === id);
}

function cloneSnapshot(project: AlbumProject): HistorySnapshot {
  return JSON.parse(
    JSON.stringify({
      spreads: project.spreads,
      activeSpreadId: project.activeSpreadId,
    })
  ) as HistorySnapshot;
}

interface AlbumStoreState {
  project: AlbumProject;
  presets: AlbumPreset[];
  templates: LayoutTemplate[];
  selectedSlotId: string | null;
  selectedTypoId: string | null;
  croppingSlotId: string | null;
  filmstripFilter: FilmstripFilter;
  layoutCountFilter: number | 'all';
  history: HistorySnapshot[];
  future: HistorySnapshot[];
  statusMessage: string | null;

  // UI state
  setSelectedSlotId: (slotId: string | null) => void;
  setSelectedTypoId: (typoId: string | null) => void;
  setCroppingSlotId: (slotId: string | null) => void;
  setFilmstripFilter: (filter: FilmstripFilter) => void;
  setLayoutCountFilter: (count: number | 'all') => void;
  setStatusMessage: (msg: string | null) => void;

  // Project & Assets
  setPreset: (presetId: string) => void;
  addAssets: (newAssets: PhotoAsset[]) => void;
  removeAsset: (assetId: string) => void;

  // Spreads
  addSpread: (templateId?: string) => void;
  deleteSpread: (spreadId: string) => void;
  setActiveSpread: (spreadId: string) => void;

  // Layout operations (preserve assetId, crop, typoLayers)
  applyTemplate: (templateId: string) => void;
  shuffleLayout: () => void;
  toggleMirrorX: () => void;
  toggleMirrorY: () => void;
  addSlot: (dropPos?: { x: number; y: number }, assetId?: string | null) => void;
  removeSlot: (slotId?: string) => void;
  updateSlotGeometry: (slotId: string, patch: Partial<Pick<SlotDefinition, 'x' | 'y' | 'w' | 'h'>>) => void;

  // Assignments & Crop
  assignAssetToSlot: (slotId: string, assetId: string | null) => void;
  swapSlotAssets: (slotIdA: string, slotIdB: string) => void;
  updateSlotCrop: (slotId: string, cropPatch: Partial<CropState>) => void;
  resetSlotCrop: (slotId: string) => void;

  // Style
  setGapPercent: (gap: number) => void;
  setPaddingPercent: (padding: number) => void;
  setBackgroundColor: (color: string) => void;

  // Auto-Fill
  autoFillUnused: () => number;

  // Typo foundation (for non-destructive verification & Step 3)
  addTypoLayer: (layer: TypoLayer) => void;
  updateTypoLayer: (id: string, patch: Partial<TypoLayer>) => void;
  removeTypoLayer: (id: string) => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;
}

const initialSpread = createInitialSpread(0, 'tpl_2_asym_landscape');

export const useAlbumStore = create<AlbumStoreState>()(
  immer((set, get) => {
    const pushHistory = (state: AlbumStoreState) => {
      const snap = cloneSnapshot(state.project);
      state.history.push(snap);
      if (state.history.length > MAX_HISTORY) {
        state.history.shift();
      }
      state.future = [];
    };

    const getActiveSpreadMut = (state: AlbumStoreState): SpreadState | undefined => {
      return state.project.spreads.find((s) => s.id === state.project.activeSpreadId);
    };

    return {
      project: {
        id: 'proj_default',
        name: 'AlbumFlow Project',
        preset: ALBUM_PRESETS.find((p) => p.id === 'preset_30x30') ?? ALBUM_PRESETS[0],
        assets: [],
        spreads: [initialSpread],
        activeSpreadId: initialSpread.id,
      },
      presets: ALBUM_PRESETS,
      templates: LAYOUT_TEMPLATES,
      selectedSlotId: null,
      selectedTypoId: null,
      croppingSlotId: null,
      filmstripFilter: 'all',
      layoutCountFilter: 'all',
      history: [],
      future: [],
      statusMessage: null,

      setSelectedSlotId: (slotId) =>
        set((state) => {
          state.selectedSlotId = slotId;
          if (slotId) state.selectedTypoId = null;
        }),

      setSelectedTypoId: (typoId) =>
        set((state) => {
          state.selectedTypoId = typoId;
          if (typoId) {
            state.selectedSlotId = null;
            state.croppingSlotId = null;
          }
        }),

      setCroppingSlotId: (slotId) =>
        set((state) => {
          state.croppingSlotId = slotId;
          if (slotId) {
            state.selectedSlotId = slotId;
            state.selectedTypoId = null;
          }
        }),

      setFilmstripFilter: (filter) =>
        set((state) => {
          state.filmstripFilter = filter;
        }),

      setLayoutCountFilter: (count) =>
        set((state) => {
          state.layoutCountFilter = count;
        }),

      setStatusMessage: (msg) =>
        set((state) => {
          state.statusMessage = msg;
        }),

      setPreset: (presetId) =>
        set((state) => {
          const found = state.presets.find((p) => p.id === presetId);
          if (found) {
            state.project.preset = found;
            state.statusMessage = `Đã đổi khổ album: ${found.name}`;
          }
        }),

      addAssets: (newAssets) =>
        set((state) => {
          const existingIds = new Set(state.project.assets.map((a) => a.id));
          const existingPaths = new Set(state.project.assets.map((a) => a.originalPath));
          let added = 0;

          for (const asset of newAssets) {
            if (!existingIds.has(asset.id) && !existingPaths.has(asset.originalPath)) {
              state.project.assets.push({ ...asset, usedCount: 0 });
              existingIds.add(asset.id);
              existingPaths.add(asset.originalPath);
              added++;
            }
          }

          recomputeUsedCounts(state.project);
          state.statusMessage =
            added > 0
              ? `Đã nhập ${added} ảnh mới (tổng ${state.project.assets.length} ảnh)`
              : 'Không có ảnh mới nào được thêm';
        }),

      removeAsset: (assetId) =>
        set((state) => {
          pushHistory(state);
          state.project.assets = state.project.assets.filter((a) => a.id !== assetId);
          for (const spread of state.project.spreads) {
            for (const assignment of spread.assignments) {
              if (assignment.assetId === assetId) {
                assignment.assetId = null;
                assignment.crop = createDefaultCrop();
              }
            }
          }
          recomputeUsedCounts(state.project);
        }),

      addSpread: (templateId) =>
        set((state) => {
          pushHistory(state);
          const nextIndex = state.project.spreads.length;
          const spread = createInitialSpread(nextIndex, templateId ?? 'tpl_2_asym_landscape');
          state.project.spreads.push(spread);
          state.project.activeSpreadId = spread.id;
          state.selectedSlotId = null;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
        }),

      deleteSpread: (spreadId) =>
        set((state) => {
          if (state.project.spreads.length <= 1) return;
          pushHistory(state);
          const idx = state.project.spreads.findIndex((s) => s.id === spreadId);
          if (idx === -1) return;
          state.project.spreads.splice(idx, 1);
          state.project.spreads.forEach((s, i) => {
            s.index = i;
          });
          if (state.project.activeSpreadId === spreadId) {
            const fallback = state.project.spreads[Math.min(idx, state.project.spreads.length - 1)];
            state.project.activeSpreadId = fallback.id;
          }
          state.selectedSlotId = null;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
        }),

      setActiveSpread: (spreadId) =>
        set((state) => {
          if (state.project.spreads.some((s) => s.id === spreadId)) {
            state.project.activeSpreadId = spreadId;
            state.selectedSlotId = null;
            state.croppingSlotId = null;
          }
        }),

      applyTemplate: (templateId) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          const template = getTemplateById(templateId);
          if (!spread || !template) return;

          pushHistory(state);

          // Preserve existing ordered photo assignments and their crop settings
          const existingAssigned = spread.assignments.filter((a) => a.assetId !== null);
          const existingById = new Map<string, SlotAssignment>();
          for (const a of spread.assignments) {
            existingById.set(a.slotId, a);
          }

          const newAssignments: SlotAssignment[] = template.slots.map((slot, i) => {
            const byId = existingById.get(slot.id);
            const fallback = existingAssigned[i];
            if (byId && byId.assetId !== null) {
              return { slotId: slot.id, assetId: byId.assetId, crop: { ...byId.crop } };
            }
            if (fallback) {
              return { slotId: slot.id, assetId: fallback.assetId, crop: { ...fallback.crop } };
            }
            return { slotId: slot.id, assetId: null, crop: createDefaultCrop() };
          });

          // If new template has fewer slots, keep remaining assignments? Map to slots cleanly.
          // Preserve typoLayers and style untouched!
          spread.templateId = template.id;
          spread.overrideSlots = undefined;
          spread.layoutMode = 'manual';
          spread.assignments = newAssignments;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Đã áp dụng layout: ${template.name}`;
        }),

      shuffleLayout: () =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const currentTemplate = getTemplateById(spread.templateId);
          const currentSlots = spread.overrideSlots ?? currentTemplate?.slots ?? [];
          const assignedAssets = spread.assignments.filter((a) => a.assetId !== null);
          const targetCount = Math.max(1, currentSlots.length || assignedAssets.length);

          const nextTemplate = getShuffleTemplate(spread.templateId, targetCount, state.templates);
          if (!nextTemplate) return;

          pushHistory(state);

          // Keep the exact list of assetId + crop on this spread
          const pool = [...assignedAssets];
          const newAssignments: SlotAssignment[] = nextTemplate.slots.map((slot, idx) => {
            const saved = pool[idx];
            if (saved) {
              return { slotId: slot.id, assetId: saved.assetId, crop: { ...saved.crop } };
            }
            return { slotId: slot.id, assetId: null, crop: createDefaultCrop() };
          });

          spread.templateId = nextTemplate.id;
          spread.overrideSlots = undefined;
          spread.layoutMode = 'manual';
          spread.assignments = newAssignments;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Shuffle -> ${nextTemplate.name}`;
        }),

      toggleMirrorX: () =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          pushHistory(state);
          spread.isMirroredX = !spread.isMirroredX;
          state.statusMessage = spread.isMirroredX ? 'Đã lật ngang spread' : 'Đã bỏ lật ngang';
        }),

      toggleMirrorY: () =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          pushHistory(state);
          spread.isMirroredY = !spread.isMirroredY;
          state.statusMessage = spread.isMirroredY ? 'Đã lật dọc spread' : 'Đã bỏ lật dọc';
        }),

      addSlot: (dropPos, assetId = null) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const template = getTemplateById(spread.templateId);
          const baseSlots = spread.overrideSlots
            ? [...spread.overrideSlots]
            : (template?.slots ?? []).map((s) => ({ ...s }));

          pushHistory(state);

          const newSlot = createAddedSlot(baseSlots, dropPos);
          baseSlots.push(newSlot);

          // Write into overrideSlots without touching existing assignments, crops, or typoLayers
          spread.overrideSlots = baseSlots;
          spread.layoutMode = 'manual';
          spread.assignments.push({
            slotId: newSlot.id,
            assetId,
            crop: createDefaultCrop(),
          });
          state.selectedSlotId = newSlot.id;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Đã thêm khung ảnh (${baseSlots.length} slot) — giữ nguyên crop & typo`;
        }),

      removeSlot: (slotId) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const template = getTemplateById(spread.templateId);
          const baseSlots = spread.overrideSlots
            ? [...spread.overrideSlots]
            : (template?.slots ?? []).map((s) => ({ ...s }));

          if (baseSlots.length <= 1) {
            state.statusMessage = 'Spread cần ít nhất 1 khung ảnh';
            return;
          }

          const targetId =
            slotId ??
            (state.selectedSlotId && baseSlots.some((s) => s.id === state.selectedSlotId)
              ? state.selectedSlotId
              : baseSlots[baseSlots.length - 1].id);

          const idx = baseSlots.findIndex((s) => s.id === targetId);
          if (idx === -1) return;

          pushHistory(state);

          // Remove only the target slot; keep every other slot's geometry, assetId, crop, and typoLayers!
          baseSlots.splice(idx, 1);
          spread.overrideSlots = baseSlots;
          spread.layoutMode = 'manual';
          spread.assignments = spread.assignments.filter((a) => a.slotId !== targetId);

          if (state.selectedSlotId === targetId) state.selectedSlotId = null;
          if (state.croppingSlotId === targetId) state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Đã bớt 1 khung ảnh (${baseSlots.length} slot) — giữ nguyên crop & typo`;
        }),

      updateSlotGeometry: (slotId, patch) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const template = getTemplateById(spread.templateId);
          const baseSlots = spread.overrideSlots
            ? spread.overrideSlots
            : (template?.slots ?? []).map((s) => ({ ...s }));

          const target = baseSlots.find((s) => s.id === slotId);
          if (!target) return;

          if (!spread.overrideSlots) {
            spread.overrideSlots = baseSlots;
          }
          spread.layoutMode = 'manual';
          Object.assign(target, patch);
        }),

      assignAssetToSlot: (slotId, assetId) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          pushHistory(state);

          let existing = spread.assignments.find((a) => a.slotId === slotId);
          if (!existing) {
            existing = { slotId, assetId, crop: createDefaultCrop() };
            spread.assignments.push(existing);
          } else {
            if (existing.assetId !== assetId) {
              existing.assetId = assetId;
              existing.crop = createDefaultCrop();
            }
          }
          recomputeUsedCounts(state.project);
        }),

      swapSlotAssets: (slotIdA, slotIdB) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread || slotIdA === slotIdB) return;
          pushHistory(state);

          let a = spread.assignments.find((item) => item.slotId === slotIdA);
          let b = spread.assignments.find((item) => item.slotId === slotIdB);
          if (!a) {
            a = { slotId: slotIdA, assetId: null, crop: createDefaultCrop() };
            spread.assignments.push(a);
          }
          if (!b) {
            b = { slotId: slotIdB, assetId: null, crop: createDefaultCrop() };
            spread.assignments.push(b);
          }

          const tempAssetId = a.assetId;
          const tempCrop = { ...a.crop };
          a.assetId = b.assetId;
          a.crop = { ...b.crop };
          b.assetId = tempAssetId;
          b.crop = tempCrop;
          recomputeUsedCounts(state.project);
        }),

      updateSlotCrop: (slotId, cropPatch) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          let existing = spread.assignments.find((a) => a.slotId === slotId);
          if (!existing) {
            existing = { slotId, assetId: null, crop: createDefaultCrop() };
            spread.assignments.push(existing);
          }
          existing.crop = {
            ...existing.crop,
            ...cropPatch,
          };
        }),

      resetSlotCrop: (slotId) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const existing = spread.assignments.find((a) => a.slotId === slotId);
          if (existing) {
            pushHistory(state);
            existing.crop = createDefaultCrop();
          }
        }),

      setGapPercent: (gap) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          spread.gapPercent = Math.max(0, Math.min(6, gap));
        }),

      setPaddingPercent: (padding) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          spread.paddingPercent = Math.max(0, Math.min(12, padding));
        }),

      setBackgroundColor: (color) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          spread.backgroundColor = color;
        }),

      autoFillUnused: () => {
        const snapshot = get();
        const unused = snapshot.project.assets.filter((a) => a.usedCount === 0);
        if (unused.length === 0) {
          set((state) => {
            state.statusMessage = 'Không còn ảnh chưa dùng để Auto-Fill';
          });
          return 0;
        }

        const groups = partitionAssetsForAutoFill(unused);
        const spreadAspect =
          snapshot.project.preset.spreadWidth / snapshot.project.preset.spreadHeight;

        let createdCount = 0;

        set((state) => {
          pushHistory(state);

          // If there is a single completely empty spread, reuse it first
          const firstEmptyIdx = state.project.spreads.findIndex((s) =>
            s.assignments.every((a) => a.assetId === null)
          );

          let prevTemplateId: string | undefined;

          groups.forEach((group, gIdx) => {
            const match = matchBestTemplate(group, state.templates, spreadAspect, prevTemplateId);
            if (!match) return;
            prevTemplateId = match.template.id;

            const assignments: SlotAssignment[] = match.template.slots.map((slot, sIdx) => ({
              slotId: slot.id,
              assetId: match.orderedAssetIds[sIdx] || null,
              crop: createDefaultCrop(),
            }));

            if (gIdx === 0 && firstEmptyIdx !== -1) {
              const target = state.project.spreads[firstEmptyIdx];
              target.layoutMode = 'auto';
              target.templateId = match.template.id;
              target.isMirroredX = match.isMirroredX;
              target.isMirroredY = false;
              target.overrideSlots = undefined;
              target.assignments = assignments;
              state.project.activeSpreadId = target.id;
            } else {
              const newSpread: SpreadState = {
                id: `spread_${Date.now()}_${gIdx}_${Math.floor(Math.random() * 10000)}`,
                index: state.project.spreads.length,
                layoutMode: 'auto',
                templateId: match.template.id,
                isMirroredX: match.isMirroredX,
                isMirroredY: false,
                gapPercent: 1.5,
                paddingPercent: 0,
                backgroundColor: '#FFFFFF',
                assignments,
                typoLayers: [],
              };
              state.project.spreads.push(newSpread);
              if (gIdx === 0) {
                state.project.activeSpreadId = newSpread.id;
              }
            }
            createdCount++;
          });

          state.project.spreads.forEach((s, i) => {
            s.index = i;
          });
          recomputeUsedCounts(state.project);
          state.statusMessage = `Auto-Fill hoàn tất: dàn ${unused.length} ảnh vào ${createdCount} trang đôi`;
        });

        return createdCount;
      },

      addTypoLayer: (layer) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          pushHistory(state);
          spread.typoLayers.push(layer);
        }),

      updateTypoLayer: (id, patch) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const layer = spread.typoLayers.find((t) => t.id === id);
          if (layer) Object.assign(layer, patch);
        }),

      removeTypoLayer: (id) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          pushHistory(state);
          spread.typoLayers = spread.typoLayers.filter((t) => t.id !== id);
          if (state.selectedTypoId === id) {
            state.selectedTypoId = null;
          }
        }),

      undo: () =>
        set((state) => {
          const prev = state.history.pop();
          if (!prev) return;
          state.future.push(cloneSnapshot(state.project));
          state.project.spreads = prev.spreads;
          state.project.activeSpreadId = prev.activeSpreadId;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = 'Đã hoàn tác (Undo)';
        }),

      redo: () =>
        set((state) => {
          const next = state.future.pop();
          if (!next) return;
          state.history.push(cloneSnapshot(state.project));
          state.project.spreads = next.spreads;
          state.project.activeSpreadId = next.activeSpreadId;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = 'Đã làm lại (Redo)';
        }),
    };
  })
);
