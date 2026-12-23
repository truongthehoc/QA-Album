import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('albumflow', {
  isElectron: true,
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  selectFiles: () => ipcRenderer.invoke('dialog:selectFiles'),
  selectOutputDir: () => ipcRenderer.invoke('dialog:selectOutputDir'),
  scanPaths: (paths: string[]) => ipcRenderer.invoke('images:scanPaths', paths),
  exportAlbum: (payload: unknown) => ipcRenderer.invoke('export:run', payload),
  onExportProgress: (
    callback: (progress: { current: number; total: number; spreadIndex: number }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      progress: { current: number; total: number; spreadIndex: number }
    ) => callback(progress);
    ipcRenderer.on('export:progress', listener);
    return () => {
      ipcRenderer.removeListener('export:progress', listener);
    };
  },
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  saveProject: (defaultName: string, content: string) =>
    ipcRenderer.invoke('project:save', { defaultName, content }),
  openProject: () => ipcRenderer.invoke('project:open'),
  getLicenseStatus: () => ipcRenderer.invoke('license:getStatus'),
  activateLicense: (payload: { key: string; apiUrl?: string }) =>
    ipcRenderer.invoke('license:activate', payload),
  deactivateLicense: () => ipcRenderer.invoke('license:deactivate'),
  checkForUpdate: (customUrl?: string) => ipcRenderer.invoke('update:check', { customUrl }),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  getPresets: () => ipcRenderer.invoke('assets:getPresets'),
  getTemplates: () => ipcRenderer.invoke('assets:getTemplates'),
});
