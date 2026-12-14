import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const projectRoot = dirname(fileURLToPath(import.meta.url))
const deploymentBase = process.env.GITHUB_PAGES === 'true' ? '/Quran/' : '/'
const audioPackRoot = resolve(projectRoot, 'audio-pack')
const audioReciters = ['ar.husary', 'ar.minshawi', 'ar.abdulbasit']

function audioPackIndex(subdirectory: 'timings' | 'audio') {
  return Object.fromEntries(audioReciters.map((edition) => {
    const directory = subdirectory === 'audio'
      ? resolve(audioPackRoot, edition)
      : resolve(audioPackRoot, 'timings', edition)
    const pattern = subdirectory === 'audio' ? /^\d{3}\.mp3$/ : /^\d{3}\.json$/
    const files = existsSync(directory)
      ? readdirSync(directory).filter((fileName) => pattern.test(fileName)).map((fileName) => fileName.slice(0, 3)).sort()
      : []
    return [edition, files]
  }))
}

function audioPackFiles() {
  return audioReciters.flatMap((edition) => {
    const directory = resolve(audioPackRoot, edition)
    if (!existsSync(directory)) return []
    return readdirSync(directory)
      .filter((fileName) => /^\d{3}\.mp3$/.test(fileName))
      .sort()
      .map((fileName) => ({
        sourcePath: resolve(directory, fileName),
        fileName: `audio/${edition}/${fileName}`,
      }))
  })
}

function audioTimingFiles() {
  return audioReciters.flatMap((edition) => {
    const directory = resolve(audioPackRoot, 'timings', edition)
    if (!existsSync(directory)) return []
    return readdirSync(directory)
      .filter((fileName) => /^\d{3}\.json$/.test(fileName))
      .sort()
      .map((fileName) => ({
        sourcePath: resolve(directory, fileName),
        fileName: `audio-timings/${edition}/${fileName}`,
      }))
  })
}

function offlineServiceWorker(): Plugin {
  return {
    name: 'ward-offline-service-worker',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split('?')[0] ?? ''
        const audioMatch = pathname.match(/^\/audio\/(ar\.(?:husary|minshawi|abdulbasit))\/(\d{3})\.mp3$/)
        const timingMatch = pathname.match(/^\/audio-timings\/(ar\.(?:husary|minshawi|abdulbasit))\/(\d{3})\.json$/)
        const match = audioMatch ?? timingMatch
        if (!match) return next()
        const [edition, fileName] = match.slice(1)
        const filePath = resolve(audioPackRoot, audioMatch ? edition : 'timings', ...(audioMatch ? [] : [edition]), fileName + (audioMatch ? '.mp3' : '.json'))
        if (!existsSync(filePath)) return next()
        response.statusCode = 200
        response.setHeader('Content-Type', audioMatch ? 'audio/mpeg' : 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        createReadStream(filePath).pipe(response)
      })
    },
    config() {
      return {
        define: {
          'import.meta.env.VITE_BUNDLED_AUDIO_FILES': JSON.stringify(audioPackIndex('audio')),
          'import.meta.env.VITE_BUNDLED_AUDIO_TIMINGS': JSON.stringify(audioPackIndex('timings')),
        },
      }
    },
    generateBundle(_options, bundle) {
      const timingFiles = audioTimingFiles()
      const rootAssets = [
        'manifest.webmanifest',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'uthmani-hafs-am9li9.otf',
        'amiri-quran.ttf',
        'quran-data.json',
      ]
      for (const fileName of rootAssets) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(resolve(projectRoot, fileName)) })
      }
      const bundledAssets = Object.values(bundle)
        .filter((entry) => entry.type === 'chunk' || (entry.type === 'asset' && entry.fileName !== 'index.html' && entry.fileName !== 'sw.js' && !entry.fileName.startsWith('audio/')))
        .map((entry) => `${deploymentBase}${entry.fileName}`)
      const timingUrls = timingFiles.map(({ fileName }) => `${deploymentBase}${fileName}`)
      const precache = [...new Set([
        deploymentBase,
        ...rootAssets.map((fileName) => `${deploymentBase}${fileName}`),
        ...bundledAssets,
        ...timingUrls,
      ])]
      const version = createHash('sha1').update(precache.join('|')).digest('hex').slice(0, 10)
      const source = `
const SHELL_CACHE = 'ward-shell-${version}'
const DATA_CACHE = 'ward-data-v1'
const BASE_PATH = ${JSON.stringify(deploymentBase)}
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
      if (response.ok) await (await caches.open(SHELL_CACHE)).put(BASE_PATH, response.clone())
      return response
    }).catch(async () => (await caches.match(BASE_PATH)) || Response.error()))
    return
  }

  if (url.origin === self.location.origin && (url.pathname.startsWith(BASE_PATH + 'assets/') || PRECACHE_URLS.includes(url.pathname))) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(SHELL_CACHE)).put(request, response.clone())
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
    closeBundle() {
      for (const file of [...audioPackFiles(), ...audioTimingFiles()]) {
        const target = resolve(projectRoot, 'dist', file.fileName)
        mkdirSync(resolve(target, '..'), { recursive: true })
        copyFileSync(file.sourcePath, target)
      }
    },
  }
}

export default defineConfig({
  base: deploymentBase,
  publicDir: false,
  build: { assetsDir: '' },
  plugins: [react(), offlineServiceWorker()],
})
