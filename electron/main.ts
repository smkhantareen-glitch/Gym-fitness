import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import path from 'node:path';

const PROTOCOL_SCHEME = 'yahyafitness';
const PROTOCOL_CALLBACK_HOST = 'login-callback';
const SUPABASE_AUTH_HOST = 'mzzbbrvodvwiqpbduxbx.supabase.co';
const SUPABASE_AUTH_PATH = '/auth/v1/authorize';

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'web.whatsapp.com',
]);

let mainWindow: BrowserWindow | null = null;
let pendingAuthCallbackUrl: string | null = null;

function isAllowedOAuthAuthorizeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === SUPABASE_AUTH_HOST &&
      parsed.pathname === SUPABASE_AUTH_PATH
    );
  } catch {
    return false;
  }
}

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase())) {
      return true;
    }
    return isAllowedOAuthAuthorizeUrl(rawUrl);
  } catch {
    return false;
  }
}

function isValidAuthCallbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol.toLowerCase() === `${PROTOCOL_SCHEME}:` &&
      parsed.hostname.toLowerCase() === PROTOCOL_CALLBACK_HOST
    );
  } catch {
    return false;
  }
}

function extractAuthCallbackFromArgv(argv: string[]): string | null {
  for (const arg of argv) {
    if (typeof arg === 'string' && isValidAuthCallbackUrl(arg)) {
      return arg;
    }
  }
  return null;
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function dispatchAuthCallback(rawUrl: string): void {
  if (!isValidAuthCallbackUrl(rawUrl)) return;
  focusMainWindow();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('auth:oauth-callback', rawUrl);
  } else {
    pendingAuthCallbackUrl = rawUrl;
  }
}

// Register yahyafitness:// custom protocol for system-browser OAuth PKCE callbacks
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME, process.execPath, [
      path.resolve(process.argv[1]),
    ]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
}

// Capture any cold-launch deep link argument before single-instance check
const initialCallbackUrl = extractAuthCallbackFromArgv(process.argv);
if (initialCallbackUrl) {
  pendingAuthCallbackUrl = initialCallbackUrl;
}

// Enforce single desktop instance so protocol callbacks always route to the active window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createMainWindow(): void {
  const iconPath = path.join(__dirname, '../build/icon.png');
  const isProd = app.isPackaged;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Yahya Fitness',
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

  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingAuthCallbackUrl && mainWindow && !mainWindow.isDestroyed()) {
      const urlToDeliver = pendingAuthCallbackUrl;
      pendingAuthCallbackUrl = null;
      mainWindow.webContents.send('auth:oauth-callback', urlToDeliver);
    }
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

  // Strictly allow only WhatsApp HTTPS URLs and the verified Supabase OAuth authorize URL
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

// Safe IPC for renderer to open the verified Supabase OAuth URL in the system browser
ipcMain.handle('auth:open-external-oauth', async (_event, rawUrl: unknown) => {
  if (typeof rawUrl !== 'string' || !isAllowedOAuthAuthorizeUrl(rawUrl)) {
    return false;
  }
  await shell.openExternal(rawUrl);
  return true;
});

ipcMain.handle('auth:consume-pending-callback', () => {
  const url = pendingAuthCallbackUrl;
  pendingAuthCallbackUrl = null;
  return url;
});

// Windows / Linux deep-link handoff via second-instance argv
app.on('second-instance', (_event, argv) => {
  focusMainWindow();
  const callbackUrl = extractAuthCallbackFromArgv(argv);
  if (callbackUrl) {
    dispatchAuthCallback(callbackUrl);
  }
});

// macOS / protocol-event handoff
app.on('open-url', (event, url) => {
  event.preventDefault();
  dispatchAuthCallback(url);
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
