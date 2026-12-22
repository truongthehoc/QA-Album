import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { scanAndCacheImages } from './services/imageScanner';
import { exportAlbum, type ExportRequest } from './services/exportEngine';

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);

function getAssetsDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets');
  }
  return path.join(app.getAppPath(), 'assets');
}

function getThumbCacheDir(): string {
  return path.join(app.getPath('userData'), 'thumb-cache');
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
      webSecurity: false, // Allows loading cached file:// .webp thumbnails in Electron renderer
    },
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  return win;
}

function registerIpcHandlers(): void {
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
    return scanAndCacheImages(paths, cacheDir);
  });

  ipcMain.handle('export:run', async (_event, payload: ExportRequest) => {
    return exportAlbum(payload);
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
