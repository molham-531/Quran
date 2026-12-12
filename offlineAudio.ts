const AUDIO_CACHE = 'ward-audio-v1'
let persistenceRequested = false

function savedAudioKey(surah: number, edition: string) {
  return `ward:offline-audio:${edition}:${surah}`
}

export async function saveAudioOffline(url: string, surah: number, edition: string) {
  if (!('caches' in window)) throw new Error('التخزين المحلي للصوت غير مدعوم في هذا المتصفح')
  const cache = await caches.open(AUDIO_CACHE)
  const key = new Request(url, { method: 'GET' })
  if (await cache.match(key)) {
    localStorage.setItem(savedAudioKey(surah, edition), url)
    return
  }
  if (!persistenceRequested) {
    persistenceRequested = true
    try { await navigator.storage?.persist?.() } catch { /* Best effort: browser may decline persistent storage. */ }
  }

  let response: Response
  try {
    response = await fetch(url, { cache: 'reload' })
  } catch {
    response = await fetch(url, { mode: 'no-cors', cache: 'reload' })
  }
  if (!response.ok && response.type !== 'opaque') throw new Error(`تعذّر تنزيل الصوت (${response.status})`)
  await cache.put(key, response.clone())
  localStorage.setItem(savedAudioKey(surah, edition), url)
}

export async function hasOfflineAudio(surah: number, edition: string) {
  try {
    const url = localStorage.getItem(savedAudioKey(surah, edition))
    if (!url || !('caches' in window)) return false
    const cache = await caches.open(AUDIO_CACHE)
    const found = await cache.match(new Request(url, { method: 'GET' }))
    if (!found) localStorage.removeItem(savedAudioKey(surah, edition))
    return Boolean(found)
  } catch { return false }
}
