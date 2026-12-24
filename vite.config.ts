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
  const ayahsForFilter = (predicate: (ayah: Record<string, unknown>) => boolean) => readQuran().surahs.flatMap((surah) => {
    const metadata = { ...surah, ayahs: undefined, numberOfAyahs: surah.ayahs.length }
    delete metadata.ayahs
    return surah.ayahs
      .filter((ayah) => predicate(ayah as Record<string, unknown>))
      .map((ayah) => ({ ...(ayah as Record<string, unknown>), surah: metadata }))
  })

  return {
    name: 'ward-quran-data-split',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split('?')[0] ?? ''
        const surahMatch = pathname.match(/^\/quran\/surahs\/(\d{3})\.json$/)
        const pageMatch = pathname.match(/^\/quran\/pages\/(\d{3})\.json$/)
        const juzMatch = pathname.match(/^\/quran\/juz\/(\d{2})\.json$/)
        if (pathname !== '/quran/index.json' && pathname !== '/quran/search.json' && !surahMatch && !pageMatch && !juzMatch) return next()
        const surahs = readQuran().surahs
        let payload: unknown
        if (pathname === '/quran/index.json') payload = catalog()
        else if (pathname === '/quran/search.json') payload = surahs.flatMap((surah) =>
          surah.ayahs.map((ayah) => {
            const item = ayah as Record<string, unknown>
            return [item.number, surah.number, item.numberInSurah, item.text, item.page, item.juz]
          }))
        else if (surahMatch) payload = surahs.find((surah) => surah.number === Number(surahMatch[1]))
        else if (pageMatch) payload = { ayahs: ayahsForFilter((ayah) => ayah.page === Number(pageMatch[1])) }
        else if (juzMatch) payload = { ayahs: ayahsForFilter((ayah) => ayah.juz === Number(juzMatch[1])) }
        response.statusCode = payload ? 200 : 404
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        response.end(JSON.stringify(payload ?? { error: 'Surah not found' }))
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'quran/index.json', source: JSON.stringify(catalog()) })
      this.emitFile({ type: 'asset', fileName: 'quran/search.json', source: JSON.stringify(readQuran().surahs.flatMap((surah) =>
        surah.ayahs.map((ayah) => {
          const item = ayah as Record<string, unknown>
          return [item.number, surah.number, item.numberInSurah, item.text, item.page, item.juz]
        }))) })
      for (const surah of readQuran().surahs) {
        const fileName = `quran/surahs/${String(surah.number).padStart(3, '0')}.json`
        this.emitFile({ type: 'asset', fileName, source: JSON.stringify(surah) })
      }
      for (let page = 1; page <= 604; page += 1) {
        this.emitFile({ type: 'asset', fileName: `quran/pages/${String(page).padStart(3, '0')}.json`, source: JSON.stringify({ ayahs: ayahsForFilter((ayah) => ayah.page === page) }) })
      }
      for (let juz = 1; juz <= 30; juz += 1) {
        this.emitFile({ type: 'asset', fileName: `quran/juz/${String(juz).padStart(2, '0')}.json`, source: JSON.stringify({ ayahs: ayahsForFilter((ayah) => ayah.juz === juz) }) })
      }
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
        'Quran_logo.mp4',
        'quran/index.json',
        'quran/surahs/001.json',
      ]
      for (const fileName of rootAssets) {
        if (fileName.startsWith('quran/')) continue
        const sourcePath = fileName === 'Quran_logo.mp4'
          ? resolve(projectRoot, 'public', fileName)
          : resolve(projectRoot, fileName)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(sourcePath) })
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
      event.respondWith(caches.match('/').then(async (cached) => {
        const response = await fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(SHELL_CACHE)).put('/', response.clone())
      return response
        }).catch(() => cached)
        return response || Response.error()
      }))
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
