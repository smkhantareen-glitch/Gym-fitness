import { app, BrowserWindow, session, shell } from 'electron';
import path from 'node:path';

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'web.whatsapp.com',
]);

let mainWindow: BrowserWindow | null = null;

// Enforce single desktop instance
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function createMainWindow(): void {
  const iconPath = path.join(__dirname, '../build/icon.png');
  const isProd = app.isPackaged;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'IronDojo Pro — Gym, Boxing & Karate Management',
    backgroundColor: '#09090B',
    autoHideMenuBar: true,
    icon: iconPath,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !isProd,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Block DevTools keyboard shortcuts in packaged production builds
  if (isProd) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = input.key.toLowerCase();
      const isF12 = key === 'f12';
      const isCtrlShiftDev = (input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c');
      const isMacAltDev = input.meta && input.alt && (key === 'i' || key === 'j');
      if (isF12 || isCtrlShiftDev || isMacAltDev) {
        event.preventDefault();
      }
    });
  }

  // Strictly allow only WhatsApp HTTPS URLs to open in the OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) {
      return;
    }
    if (url.startsWith('file://')) {
      return;
    }
    event.preventDefault();
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  // Allow webcam media access for member photo capture inside the desktop app
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
      return;
    }
    callback(false);
  });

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
