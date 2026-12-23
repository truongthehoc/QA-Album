import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const require = createRequire(path.join(repoRoot, 'package.json'));

const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');
const { readPsd } = require('ag-psd');
const { scanAndCacheImages } = require(path.join(repoRoot, 'dist-electron/services/imageScanner.js'));
const { exportAlbum } = require(path.join(repoRoot, 'dist-electron/services/exportEngine.js'));

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    const detail = await fn();
    passed++;
    console.log(`✅ PASS: ${name}${detail ? ' — ' + detail : ''}`);
  } catch (err) {
    failed++;
    console.error(`❌ FAIL: ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function runBackendTests() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albumflow-test-'));
  const photosDir = path.join(tmpDir, 'photos');
  const nestedDir = path.join(photosDir, 'nested');
  const cacheDir = path.join(tmpDir, 'cache');
  const outDir = path.join(tmpDir, 'export');
  await fs.mkdir(nestedDir, { recursive: true });

  const landscapeJpg = path.join(photosDir, '01_landscape.jpg');
  const portraitPng = path.join(photosDir, '02_portrait.png');
  const squareWebp = path.join(nestedDir, '03_square.webp');
  const exifRotJpg = path.join(nestedDir, '04_exif_rot6.jpg');
  const corruptJpg = path.join(nestedDir, '05_corrupt.jpg');
  const samplePngTypo = path.join(tmpDir, 'watermark.png');

  await sharp({ create: { width: 1800, height: 1200, channels: 3, background: { r: 220, g: 80, b: 60 } } })
    .jpeg({ quality: 90 })
    .toFile(landscapeJpg);

  await sharp({ create: { width: 900, height: 1400, channels: 4, background: { r: 40, g: 120, b: 200, alpha: 1 } } })
    .png()
    .toFile(portraitPng);

  await sharp({ create: { width: 1200, height: 1200, channels: 3, background: { r: 60, g: 180, b: 90 } } })
    .webp()
    .toFile(squareWebp);

  await sharp({ create: { width: 1600, height: 1000, channels: 3, background: { r: 200, g: 150, b: 30 } } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toFile(exifRotJpg);

  await fs.writeFile(corruptJpg, Buffer.from('NOT A REAL JPEG'));

  await sharp({ create: { width: 200, height: 80, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } })
    .png()
    .toFile(samplePngTypo);

  const svgTypo = await fs.readFile(path.join(repoRoot, 'assets/typos/forever_always.svg'), 'utf-8');

  try {
    await test('imageScanner: recursive scan, EXIF orientation 6, file URL, cache hit, corrupt error', async () => {
      const res = await scanAndCacheImages([photosDir], cacheDir);
      assert.equal(res.assets.length, 4);
      assert.equal(res.errors.length, 1);

      const byName = new Map(res.assets.map((a) => [a.fileName, a]));
      const rot = byName.get('04_exif_rot6.jpg');
      assert.equal(rot.width, 1000);
      assert.equal(rot.height, 1600);
      assert.equal(rot.orientation, 'portrait');
      assert.ok(rot.thumbPath.startsWith('file:///'), `Expected valid file:/// URL, got ${rot.thumbPath}`);

      const thumbFile = fileURLToPath(rot.thumbPath);
      const tMeta = await sharp(thumbFile).metadata();
      assert.equal(tMeta.format, 'webp');
      assert.ok(Math.max(tMeta.width, tMeta.height) <= 1000);

      const stat1 = await fs.stat(thumbFile);
      await new Promise((r) => setTimeout(r, 25));
      await scanAndCacheImages([photosDir], cacheDir);
      const stat2 = await fs.stat(thumbFile);
      assert.equal(stat1.mtimeMs, stat2.mtimeMs);
      return `${res.assets.length} valid, 1 corrupt, cache hit OK`;
    });

    const makeRequest = (format, overrides = {}) => ({
      format,
      outputDir: outDir,
      projectName: 'QA Test Album',
      spreadWidthCm: 20,
      spreadHeightCm: 10,
      dpi: 300,
      spreads: [
        {
          index: 0,
          backgroundColor: '#FFFFFF',
          slots: [
            { id: 's1', x: 5, y: 10, w: 42, h: 80, zIndex: 0, originalPath: landscapeJpg, crop: { scale: 1.5, offsetX: 0.25, offsetY: -0.2 } },
            { id: 's2', x: 53, y: 10, w: 42, h: 80, zIndex: 1, originalPath: exifRotJpg, crop: { scale: 1, offsetX: 0, offsetY: 0 } },
          ],
          typoLayers: [
            { id: 't1', name: 'Forever & Always', type: 'svg', svgContent: svgTypo, color: '#D4A853', x: 26, y: 80, scale: 1, rotation: 0, opacity: 0.5 },
            { id: 't2', name: 'Custom Text', type: 'text', text: 'Hello Wedding', fontFamily: 'Georgia, serif', fontSize: 32, color: '#1F1F24', x: 74, y: 20, scale: 1, rotation: 5, opacity: 0.8 },
            { id: 't3', name: 'Watermark', type: 'png', src: `file://${samplePngTypo}`, color: '#1F1F24', x: 74, y: 85, scale: 0.8, rotation: 0, opacity: 0.3 },
          ],
        },
      ],
      ...overrides,
    });

    await test('exportEngine: JPG 300 DPI + progress callback', async () => {
      const progressEvents = [];
      const res = await exportAlbum(makeRequest('jpg'), (p) => progressEvents.push(p));
      assert.equal(res.success, true);
      assert.equal(progressEvents.length, 1);
      const meta = await sharp(res.outputFiles[0]).metadata();
      assert.equal(meta.format, 'jpeg');
      assert.equal(meta.density, 300);
      return `${meta.width}x${meta.height} @ ${meta.density} DPI`;
    });

    await test('exportEngine: PNG 300 DPI with bleed expansion', async () => {
      const res = await exportAlbum(makeRequest('png', { projectName: 'BleedTest', includeBleed: true, bleedMm: 3 }));
      assert.equal(res.success, true);
      const meta = await sharp(res.outputFiles[0]).metadata();
      const trimW = Math.round((20 / 2.54) * 300);
      const bleedPx = Math.round((0.3 / 2.54) * 300);
      assert.equal(meta.width, trimW + bleedPx * 2);
      return `${meta.width}x${meta.height} (includes +3mm bleed)`;
    });

    await test('exportEngine: PDF exact cm physical dimensions', async () => {
      const res = await exportAlbum(makeRequest('pdf'));
      assert.equal(res.success, true);
      const doc = await PDFDocument.load(await fs.readFile(res.outputFiles[0]));
      const { width, height } = doc.getPage(0).getSize();
      assert.ok(Math.abs(width / 28.3464566929 - 20) < 0.01);
      assert.ok(Math.abs(height / 28.3464566929 - 10) < 0.01);
      return '20.00x10.00 cm verified';
    });

    await test('exportEngine: PSD layered structure & resolution', async () => {
      const res = await exportAlbum(makeRequest('psd'));
      assert.equal(res.success, true);
      const psd = readPsd(await fs.readFile(res.outputFiles[0]), { skipLayerImageData: true, skipCompositeImageData: true });
      const names = (psd.children || []).map((c) => c.name);
      assert.deepEqual(names, ['Background', 'Photo_1', 'Photo_2', 'Typo_1_Forever & Always', 'Typo_2_Custom Text', 'Typo_3_Watermark']);
      assert.equal(psd.imageResources?.resolutionInfo?.horizontalResolution, 300);
      return `${names.length} layers @ 300 PPI`;
    });

    await test('exportEngine: #000000 black background renders pure black', async () => {
      const res = await exportAlbum(makeRequest('png', {
        projectName: 'BlackBg',
        spreads: [{ index: 0, backgroundColor: '#000000', slots: [], typoLayers: [] }],
      }));
      assert.equal(res.success, true);
      const { data } = await sharp(res.outputFiles[0]).raw().toBuffer({ resolveWithObject: true });
      assert.equal(data[0], 0);
      assert.equal(data[1], 0);
      assert.equal(data[2], 0);
      return 'RGB(0,0,0) verified';
    });

    await test('exportEngine: PNG typo opacity=0.2 blends properly in flat PNG export', async () => {
      const res = await exportAlbum(makeRequest('png', {
        projectName: 'OpacityCheck',
        spreads: [{
          index: 0,
          backgroundColor: '#FFFFFF',
          slots: [],
          typoLayers: [{ id: 'op', name: 'Red', type: 'png', src: `file://${samplePngTypo}`, color: '#000', x: 50, y: 50, scale: 1, rotation: 0, opacity: 0.2 }],
        }],
      }));
      assert.equal(res.success, true);
      const img = sharp(res.outputFiles[0]);
      const meta = await img.metadata();
      const { data } = await img.extract({ left: Math.floor(meta.width / 2), top: Math.floor(meta.height / 2), width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
      assert.ok(data[1] > 180 && data[1] < 230, `Expected blended green ~204, got RGB(${data[0]},${data[1]},${data[2]})`);
      return `Center pixel RGB(${data[0]},${data[1]},${data[2]})`;
    });

    await test('exportEngine: zIndex orders overlapping slots accurately', async () => {
      // Blue portrait (zIndex=5) placed BEFORE red landscape (zIndex=1) in array — blue MUST render on top!
      const res = await exportAlbum(makeRequest('png', {
        projectName: 'ZIndexCheck',
        spreads: [{
          index: 0,
          backgroundColor: '#FFFFFF',
          slots: [
            { id: 'top_blue', x: 25, y: 25, w: 50, h: 50, zIndex: 5, originalPath: portraitPng, crop: { scale: 1, offsetX: 0, offsetY: 0 } },
            { id: 'bottom_red', x: 0, y: 0, w: 100, h: 100, zIndex: 1, originalPath: landscapeJpg, crop: { scale: 1, offsetX: 0, offsetY: 0 } },
          ],
          typoLayers: [],
        }],
      }));
      assert.equal(res.success, true);
      const img = sharp(res.outputFiles[0]);
      const meta = await img.metadata();
      const { data } = await img.extract({ left: Math.floor(meta.width / 2), top: Math.floor(meta.height / 2), width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
      assert.ok(data[2] > 180 && data[0] < 80, `Expected blue top slot at center, got RGB(${data[0]},${data[1]},${data[2]})`);
      return `Center pixel RGB(${data[0]},${data[1]},${data[2]})`;
    });

    await test('exportEngine: out-of-bounds edge typo clips safely without error', async () => {
      const res = await exportAlbum(makeRequest('jpg', {
        projectName: 'EdgeTypo',
        spreads: [{
          index: 0,
          backgroundColor: '#FFFFFF',
          slots: [],
          typoLayers: [{ id: 'edge', name: 'Edge', type: 'svg', svgContent: svgTypo, color: '#1F1F24', x: 1, y: 1, scale: 2, rotation: 15, opacity: 0.8 }],
        }],
      }));
      assert.equal(res.success, true);
      return 'Clipped cleanly';
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

async function runFrontendTests() {
  const server = await createServer({
    root: repoRoot,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const mod = await server.ssrLoadModule(path.join(__dirname, 'frontend-logic.ts'));
    const summary = await mod.runFrontendLogicTests();
    passed += summary.passed;
    failed += summary.failed;
  } finally {
    await server.close();
  }
}

await runBackendTests();
await runFrontendTests();

console.log(`\n=== TEST SUITE SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}
