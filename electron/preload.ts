import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktopApp', {
  isElectron: true,
  platform: process.platform,
  openExternalAuthUrl: (url: string): Promise<boolean> =>
    ipcRenderer.invoke('auth:open-external-oauth', url),
  consumePendingAuthCallback: (): Promise<string | null> =>
    ipcRenderer.invoke('auth:consume-pending-callback'),
  onAuthCallback: (listener: (url: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, callbackUrl: string) => {
      if (typeof callbackUrl === 'string') {
        listener(callbackUrl);
      }
    };
    ipcRenderer.on('auth:oauth-callback', handler);
    return () => {
      ipcRenderer.removeListener('auth:oauth-callback', handler);
    };
  },
});
