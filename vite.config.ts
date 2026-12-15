import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const projectRoot = dirname(fileURLToPath(import.meta.url))
const quranDataPath = resolve(projectRoot, 'quran-data.json')

type QuranSource = { surahs: ({ number: number; ayahs: unknown[] } & Record<string, unknown>)[] }

function quranDataPlugin(): Plugin {
  let quran: QuranSource | null = null
  const readQuran = () => {
    if (!quran) quran = JSON.parse(readFileSync(quranDataPath, 'utf8')) as QuranSource
    return quran
  }
  const catalog = () => readQuran().surahs.map(({ ayahs, ...surah }) => ({ ...surah, numberOfAyahs: ayahs.length }))

  return {
    name: 'ward-quran-data-split',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split('?')[0] ?? ''
        const surahMatch = pathname.match(/^\/quran\/surahs\/(\d{3})\.json$/)
        if (pathname !== '/quran/index.json' && !surahMatch) return next()
        const surahs = readQuran().surahs
        const payload = pathname === '/quran/index.json'
          ? catalog()
          : surahs.find((surah) => surah.number === Number(surahMatch?.[1]))
        response.statusCode = payload ? 200 : 404
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        response.end(JSON.stringify(payload ?? { error: 'Surah not found' }))
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'quran/index.json', source: JSON.stringify(catalog()) })
      for (const surah of readQuran().surahs) {
        const fileName = `quran/surahs/${String(surah.number).padStart(3, '0')}.json`
        this.emitFile({ type: 'asset', fileName, source: JSON.stringify(surah) })
      }
      // Kept as a deferred source for page, juz, and full-text searches.
      this.emitFile({ type: 'asset', fileName: 'quran-data.json', source: readFileSync(quranDataPath) })
    },
  }
}

function offlineServiceWorker(): Plugin {
  return {
    name: 'ward-offline-service-worker',
    generateBundle(_options, bundle) {
      const rootAssets = [
        'manifest.webmanifest',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'uthmani-hafs-am9li9.otf',
        'amiri-quran.ttf',
        'quran/index.json',
        'quran/surahs/001.json',
      ]
      for (const fileName of rootAssets) {
        if (fileName.startsWith('quran/')) continue
        this.emitFile({ type: 'asset', fileName, source: readFileSync(resolve(projectRoot, fileName)) })
      }
      const bundledAssets = Object.values(bundle)
        .filter((entry) => (entry.type === 'chunk' && !entry.isDynamicEntry) || (entry.type === 'asset' && entry.fileName !== 'index.html' && entry.fileName !== 'sw.js' && entry.fileName !== 'quran-data.json' && !entry.fileName.startsWith('quran/')))
        .map((entry) => `/${entry.fileName}`)
      const precache = [...new Set([
        '/',
        ...rootAssets.map((fileName) => `/${fileName}`),
        ...bundledAssets,
      ])]
      const version = createHash('sha1').update(precache.join('|')).digest('hex').slice(0, 10)
      const source = `
const SHELL_CACHE = 'ward-shell-${version}'
const DATA_CACHE = 'ward-data-v1'
const PRECACHE_URLS = ${JSON.stringify(precache)}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('ward-shell-') && key !== SHELL_CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (url.origin === self.location.origin && request.mode === 'navigate') {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(SHELL_CACHE)).put('/', response.clone())
      return response
    }).catch(async () => (await caches.match('/')) || Response.error()))
    return
  }

  if (url.origin === self.location.origin && (url.pathname.startsWith('/assets/') || PRECACHE_URLS.includes(url.pathname))) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(SHELL_CACHE)).put(request, response.clone())
      return response
    })))
    return
  }

  if (url.origin === self.location.origin && url.pathname.startsWith('/quran/')) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(DATA_CACHE)).put(request, response.clone())
      return response
    })))
    return
  }

  if (url.origin === self.location.origin && url.pathname === '/quran-data.json') {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(DATA_CACHE)).put(request, response.clone())
      return response
    })))
    return
  }

  if (url.origin === 'https://api.alquran.cloud') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) await (await caches.open(DATA_CACHE)).put(request, response.clone())
        return response
      } catch {
        return (await caches.match(request)) || Response.error()
      }
    })())
  }
})
`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

export default defineConfig({
  publicDir: false,
  build: { assetsDir: '' },
  plugins: [react(), quranDataPlugin(), offlineServiceWorker()],
})
