/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface DesktopAppBridge {
  isElectron: boolean;
  platform: string;
  openExternalAuthUrl: (url: string) => Promise<boolean>;
  consumePendingAuthCallback: () => Promise<string | null>;
  onAuthCallback: (listener: (url: string) => void) => () => void;
}

interface Window {
  desktopApp?: DesktopAppBridge;
}

declare module 'virtual:background-collection' {
  export const desktopBackgroundFiles: string[];
  export const mobileBackgroundFiles: string[];
}
