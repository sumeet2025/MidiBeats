import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * DrumLearning — Vite config.
 *
 * - React + Tailwind v4 (via plugin, no PostCSS config needed)
 * - PWA: installable app, offline shell. Lessons/mappings live in
 *   IndexedDB/localStorage so a fully offline practice session works.
 * - Web Workers are bundled automatically by Vite via
 *   `new Worker(new URL(...), { type: 'module' })`.
 */
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'DrumLearning',
        short_name: 'DrumLearning',
        description:
          'Learn real electronic drums with any USB MIDI kit. Scrolling lessons, MIDI Learn mapping, instant .mid import.',
        theme_color: '#0b0e14',
        background_color: '#0b0e14',
        display: 'standalone',
        orientation: 'landscape',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  build: {
    target: 'es2022',
  },
});
