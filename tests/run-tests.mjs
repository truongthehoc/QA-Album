import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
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
const {
  getMachineId,
  signLicensePayload,
  verifyLicenseKeyOffline,
  activateLicenseKey,
  getStoredLicenseStatus,
  deactivateLicense,
} = require(path.join(repoRoot, 'dist-electron/services/licenseService.js'));
const {
  compareSemver,
  checkForAppUpdate,
} = require(path.join(repoRoot, 'dist-electron/services/updateService.js'));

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

async function runLicenseTests() {
  const licDir = await fs.mkdtemp(path.join(os.tmpdir(), 'albumflow-lic-'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const testMachineId = 'AF-1122-3344-5566';

  try {
    await test('licenseService: getMachineId produces deterministic AF-XXXX-XXXX-XXXX', () => {
      const m1 = getMachineId();
      const m2 = getMachineId();
      assert.equal(m1, m2);
      assert.match(m1, /^AF-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
      return m1;
    });

    await test('licenseService: Ed25519 offline verify accepts valid lifetime & dated keys and rejects tampered/expired/wrong-machine', () => {
      const validKey = signLicensePayload(
        { v: 1, id: 'LIC-TEST-01', plan: 'PRO', holder: 'Studio A', machineId: testMachineId, exp: null, iat: '2026-12-23' },
        privateKey
      );
      const ok = verifyLicenseKeyOffline(validKey, testMachineId, { publicKeyPem: publicKey });
      assert.equal(ok.valid, true);
      assert.equal(ok.payload?.plan, 'PRO');

      // Wrong machine
      const wrongMachine = verifyLicenseKeyOffline(validKey, 'AF-9999-8888-7777', { publicKeyPem: publicKey });
      assert.equal(wrongMachine.valid, false);
      assert.equal(wrongMachine.reason, 'machine_mismatch');

      // Tampered payload
      const [prefixAndPayload, sig] = validKey.split('.');
      const tampered = `${prefixAndPayload.slice(0, -1)}A.${sig}`;
      const badSig = verifyLicenseKeyOffline(tampered, testMachineId, { publicKeyPem: publicKey });
      assert.equal(badSig.valid, false);
      assert.equal(badSig.reason, 'invalid');

      // Expired key
      const expiredKey = signLicensePayload(
        { v: 1, id: 'LIC-TEST-02', plan: 'PRO', holder: 'Expired', machineId: '*', exp: '2025-01-01', iat: '2024-01-01' },
        privateKey
      );
      const expRes = verifyLicenseKeyOffline(expiredKey, testMachineId, {
        publicKeyPem: publicKey,
        now: new Date('2026-12-23T00:00:00Z'),
      });
      assert.equal(expRes.valid, false);
      assert.equal(expRes.reason, 'expired');
      return 'Valid, machine_mismatch, tampered, expired all verified';
    });

    await test('licenseService: activation, persistence, clock rollback detection, and deactivation lifecycle', async () => {
      const timedKey = signLicensePayload(
        { v: 1, id: 'LIC-TIME-01', plan: 'STUDIO', holder: 'Studio B', machineId: testMachineId, exp: '2027-12-31', iat: '2026-12-23' },
        privateKey
      );
      const act = await activateLicenseKey(
        licDir,
        { key: timedKey },
        { machineId: testMachineId, publicKeyPem: publicKey, now: new Date('2026-12-23T00:00:00Z') }
      );
      assert.equal(act.success, true);
      assert.equal(act.status.verifiedMode, 'offline');
      assert.equal(act.status.plan, 'STUDIO');

      // Reload from disk normally
      const loaded = await getStoredLicenseStatus(licDir, {
        machineId: testMachineId,
        publicKeyPem: publicKey,
        now: new Date('2026-12-24T00:00:00Z'),
      });
      assert.equal(loaded.valid, true);

      // Simulate 5-day clock rollback -> must detect clock_tampered!
      const rolledBack = await getStoredLicenseStatus(licDir, {
        machineId: testMachineId,
        publicKeyPem: publicKey,
        now: new Date('2026-12-18T00:00:00Z'),
      });
      assert.equal(rolledBack.valid, false);
      assert.equal(rolledBack.status, 'clock_tampered');

      // Deactivate cleanly
      const deact = await deactivateLicense(licDir, { machineId: testMachineId });
      assert.equal(deact.valid, false);
      assert.equal(deact.status, 'unlicensed');
      return 'Activate -> Persist -> Clock-tamper guard -> Deactivate OK';
    });

    await test('licenseService: Hybrid Online API (approve, revoke, and offline fallback when unreachable)', async () => {
      let allowOnline = true;
      const server = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/activate' && req.method === 'POST') {
          if (allowOnline) {
            res.end(JSON.stringify({ valid: true, message: 'OK' }));
          } else {
            res.statusCode = 403;
            res.end(JSON.stringify({ valid: false, message: 'Key đã bị thu hồi trên máy chủ.' }));
          }
          return;
        }
        res.end(JSON.stringify({ ok: true }));
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      const apiUrl = `http://127.0.0.1:${port}`;

      try {
        const key = signLicensePayload(
          { v: 1, id: 'LIC-HYBRID-01', plan: 'PRO', holder: 'Hybrid User', machineId: '*', exp: null, iat: '2026-12-23' },
          privateKey
        );

        // 1. Online approved
        const resOnline = await activateLicenseKey(licDir, { key, apiUrl }, { machineId: testMachineId, publicKeyPem: publicKey });
        assert.equal(resOnline.success, true);
        assert.equal(resOnline.status.verifiedMode, 'online');

        // 2. Online revoked
        allowOnline = false;
        const resRevoked = await activateLicenseKey(licDir, { key, apiUrl }, { machineId: testMachineId, publicKeyPem: publicKey });
        assert.equal(resRevoked.success, false);
        assert.ok(resRevoked.message.includes('thu hồi'));
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }

      // 3. Server unreachable -> graceful fallback to offline Ed25519!
      const key2 = signLicensePayload(
        { v: 1, id: 'LIC-HYBRID-02', plan: 'PRO', holder: 'Offline Fallback', machineId: '*', exp: null, iat: '2026-12-23' },
        privateKey
      );
      const resFallback = await activateLicenseKey(
        licDir,
        { key: key2, apiUrl: 'http://127.0.0.1:1' },
        { machineId: testMachineId, publicKeyPem: publicKey }
      );
      assert.equal(resFallback.success, true);
      assert.equal(resFallback.status.verifiedMode, 'offline');
      return 'Online approve, Online revoke, Offline fallback all verified';
    });
  } finally {
    await fs.rm(licDir, { recursive: true, force: true });
  }
}

async function runUpdateTests() {
  await test('updateService: compareSemver handles v-prefix, multi-digit, and prerelease', () => {
    assert.ok(compareSemver('0.2.0', '0.1.0') > 0);
    assert.ok(compareSemver('v1.10.0', '1.2.9') > 0);
    assert.equal(compareSemver('v0.1.0', '0.1.0'), 0);
    assert.ok(compareSemver('0.1.0', '0.1.0-beta.1') > 0);
    assert.ok(compareSemver('0.1.0-beta.1', '0.1.0') < 0);
    return 'SemVer comparisons OK';
  });

  await test('updateService: detects new version from custom manifest, ignores up-to-date, handles unreachable', async () => {
    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/new.json') {
        res.end(
          JSON.stringify({
            version: '0.2.5',
            releaseName: 'AlbumFlow Studio v0.2.5',
            releaseNotes: '- Thêm 20 mẫu layout mới\n- Cải thiện tốc độ xuất PSD 300 DPI',
            downloadUrl: 'https://github.com/truongthehoc/QA-Album/releases/tag/v0.2.5',
            publishedAt: '2026-12-23T00:00:00Z',
            mandatory: true,
          })
        );
        return;
      }
      if (req.url === '/same.json') {
        res.end(JSON.stringify({ version: '0.1.0', releaseNotes: 'Current' }));
        return;
      }
      res.statusCode = 500;
      res.end('err');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const hasNew = await checkForAppUpdate('0.1.0', {
        customUrl: `http://127.0.0.1:${port}/new.json`,
      });
      assert.equal(hasNew.hasUpdate, true);
      assert.equal(hasNew.latestVersion, '0.2.5');
      assert.equal(hasNew.mandatory, true);
      assert.ok(hasNew.releaseNotes.includes('20 mẫu layout'));

      const same = await checkForAppUpdate('0.1.0', {
        customUrl: `http://127.0.0.1:${port}/same.json`,
      });
      assert.equal(same.hasUpdate, false);
      assert.equal(same.error, undefined);

      const errRes = await checkForAppUpdate('0.1.0', {
        customUrl: 'http://127.0.0.1:1/unreachable.json',
        timeoutMs: 1000,
      });
      assert.equal(errRes.hasUpdate, false);
      assert.ok(errRes.error && errRes.error.length > 0);
      return 'New update (v0.2.5), up-to-date, and offline error verified';
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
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
await runLicenseTests();
await runUpdateTests();
await runFrontendTests();

console.log(`\n=== TEST SUITE SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}
