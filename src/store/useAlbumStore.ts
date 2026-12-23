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
  unmirrorPointForSpread,
} from '@/utils/layoutMatcher';

export type FilmstripFilter = 'all' | 'unused' | 'used';

export const ALBUM_PRESETS = presetsData as AlbumPreset[];
export const LAYOUT_TEMPLATES = templatesData as LayoutTemplate[];

const MAX_HISTORY = 50;

interface HistorySnapshot {
  preset: AlbumPreset;
  spreads: SpreadState[];
  activeSpreadId: string;
}

function createInitialSpread(
  index: number,
  templates: LayoutTemplate[],
  templateId = 'tpl_2_asym_landscape'
): SpreadState {
  const tpl = templates.find((t) => t.id === templateId) ?? templates[0];
  return {
    id: `spread_${Date.now()}_${index}_${Math.floor(Math.random() * 10000)}`,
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

function cloneSnapshot(project: AlbumProject): HistorySnapshot {
  return JSON.parse(
    JSON.stringify({
      preset: project.preset,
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
  setProjectName: (name: string) => void;
  setPreset: (presetId: string) => void;
  setPresetsAndTemplates: (presets?: AlbumPreset[], templates?: LayoutTemplate[]) => void;
  addAssets: (newAssets: PhotoAsset[]) => void;
  removeAsset: (assetId: string) => void;
  exportProjectJson: () => string;
  loadProjectJson: (rawJson: string) => boolean;

  // Spreads
  addSpread: (templateId?: string) => void;
  duplicateSpread: (spreadId: string) => void;
  reorderSpreads: (fromIndex: number, toIndex: number) => void;
  deleteSpread: (spreadId: string) => void;
  setActiveSpread: (spreadId: string) => void;

  // Layout operations (preserve assetId, crop, typoLayers)
  applyTemplate: (templateId: string) => void;
  shuffleLayout: () => void;
  toggleMirrorX: () => void;
  toggleMirrorY: () => void;
  addSlot: (dropPos?: { x: number; y: number }, assetId?: string | null) => void;
  removeSlot: (slotId?: string) => void;
  updateSlotGeometry: (
    slotId: string,
    patch: Partial<Pick<SlotDefinition, 'x' | 'y' | 'w' | 'h'>>,
    recordHistory?: boolean
  ) => void;

  // Assignments & Crop
  assignAssetToSlot: (slotId: string, assetId: string | null) => void;
  swapSlotAssets: (slotIdA: string, slotIdB: string) => void;
  updateSlotCrop: (
    slotId: string,
    cropPatch: Partial<CropState>,
    recordHistory?: boolean
  ) => void;
  resetSlotCrop: (slotId: string) => void;

  // Style
  setGapPercent: (gap: number, recordHistory?: boolean) => void;
  setPaddingPercent: (padding: number, recordHistory?: boolean) => void;
  setBackgroundColor: (color: string, recordHistory?: boolean) => void;

  // Auto-Fill
  autoFillUnused: () => number;

  // Typo layers
  addTypoLayer: (layer: TypoLayer) => void;
  updateTypoLayer: (
    id: string,
    patch: Partial<TypoLayer>,
    recordHistory?: boolean
  ) => void;
  removeTypoLayer: (id: string) => void;

  // Undo / Redo
  commitHistory: () => void;
  undo: () => void;
  redo: () => void;
}

const initialSpread = createInitialSpread(0, LAYOUT_TEMPLATES, 'tpl_2_asym_landscape');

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

    const getTemplateMut = (state: AlbumStoreState, id: string): LayoutTemplate | undefined => {
      return state.templates.find((t) => t.id === id);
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
          if (slotId) {
            const spread = getActiveSpreadMut(state);
            const assignment = spread?.assignments.find((a) => a.slotId === slotId);
            // Prevent entering crop mode on an empty slot
            if (!assignment?.assetId) {
              return;
            }
            state.croppingSlotId = slotId;
            state.selectedSlotId = slotId;
            state.selectedTypoId = null;
          } else {
            state.croppingSlotId = null;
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

      setProjectName: (name) =>
        set((state) => {
          state.project.name = name;
        }),

      setPreset: (presetId) =>
        set((state) => {
          const found = state.presets.find((p) => p.id === presetId);
          if (found && found.id !== state.project.preset.id) {
            pushHistory(state);
            state.project.preset = found;
            state.statusMessage = `Đã đổi khổ album: ${found.name}`;
          }
        }),

      setPresetsAndTemplates: (presets, templates) =>
        set((state) => {
          if (presets && presets.length > 0) {
            state.presets = presets;
            const match = presets.find((p) => p.id === state.project.preset.id);
            if (match) state.project.preset = match;
          }
          if (templates && templates.length > 0) {
            state.templates = templates;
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
          const target = state.project.assets.find((a) => a.id === assetId);
          if (!target) return;
          pushHistory(state);
          if (target.thumbPath.startsWith('blob:') && typeof URL !== 'undefined') {
            try {
              URL.revokeObjectURL(target.thumbPath);
            } catch {
              // Ignore revoke errors
            }
          }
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
          state.statusMessage = `Đã xóa ảnh ${target.fileName}`;
        }),

      exportProjectJson: () => {
        const { project } = get();
        return JSON.stringify(
          {
            schemaVersion: 1,
            savedAt: new Date().toISOString(),
            project,
          },
          null,
          2
        );
      },

      loadProjectJson: (rawJson) => {
        try {
          const parsed = JSON.parse(rawJson) as { project?: AlbumProject } | AlbumProject;
          const loaded = 'project' in parsed && parsed.project ? parsed.project : (parsed as AlbumProject);
          if (
            !loaded ||
            !loaded.preset ||
            !Array.isArray(loaded.spreads) ||
            loaded.spreads.length === 0 ||
            !Array.isArray(loaded.assets)
          ) {
            return false;
          }

          set((state) => {
            state.project = {
              ...loaded,
              activeSpreadId:
                loaded.spreads.some((s) => s.id === loaded.activeSpreadId)
                  ? loaded.activeSpreadId
                  : loaded.spreads[0].id,
            };
            state.project.spreads.forEach((s, i) => {
              s.index = i;
            });
            recomputeUsedCounts(state.project);
            state.history = [];
            state.future = [];
            state.selectedSlotId = null;
            state.selectedTypoId = null;
            state.croppingSlotId = null;
            state.statusMessage = `Đã mở dự án "${state.project.name}" (${state.project.spreads.length} trang đôi)`;
          });
          return true;
        } catch {
          return false;
        }
      },

      addSpread: (templateId) =>
        set((state) => {
          pushHistory(state);
          const nextIndex = state.project.spreads.length;
          const spread = createInitialSpread(
            nextIndex,
            state.templates,
            templateId ?? 'tpl_2_asym_landscape'
          );
          state.project.spreads.push(spread);
          state.project.activeSpreadId = spread.id;
          state.selectedSlotId = null;
          state.selectedTypoId = null;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
        }),

      duplicateSpread: (spreadId) =>
        set((state) => {
          const idx = state.project.spreads.findIndex((s) => s.id === spreadId);
          if (idx === -1) return;
          pushHistory(state);
          const source = state.project.spreads[idx];
          const copy = JSON.parse(JSON.stringify(source)) as SpreadState;
          copy.id = `spread_${Date.now()}_dup_${Math.floor(Math.random() * 10000)}`;
          copy.typoLayers = copy.typoLayers.map((t, i) => ({
            ...t,
            id: `typo_${Date.now()}_${i}_${Math.floor(Math.random() * 1000)}`,
          }));
          state.project.spreads.splice(idx + 1, 0, copy);
          state.project.spreads.forEach((s, i) => {
            s.index = i;
          });
          state.project.activeSpreadId = copy.id;
          state.selectedSlotId = null;
          state.selectedTypoId = null;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Đã nhân bản Spread #${idx + 1}`;
        }),

      reorderSpreads: (fromIndex, toIndex) =>
        set((state) => {
          const len = state.project.spreads.length;
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= len ||
            toIndex >= len
          ) {
            return;
          }
          pushHistory(state);
          const [moved] = state.project.spreads.splice(fromIndex, 1);
          state.project.spreads.splice(toIndex, 0, moved);
          state.project.spreads.forEach((s, i) => {
            s.index = i;
          });
          state.statusMessage = `Đã chuyển Spread #${fromIndex + 1} sang vị trí #${toIndex + 1}`;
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
            const fallback =
              state.project.spreads[Math.min(idx, state.project.spreads.length - 1)];
            state.project.activeSpreadId = fallback.id;
          }
          state.selectedSlotId = null;
          state.selectedTypoId = null;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
        }),

      setActiveSpread: (spreadId) =>
        set((state) => {
          if (state.project.spreads.some((s) => s.id === spreadId)) {
            state.project.activeSpreadId = spreadId;
            state.selectedSlotId = null;
            state.selectedTypoId = null;
            state.croppingSlotId = null;
          }
        }),

      applyTemplate: (templateId) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          const template = getTemplateMut(state, templateId);
          if (!spread || !template) return;

          pushHistory(state);

          // Two-pass assignment: preserve matching slotIds first without duplicating assets,
          // then place any remaining assigned photos into free slots in order.
          const assignedList = spread.assignments.filter((a) => a.assetId !== null);
          const consumed = new Set<number>();

          const newAssignments: SlotAssignment[] = template.slots.map((slot) => ({
            slotId: slot.id,
            assetId: null,
            crop: createDefaultCrop(),
          }));

          for (let i = 0; i < template.slots.length; i++) {
            const matchIdx = assignedList.findIndex(
              (a, idx) => !consumed.has(idx) && a.slotId === template.slots[i].id
            );
            if (matchIdx !== -1) {
              consumed.add(matchIdx);
              newAssignments[i] = {
                slotId: template.slots[i].id,
                assetId: assignedList[matchIdx].assetId,
                crop: { ...assignedList[matchIdx].crop },
              };
            }
          }

          let cursor = 0;
          for (let i = 0; i < newAssignments.length; i++) {
            if (newAssignments[i].assetId !== null) continue;
            while (cursor < assignedList.length && consumed.has(cursor)) {
              cursor++;
            }
            if (cursor < assignedList.length) {
              consumed.add(cursor);
              newAssignments[i] = {
                slotId: newAssignments[i].slotId,
                assetId: assignedList[cursor].assetId,
                crop: { ...assignedList[cursor].crop },
              };
            }
          }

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
          const currentTemplate = getTemplateMut(state, spread.templateId);
          const currentSlots = spread.overrideSlots ?? currentTemplate?.slots ?? [];
          const assignedAssets = spread.assignments.filter((a) => a.assetId !== null);
          const targetCount = Math.max(1, currentSlots.length || assignedAssets.length);

          const nextTemplate = getShuffleTemplate(spread.templateId, targetCount, state.templates);
          if (!nextTemplate) return;

          pushHistory(state);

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
          state.statusMessage = `Shuffle → ${nextTemplate.name}`;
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
          const template = getTemplateMut(state, spread.templateId);
          const baseSlots = spread.overrideSlots
            ? [...spread.overrideSlots]
            : (template?.slots ?? []).map((s) => ({ ...s }));

          pushHistory(state);

          // Un-mirror drop position if spread is mirrored so the slot lands right under the cursor
          const normalizedDrop = dropPos
            ? unmirrorPointForSpread(dropPos, spread)
            : undefined;
          const newSlot = createAddedSlot(baseSlots, normalizedDrop);
          baseSlots.push(newSlot);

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
          const template = getTemplateMut(state, spread.templateId);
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

          baseSlots.splice(idx, 1);
          spread.overrideSlots = baseSlots;
          spread.layoutMode = 'manual';
          spread.assignments = spread.assignments.filter((a) => a.slotId !== targetId);

          if (state.selectedSlotId === targetId) state.selectedSlotId = null;
          if (state.croppingSlotId === targetId) state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = `Đã bớt 1 khung ảnh (${baseSlots.length} slot) — giữ nguyên crop & typo`;
        }),

      updateSlotGeometry: (slotId, patch, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const template = getTemplateMut(state, spread.templateId);
          const baseSlots = spread.overrideSlots
            ? spread.overrideSlots
            : (template?.slots ?? []).map((s) => ({ ...s }));

          const target = baseSlots.find((s) => s.id === slotId);
          if (!target) return;

          if (recordHistory) {
            pushHistory(state);
          }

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
          } else if (existing.assetId !== assetId) {
            existing.assetId = assetId;
            existing.crop = createDefaultCrop();
          }
          if (assetId === null && state.croppingSlotId === slotId) {
            state.croppingSlotId = null;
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
          state.statusMessage = 'Đã hoán đổi 2 ảnh trên trang';
        }),

      updateSlotCrop: (slotId, cropPatch, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          if (recordHistory) {
            pushHistory(state);
          }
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

      setGapPercent: (gap, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          if (recordHistory) {
            pushHistory(state);
          }
          spread.gapPercent = Math.max(0, Math.min(6, gap));
        }),

      setPaddingPercent: (padding, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          if (recordHistory) {
            pushHistory(state);
          }
          spread.paddingPercent = Math.max(0, Math.min(12, padding));
        }),

      setBackgroundColor: (color, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread || spread.backgroundColor === color) return;
          if (recordHistory) {
            pushHistory(state);
          }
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

          // If there is a completely empty spread, reuse it first
          const firstEmptyIdx = state.project.spreads.findIndex((s) =>
            s.assignments.every((a) => a.assetId === null)
          );

          let prevTemplateId: string | undefined;

          groups.forEach((group, gIdx) => {
            const preferMirrored = gIdx % 2 === 1;
            const match = matchBestTemplate(
              group,
              state.templates,
              spreadAspect,
              prevTemplateId,
              preferMirrored
            );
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

      updateTypoLayer: (id, patch, recordHistory = true) =>
        set((state) => {
          const spread = getActiveSpreadMut(state);
          if (!spread) return;
          const layer = spread.typoLayers.find((t) => t.id === id);
          if (!layer) return;
          if (recordHistory) {
            pushHistory(state);
          }
          Object.assign(layer, patch);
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

      commitHistory: () =>
        set((state) => {
          pushHistory(state);
        }),

      undo: () =>
        set((state) => {
          const prev = state.history.pop();
          if (!prev) return;
          state.future.push(cloneSnapshot(state.project));
          state.project.preset = prev.preset;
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
          state.project.preset = next.preset;
          state.project.spreads = next.spreads;
          state.project.activeSpreadId = next.activeSpreadId;
          state.croppingSlotId = null;
          recomputeUsedCounts(state.project);
          state.statusMessage = 'Đã làm lại (Redo)';
        }),
    };
  })
);
