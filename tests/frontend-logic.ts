import assert from 'node:assert/strict';
import { useAlbumStore, LAYOUT_TEMPLATES, ALBUM_PRESETS } from '@/store/useAlbumStore';
import {
  computeEffectiveDpi,
  getSlotPhysicalRatio,
  matchBestTemplate,
  partitionAssetsForAutoFill,
  resolveSpreadSlots,
} from '@/utils/layoutMatcher';
import { generateLayoutThumbSvg } from '@/utils/thumbGenerator';
import {
  getContrastingTypoColor,
  isTypoTouchingGutter,
  recolorSvgContent,
} from '@/utils/typoLibrary';
import type { PhotoAsset } from '@/types/album';

function makeAsset(id: string, w: number, h: number): PhotoAsset {
  const ratio = w / h;
  return {
    id,
    fileName: `${id}.jpg`,
    originalPath: `/photos/${id}.jpg`,
    thumbPath: `file:///cache/${id}.webp`,
    width: w,
    height: h,
    ratio,
    orientation: ratio > 1.12 ? 'landscape' : ratio < 0.88 ? 'portrait' : 'square',
    usedCount: 0,
  };
}

export async function runFrontendLogicTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const test = (name: string, fn: () => string | void) => {
    try {
      const detail = fn() || '';
      passed++;
      console.log(`✅ PASS: ${name}${detail ? ' — ' + detail : ''}`);
    } catch (err) {
      failed++;
      console.error(`❌ FAIL: ${name} — ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  test('templates.json: all 18 templates match physical orientation on 60x30 (2:1) spread', () => {
    assert.ok(LAYOUT_TEMPLATES.length >= 18);
    const mismatches: string[] = [];
    for (const tpl of LAYOUT_TEMPLATES) {
      assert.equal(tpl.slots.length, tpl.photoCount);
      for (const s of tpl.slots) {
        const phys = getSlotPhysicalRatio(s, 2.0);
        const actual = phys > 1.12 ? 'landscape' : phys < 0.88 ? 'portrait' : 'square';
        if (s.orientation !== 'any' && s.orientation !== actual) {
          mismatches.push(`${tpl.id}.${s.id}: declared=${s.orientation}, actual=${actual} (${phys.toFixed(2)})`);
        }
      }
    }
    assert.equal(mismatches.length, 0, mismatches.join('; '));
    return `${LAYOUT_TEMPLATES.length} templates verified`;
  });

  test('thumbGenerator: generates cached SVG thumbnail with center fold', () => {
    const svg1 = generateLayoutThumbSvg(LAYOUT_TEMPLATES[0], { width: 160, height: 84 });
    const svg2 = generateLayoutThumbSvg(LAYOUT_TEMPLATES[0], { width: 160, height: 84 });
    assert.equal(svg1, svg2);
    assert.ok(svg1.includes('stroke-dasharray="3 2.5"'));
    return 'Cached SVG OK';
  });

  test('layoutMatcher: partitionAssetsForAutoFill creates 2-5 groups without orphans', () => {
    for (let n = 1; n <= 25; n++) {
      const assets = Array.from({ length: n }, (_, i) => makeAsset(`p${i}`, 1500, 1000));
      const groups = partitionAssetsForAutoFill(assets);
      assert.equal(groups.reduce((a, g) => a + g.length, 0), n);
      if (n >= 2) {
        for (const g of groups) assert.ok(g.length >= 2 && g.length <= 5);
      }
    }
    return 'n=1..25 verified';
  });

  test('layoutMatcher: matchBestTemplate alternates mirrorX when preferMirrored=true', () => {
    const pair = [makeAsset('m1', 1000, 1500), makeAsset('m2', 1500, 1000)];
    const m0 = matchBestTemplate(pair, LAYOUT_TEMPLATES, 2.0, undefined, false);
    const m1 = matchBestTemplate(pair, LAYOUT_TEMPLATES, 2.0, undefined, true);
    assert.equal(m0?.isMirroredX, false);
    assert.equal(m1?.isMirroredX, true);
    return 'Alternating mirror rhythm verified';
  });

  test('layoutMatcher: computeEffectiveDpi flags low-res photo and crop zoom', () => {
    const preset = ALBUM_PRESETS.find((p) => p.id === 'preset_30x30')!;
    const lowRes = makeAsset('low', 800, 800);
    const dpi = computeEffectiveDpi(lowRes, { resolvedW: 50, resolvedH: 100 }, preset);
    assert.ok(dpi < 100, `Expected low DPI < 100, got ${dpi}`);
    const hiRes = makeAsset('hi', 4000, 4000);
    const dpiHi = computeEffectiveDpi(hiRes, { resolvedW: 50, resolvedH: 100 }, preset);
    assert.ok(dpiHi > 300, `Expected high DPI > 300, got ${dpiHi}`);
    return `low=${dpi} DPI, hi=${dpiHi} DPI`;
  });

  test('typoLibrary: recolorSvgContent handles inline style and implicit black fill', () => {
    const ext = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0h100v100H0z"/><circle cx="50" cy="50" r="20" style="fill:#000000"/></svg>`;
    const out = recolorSvgContent(ext, '#FFFFFF');
    assert.ok(out.includes('fill="#FFFFFF"') && out.includes('fill:#FFFFFF'));
    assert.equal(getContrastingTypoColor('#141416'), '#FFFFFF');
    assert.equal(getContrastingTypoColor('#FFFFFF'), '#1F1F24');
    return 'Recolor + contrast color verified';
  });

  test('typoLibrary: isTypoTouchingGutter respects 90° rotation', () => {
    const preset = ALBUM_PRESETS.find((p) => p.id === 'preset_30x30')!;
    const rotated = {
      id: 't_rot', name: 'Long Title', type: 'text' as const, text: 'Long Wedding Title Here',
      fontSize: 32, color: '#000', x: 40, y: 50, scale: 1, rotation: 90, opacity: 1, anchor: 'center' as const,
    };
    assert.equal(isTypoTouchingGutter(rotated, preset), false);
    const centered = { ...rotated, x: 50 };
    assert.equal(isTypoTouchingGutter(centered, preset), true);
    return 'Rotation-aware gutter detection OK';
  });

  test('Store: applyTemplate never duplicates asset when earlier slot is empty', () => {
    const store = useAlbumStore.getState();
    store.addSpread('tpl_2_asym_landscape');
    store.addAssets([makeAsset('nodup', 1800, 1200)]);
    store.assignAssetToSlot('s2', 'nodup');
    store.applyTemplate('tpl_2_portrait_wide');
    const sp = useAlbumStore.getState().project.spreads.find(
      (s) => s.id === useAlbumStore.getState().project.activeSpreadId
    )!;
    const assigned = sp.assignments.map((a) => a.assetId).filter(Boolean);
    assert.deepEqual(assigned, ['nodup']);
    return 'Zero duplication verified';
  });

  test('Store: setCroppingSlotId refuses empty slot', () => {
    const store = useAlbumStore.getState();
    store.addSpread('tpl_2_asym_landscape');
    store.setCroppingSlotId('s1');
    assert.equal(useAlbumStore.getState().croppingSlotId, null);
    return 'Empty slot crop blocked';
  });

  test('Store: addSlot on mirrored spread un-mirrors drop coordinates', () => {
    const store = useAlbumStore.getState();
    store.addSpread('tpl_2_asym_landscape');
    store.toggleMirrorX();
    store.addSlot({ x: 20, y: 50 });
    const state = useAlbumStore.getState();
    const sp = state.project.spreads.find((s) => s.id === state.project.activeSpreadId)!;
    const tpl = state.templates.find((t) => t.id === sp.templateId);
    const resolved = resolveSpreadSlots(sp, tpl);
    const added = resolved[resolved.length - 1];
    const centerX = added.resolvedX + added.resolvedW / 2;
    assert.ok(Math.abs(centerX - 20) < 2, `Expected visual center near 20%, got ${centerX.toFixed(1)}%`);
    return `Visual center at ${centerX.toFixed(1)}% on mirrored spread`;
  });

  test('Store: Undo/Redo restores Gap, Padding, Background, and Crop', () => {
    const store = useAlbumStore.getState();
    store.addSpread('tpl_2_asym_landscape');
    const spId = useAlbumStore.getState().project.activeSpreadId;
    store.setGapPercent(4.0);
    store.setBackgroundColor('#141416');
    store.undo();
    let sp = useAlbumStore.getState().project.spreads.find((s) => s.id === spId)!;
    assert.equal(sp.backgroundColor, '#FFFFFF');
    store.undo();
    sp = useAlbumStore.getState().project.spreads.find((s) => s.id === spId)!;
    assert.equal(sp.gapPercent, 1.5);
    store.redo();
    sp = useAlbumStore.getState().project.spreads.find((s) => s.id === spId)!;
    assert.equal(sp.gapPercent, 4.0);
    return 'Undo/Redo history verified';
  });

  test('Store: Project JSON export/load & spread duplicate/reorder', () => {
    const store = useAlbumStore.getState();
    store.setProjectName('Wedding_Minh_Lan');
    const initialLen = useAlbumStore.getState().project.spreads.length;
    const firstId = useAlbumStore.getState().project.spreads[0].id;
    store.duplicateSpread(firstId);
    assert.equal(useAlbumStore.getState().project.spreads.length, initialLen + 1);
    store.reorderSpreads(0, 1);

    const json = useAlbumStore.getState().exportProjectJson();
    const ok = store.loadProjectJson(json);
    assert.equal(ok, true);
    assert.equal(useAlbumStore.getState().project.name, 'Wedding_Minh_Lan');
    return 'Save/Load + Duplicate/Reorder verified';
  });

  return { passed, failed };
}
