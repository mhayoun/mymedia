/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Served from the domain root (Vercel). BASE_PATH allows hosting under a sub-path.
const base = process.env.BASE_PATH ?? '/'
// Raised at each release (commit, push, deploy) by `npm version patch`; shown in the menu and Settings.
const version = (JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string }).version

/**
 * mediabunny's Conversion gives its `hardwareAcceleration` to the encoder only: the decoder always used the
 * graphics card, which made Chrome crash on Nikon videos (1080p 60 fps H.264). Here the decoder gets it
 * too, for H.264 only (Chrome has no software decoder for HEVC, e.g. iPhone videos, on Linux).
 * The build stops if a new mediabunny version no longer has the expected code.
 */
function mediabunnyDecoderOption(): Plugin {
  const from = 'new VideoSampleSink(track)'
  const to = "new VideoSampleSink(track, track.codec === 'avc' && trackOptions.hardwareAcceleration ? { hardwareAcceleration: trackOptions.hardwareAcceleration } : {})"
  return {
    name: 'mediabunny-decoder-option',
    enforce: 'pre',
    transform(code, id) {
      if (!/mediabunny[\\/]dist[\\/]modules[\\/]src[\\/]conversion\.js(\?|$)/.test(id)) return null
      const found = code.split(from).length - 1
      if (found !== 2) throw new Error(`mediabunny-decoder-option: expected 2 "${from}" in conversion.js, found ${found}`)
      return { code: code.replaceAll(from, to), map: null }
    },
  }
}

/** The video frame (video-worker.html) is not the app: no service worker nor app manifest there. */
function videoWorkerWithoutPwa(): Plugin {
  return {
    name: 'video-worker-without-pwa',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['video-worker.html']
      if (page?.type !== 'asset') return
      const html = String(page.source)
      const clean = html.replace(/<link rel="manifest"[^>]*>/, '').replace(/<script id="vite-plugin-pwa:register-sw"[^>]*><\/script>/, '')
      if (clean.includes('registerSW') || clean.includes('manifest')) throw new Error('video-worker.html: PWA tags not removed')
      page.source = clean
    },
  }
}

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es' },
  // npm run dev has no /api (Pro access, model shop): the live site's answers it.
  server: { proxy: { '/api': { target: 'https://www.media-keep.com', changeOrigin: true } } },
  // video-worker.html: the isolated frame that compresses videos (src/compress/isolatedVideo.ts).
  // stats.html: the statistics page of MyMedia's admins (www.media-keep.com/stats).
  build: { rollupOptions: { input: { main: 'index.html', videoWorker: 'video-worker.html', stats: 'stats.html' } } },
  // ffmpeg.wasm starts its own worker (new URL('./worker.js', import.meta.url)): not pre-bundled in dev.
  // mediabunny: not pre-bundled in dev either, so that mediabunnyDecoderOption also applies there.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', 'mediabunny'] },
  plugins: [
    mediabunnyDecoderOption(),
    videoWorkerWithoutPwa(),
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // HEIC decoder (3 MB): downloaded only when an iPhone photo is compressed.
        globIgnores: ['**/heic-to-*.js', '**/mediabunny-aac-encoder-*.js', '**/ffmpeg/**'],
      },
      manifest: {
        name: 'MyMedia',
        short_name: 'MyMedia',
        description: 'Photo & video organizer for Google Drive',
        lang: 'he',
        dir: 'rtl',
        start_url: base,
        scope: base,
        display: 'standalone',
        // Android: MyMedia appears in the Share menu of the gallery, WhatsApp, Files…
        // (the documents of DOC_EXT_MIME in src/lib/media.ts; the same list is in AndroidManifest.xml).
        share_target: {
          action: `${base}share-target`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'media',
                accept: [
                  'image/*',
                  'video/*',
                  'audio/*',
                  'application/pdf',
                  'application/msword',
                  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                  'application/vnd.ms-excel',
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  'application/vnd.ms-powerpoint',
                  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                  'application/vnd.oasis.opendocument.text',
                  'application/vnd.oasis.opendocument.spreadsheet',
                  'application/vnd.oasis.opendocument.presentation',
                  'application/rtf',
                  'text/rtf',
                ],
              },
            ],
          },
        },
        background_color: '#101418',
        theme_color: '#1f6feb',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // The service worker only runs in the production build (npm run build / preview).
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'node',
  },
})
