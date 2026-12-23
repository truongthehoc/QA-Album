import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanAndCacheImages } from './services/imageScanner';
import { exportAlbum, type ExportRequest } from './services/exportEngine';
import {
  activateLicenseKey,
  deactivateLicense,
  getStoredLicenseStatus,
  type ActivateLicenseRequest,
} from './services/licenseService';
import { checkForAppUpdate } from './services/updateService';

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'albumflow-thumb',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getAssetsDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets');
  }
  return path.join(app.getAppPath(), 'assets');
}

function getThumbCacheDir(): string {
  return path.join(app.getPath('userData'), 'thumb-cache');
}

function getLicenseStorageDir(): string {
  return path.join(app.getPath('userData'), 'license');
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#121214',
    title: 'AlbumFlow Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  return win;
}

function registerThumbProtocol(): void {
  const cacheDir = getThumbCacheDir();
  protocol.handle('albumflow-thumb', (request) => {
    const url = new URL(request.url);
    const safeName = path.basename(decodeURIComponent(url.pathname));
    const resolved = path.join(cacheDir, safeName);
    return net.fetch(pathToFileURL(resolved).href);
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('update:check', async (_event, payload?: { customUrl?: string }) => {
    return checkForAppUpdate(app.getVersion(), { customUrl: payload?.customUrl });
  });

  ipcMain.handle('shell:openExternal', async (_event, targetUrl: string) => {
    if (!/^https?:\/\//i.test(targetUrl)) return false;
    await shell.openExternal(targetUrl);
    return true;
  });

  ipcMain.handle('license:getStatus', async () => {
    return getStoredLicenseStatus(getLicenseStorageDir());
  });

  ipcMain.handle('license:activate', async (_event, payload: ActivateLicenseRequest) => {
    return activateLicenseKey(getLicenseStorageDir(), payload);
  });

  ipcMain.handle('license:deactivate', async () => {
    return deactivateLicense(getLicenseStorageDir());
  });

  ipcMain.handle('dialog:selectFolder', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: 'Chọn thư mục chứa ảnh album',
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:selectFiles', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      title: 'Chọn ảnh cho album',
      filters: [
        {
          name: 'Images',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'],
        },
      ],
    });
    if (res.canceled) return [];
    return res.filePaths;
  });

  ipcMain.handle('dialog:selectOutputDir', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Chọn thư mục lưu file xuất album',
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('images:scanPaths', async (_event, paths: string[]) => {
    const cacheDir = getThumbCacheDir();
    const result = await scanAndCacheImages(paths, cacheDir);
    // Serve cached thumbnails via secure custom protocol instead of disabling webSecurity
    return {
      ...result,
      assets: result.assets.map((asset) => ({
        ...asset,
        thumbPath: `albumflow-thumb://cache/${encodeURIComponent(`${asset.id}.webp`)}`,
      })),
    };
  });

  ipcMain.handle('export:run', async (event, payload: ExportRequest) => {
    const licenseStatus = await getStoredLicenseStatus(getLicenseStorageDir());
    if (!licenseStatus.valid) {
      return {
        success: false,
        outputFiles: [],
        errors: [
          {
            spreadIndex: 0,
            error: `LICENSE_REQUIRED: ${licenseStatus.message}`,
          },
        ],
      };
    }

    return exportAlbum(payload, (progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('export:progress', progress);
      }
    });
  });

  ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
    if (!targetPath) return '';
    return shell.openPath(targetPath);
  });

  ipcMain.handle(
    'project:save',
    async (_event, payload: { defaultName: string; content: string }) => {
      const safeName = payload.defaultName.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'album';
      const res = await dialog.showSaveDialog({
        title: 'Lưu dự án AlbumFlow',
        defaultPath: `${safeName}.aflow`,
        filters: [{ name: 'AlbumFlow Project', extensions: ['aflow', 'json'] }],
      });
      if (res.canceled || !res.filePath) return null;
      await fs.writeFile(res.filePath, payload.content, 'utf-8');
      return res.filePath;
    }
  );

  ipcMain.handle('project:open', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Mở dự án AlbumFlow',
      properties: ['openFile'],
      filters: [{ name: 'AlbumFlow Project', extensions: ['aflow', 'json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const content = await fs.readFile(filePath, 'utf-8');
    return { filePath, content };
  });

  ipcMain.handle('assets:getPresets', async () => {
    const file = path.join(getAssetsDir(), 'presets.json');
    const raw = await fs.readFile(file, 'utf-8');
    return JSON.parse(raw);
  });

  ipcMain.handle('assets:getTemplates', async () => {
    const file = path.join(getAssetsDir(), 'templates.json');
    const raw = await fs.readFile(file, 'utf-8');
    return JSON.parse(raw);
  });
}

app.whenReady().then(() => {
  registerThumbProtocol();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
