import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';

const isNativeBundle = process.env.ELECTRON === 'true' || process.env.CAPACITOR === 'true';
const basePath = isNativeBundle ? './' : '/Gym-fitness/';

/**
 * Auto-discovers desktop (`pc-bg-*`) and mobile (`mobile-bg-*`) background photos
 * inside `public/backgrounds/` at dev/build time so they work 100% offline across
 * GitHub Pages, Electron Windows (.exe), and Capacitor Android (.apk).
 */
function backgroundCollectionPlugin(): Plugin {
  const virtualId = 'virtual:background-collection';
  const resolvedId = '\0' + virtualId;
  const bgDir = path.resolve(__dirname, 'public/backgrounds');

  const scanBackgrounds = () => {
    let entries: string[] = [];
    try {
      if (fs.existsSync(bgDir)) {
        entries = fs.readdirSync(bgDir);
      }
    } catch {
      entries = [];
    }
    const numericBgSort = (a: string, b: string) => {
      const ma = a.match(/(?:pc|mobile)-bg-(\d+)/i);
      const mb = b.match(/(?:pc|mobile)-bg-(\d+)/i);
      if (ma && mb) {
        const diff = Number.parseInt(ma[1], 10) - Number.parseInt(mb[1], 10);
        if (diff !== 0) return diff;
      }
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    };

    const desktopBackgroundFiles = entries
      .filter((f) => /^pc-bg-.*\.(webp|jpe?g|png)$/i.test(f))
      .sort(numericBgSort)
      .map((f) => `backgrounds/${f}`);

    const mobileBackgroundFiles = entries
      .filter((f) => /^mobile-bg-.*\.(webp|jpe?g|png)$/i.test(f))
      .sort(numericBgSort)
      .map((f) => `backgrounds/${f}`);

    return { desktopBackgroundFiles, mobileBackgroundFiles };
  };

  return {
    name: 'yahya-background-collection',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      return null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      const { desktopBackgroundFiles, mobileBackgroundFiles } = scanBackgrounds();
      return [
        `export const desktopBackgroundFiles = ${JSON.stringify(desktopBackgroundFiles)};`,
        `export const mobileBackgroundFiles = ${JSON.stringify(mobileBackgroundFiles)};`,
      ].join('\n');
    },
  };
}

export default defineConfig({
  base: basePath,
  plugins: [
    backgroundCollectionPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      disable: isNativeBundle,
      includeAssets: ['favicon.svg', 'icon-192.svg', 'icon-512.svg'],
      manifest: {
        id: '/Gym-fitness/',
        name: 'Yahya Fitness',
        short_name: 'Yahya Fitness',
        description: 'Offline-first Gym, Boxing & Karate management PWA for Staff & Owners',
        theme_color: '#09090B',
        background_color: '#09090B',
        display: 'standalone',
        orientation: 'any',
        scope: '/Gym-fitness/',
        start_url: '/Gym-fitness/',
        icons: [
          {
            src: 'icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
          {
            src: 'icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['backgrounds/**'],
        navigateFallback: '/Gym-fitness/index.html',
        runtimeCaching: [
          {
            urlPattern: /\/backgrounds\/.*\.(?:webp|png|jpe?g)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'yahya-club-backgrounds-v1',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          supabase: ['@supabase/supabase-js'],
          dexie: ['dexie', 'dexie-react-hooks'],
          xlsx: ['xlsx'],
          charts: ['recharts'],
        },
      },
    },
  },
});
