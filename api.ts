import type { ApiEnvelope, Ayah, SurahMeta } from './types'
import { normalizeArabic } from './tajweed'

const API = 'https://api.alquran.cloud/v1'
type LocalSurah = SurahMeta & { ayahs: Ayah[] }
let surahCatalogPromise: Promise<SurahMeta[]> | null = null
let searchIndexPromise: Promise<SearchIndexEntry[]> | null = null
type SearchIndexEntry = [number, number, number, string, number, number]
const localSurahPromises = new Map<number, Promise<LocalSurah>>()
const pagePromises = new Map<number, Promise<{ ayahs: Ayah[] }>>()
const juzPromises = new Map<number, Promise<{ ayahs: Ayah[] }>>()

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${API}${path}`, { signal, cache: 'no-cache' })
      if (!response.ok) throw new Error(`تعذّر الاتصال بخدمة القرآن (${response.status})`)
      const payload = (await response.json()) as ApiEnvelope<T>
      if (payload.code !== 200) throw new Error('لم تصل بيانات القراءة المطلوبة')
      return payload.data
    } catch (error) {
      if (signal?.aborted) throw error
      lastError = error
      if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 300))
    }
  }
  throw lastError ?? new Error('تعذّر الاتصال بخدمة القرآن')
}

export async function fetchSurahs(signal?: AbortSignal): Promise<SurahMeta[]> {
  if (!surahCatalogPromise) {
    surahCatalogPromise = fetch('/quran/index.json')
      .then((response) => {
        if (!response.ok) throw new Error(`فهرس المصحف المحلي غير متاح (${response.status})`)
        return response.json() as Promise<SurahMeta[]>
      })
      .catch((error: unknown) => {
        surahCatalogPromise = null
        throw error
      })
  }
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  const surahs = await surahCatalogPromise
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  return surahs
}

export async function fetchSurahAyahs(surahNumber: number, signal?: AbortSignal) {
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) throw new Error('السورة المطلوبة غير موجودة')
  let surahPromise = localSurahPromises.get(surahNumber)
  if (!surahPromise) {
    const paddedNumber = String(surahNumber).padStart(3, '0')
    surahPromise = fetch(`/quran/surahs/${paddedNumber}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`بيانات السورة غير متاحة (${response.status})`)
        return response.json() as Promise<LocalSurah>
      })
    localSurahPromises.set(surahNumber, surahPromise)
    void surahPromise.catch(() => localSurahPromises.delete(surahNumber))
  }
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  const surah = await surahPromise
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  const metadata: SurahMeta = { ...surah, numberOfAyahs: surah.ayahs.length }
  return { number: surah.number, name: surah.name, ayahs: surah.ayahs.map((ayah) => ({ ...ayah, surah: metadata })) }
}

export async function fetchPageAyahs(page: number, signal?: AbortSignal) {
  if (!Number.isInteger(page) || page < 1 || page > 604) throw new Error('رقم الصفحة خارج نطاق المصحف')
  let pagePromise = pagePromises.get(page)
  if (!pagePromise) {
    pagePromise = fetch(`/quran/pages/${String(page).padStart(3, '0')}.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error('بيانات الصفحة غير متاحة')
        const data = await response.json() as { ayahs: Ayah[] }
        if (!data.ayahs.length) throw new Error('رقم الصفحة خارج نطاق المصحف')
        return data
      })
    pagePromises.set(page, pagePromise)
    void pagePromise.catch(() => pagePromises.delete(page))
  }
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  const data = await pagePromise
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  return data
}

export async function fetchJuzAyahs(juz: number, signal?: AbortSignal) {
  if (!Number.isInteger(juz) || juz < 1 || juz > 30) throw new Error('رقم الجزء خارج نطاق المصحف')
  let juzPromise = juzPromises.get(juz)
  if (!juzPromise) {
    juzPromise = fetch(`/quran/juz/${String(juz).padStart(2, '0')}.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error('بيانات الجزء غير متاحة')
        const data = await response.json() as { ayahs: Ayah[] }
        if (!data.ayahs.length) throw new Error('رقم الجزء خارج نطاق المصحف')
        return data
      })
    juzPromises.set(juz, juzPromise)
    void juzPromise.catch(() => juzPromises.delete(juz))
  }
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  const data = await juzPromise
  if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
  return data
}

export const fetchTafsir = (ayah: number, signal?: AbortSignal) => request<{ text: string; number: number }>(`/ayah/${ayah}/ar.muyassar`, signal)

export async function searchQuran(query: string, signal?: AbortSignal): Promise<{ matches: (Ayah & { surah: SurahMeta })[] }> {
  const needle = normalizeArabic(query)
  if (!needle) return { matches: [] }
  if (!searchIndexPromise) {
    searchIndexPromise = fetch('/quran/search.json', { signal })
      .then((response) => {
        if (!response.ok) throw new Error('فهرس البحث غير متاح')
        return response.json() as Promise<SearchIndexEntry[]>
      })
      .catch((error: unknown) => {
        searchIndexPromise = null
        throw error
      })
  }
  const [catalog, index] = await Promise.all([fetchSurahs(signal), searchIndexPromise])
  const surahs = new Map(catalog.map((surah) => [surah.number, surah]))
  const matches = index
    .filter(([, , , text]) => normalizeArabic(text).includes(needle))
    .slice(0, 100)
    .flatMap(([globalNumber, surahNumber, ayahNumber, text, page, juz]) => {
      const surah = surahs.get(surahNumber)
      return surah ? [{
        number: globalNumber,
        numberInSurah: ayahNumber,
        text,
        page,
        juz,
        surah,
      }] : []
    })
  return { matches }
}

const externalAudioEditions = new Set(['ar.husary', 'ar.minshawi', 'ar.abdulbasit'])
const mp3QuranReciterSearch: Record<string, string> = {
  'ar.husary': 'husary',
  'ar.minshawi': 'minshawi',
  'ar.abdulbasit': 'abdulbasit',
}
const knownReciterCodes: Record<string, string> = { 'ar.husary': 'mahmoud-husary' }
type AyahTiming = [number, number, number]
export type RangeTrack = { audioUrl: string; ayahs: AyahTiming[] }
type AyahRangeSegment = { audioUrl: string; startMs: number; endMs: number; ayahs: AyahTiming[] }
const rangeTrackCache = new Map<string, Promise<RangeTrack>>()
const recitationListCache = new Map<string, Promise<Mp3QuranRecitation[]>>()
const audioUrlCache = new Map<string, Promise<string>>()

type Mp3QuranRecitation = {
  code: string
  has_ayah_timings?: boolean
  coverage?: { surahs?: number[] }
  riwayahs?: { code: string }[]
}

export function isExternalAudioEdition(edition: string) {
  return externalAudioEditions.has(edition)
}

export function hasExternalAudio() {
  return externalAudioEditions.size > 0
}

export function hasExternalAudioForSurah(surahNumber: number, edition: string) {
  return isExternalAudioEdition(edition) && Number.isInteger(surahNumber) && surahNumber >= 1 && surahNumber <= 114
}

function readCachedMp3Url(key: string) {
  try {
    const value = localStorage.getItem(key)
    if (!value) return null
    return normalizeHttpsUrl(value)
  } catch { return null }
}

function normalizeHttpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : null
  } catch { return null }
}

function writeMp3Cache(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Streaming still works without browser storage. */ }
}

async function getMp3QuranRecitations(edition: string): Promise<Mp3QuranRecitation[]> {
  let pending = recitationListCache.get(edition)
  if (!pending) {
    pending = (async () => {
      const listCacheKey = `ward:mp3quran:recitations:${edition}`
      try {
        const cached = localStorage.getItem(listCacheKey)
        if (cached) {
          const parsed = JSON.parse(cached) as { savedAt?: number; data?: Mp3QuranRecitation[] }
          if (parsed.savedAt && Date.now() - parsed.savedAt < 7 * 24 * 60 * 60 * 1000 && Array.isArray(parsed.data) && parsed.data.length) return parsed.data
        }
      } catch { /* Refresh invalid or unavailable cached metadata. */ }

      let reciterCode = knownReciterCodes[edition]
      try { reciterCode = localStorage.getItem(`ward:mp3quran:reciter:${edition}`) || reciterCode } catch { /* Use the built-in search term. */ }
      if (!reciterCode) {
        const query = mp3QuranReciterSearch[edition]
        if (!query) throw new Error('هذا القارئ غير متاح للبث الخارجي')
        const recitersResponse = await fetch(`https://api.mp3quran.net/v4/reciters?q=${encodeURIComponent(query)}`)
        if (!recitersResponse.ok) throw new Error('تعذّر البحث عن القارئ')
        const recitersData = await recitersResponse.json() as { data?: { code: string }[] }
        const foundReciterCode = recitersData.data?.[0]?.code
        if (!foundReciterCode) throw new Error('القارئ غير متوفر في خدمة الصوت')
        reciterCode = foundReciterCode
        writeMp3Cache(`ward:mp3quran:reciter:${edition}`, foundReciterCode)
      }

      const recitationQuery = new URLSearchParams({ reciter: reciterCode, riwayah: 'hafs_an_asim', has: 'ayah_timings', all: 'true' })
      if (edition === 'ar.minshawi' || edition === 'ar.abdulbasit') recitationQuery.set('style', 'murattal')
      const response = await fetch(`https://api.mp3quran.net/v4/recitations?${recitationQuery}`)
      if (!response.ok) throw new Error('لا توجد بيانات تلاوة متاحة لهذا القارئ')
      const result = await response.json() as { data?: Mp3QuranRecitation[] }
      const recitations = result.data ?? []
      if (!recitations.length) throw new Error('القارئ غير متوفر لخدمة الصوت')
      writeMp3Cache(listCacheKey, JSON.stringify({ savedAt: Date.now(), data: recitations }))
      return recitations
    })()
    recitationListCache.set(edition, pending)
    void pending.catch(() => recitationListCache.delete(edition))
  }
  return pending
}

async function getMp3QuranRecitationCode(surahNumber: number, edition: string) {
  if (!hasExternalAudioForSurah(surahNumber, edition)) throw new Error('التلاوة المطلوبة غير متاحة')
  const codeCacheKey = `ward:mp3quran:recitation:${edition}:${surahNumber}`
  try {
    const cachedCode = localStorage.getItem(codeCacheKey)
    if (cachedCode) return cachedCode
  } catch { /* Resolve the recitation from the public catalogue. */ }
  const recitations = await getMp3QuranRecitations(edition)
  const recitation = recitations.find((item) =>
    item.has_ayah_timings !== false && item.coverage?.surahs?.includes(surahNumber) &&
    item.riwayahs?.some((riwayah) => riwayah.code === 'hafs_an_asim'),
  ) ?? recitations.find((item) => item.has_ayah_timings !== false && item.coverage?.surahs?.includes(surahNumber))
  if (!recitation) throw new Error('لا توجد تلاوة متاحة لهذه السورة عند هذا القارئ')
  writeMp3Cache(codeCacheKey, recitation.code)
  return recitation.code
}

function mp3QuranSurahEndpoint(recitationCode: string, surahNumber: number) {
  const encodedCode = recitationCode.split('/').map(encodeURIComponent).join('/')
  return `https://api.mp3quran.net/v4/recitations/${encodedCode}/surahs/${surahNumber}`
}

async function getMp3QuranAudioUrl(surahNumber: number, edition: string): Promise<string> {
  if (!hasExternalAudioForSurah(surahNumber, edition)) throw new Error('التلاوة المطلوبة غير متاحة')
  const audioCacheKey = `ward:mp3quran:audio:${edition}:${surahNumber}`
  const cachedUrl = readCachedMp3Url(audioCacheKey)
  if (cachedUrl) return cachedUrl
  const cacheKey = `${edition}:${surahNumber}`
  let pending = audioUrlCache.get(cacheKey)
  if (!pending) {
    pending = (async () => {
      const recitationCode = await getMp3QuranRecitationCode(surahNumber, edition)
      const response = await fetch(mp3QuranSurahEndpoint(recitationCode, surahNumber))
      if (!response.ok) throw new Error('ملف صوت هذه السورة غير متوفر عند القارئ')
      const result = await response.json() as { data?: { files?: { original?: { url?: string }; mp3_64?: { url?: string } } } }
      const url = result.data?.files?.mp3_64?.url ?? result.data?.files?.original?.url
      if (!url || !/^https:\/\//u.test(url)) throw new Error('رابط صوت السورة غير متاح')
      writeMp3Cache(audioCacheKey, url)
      return url
    })()
    audioUrlCache.set(cacheKey, pending)
    void pending.catch(() => audioUrlCache.delete(cacheKey))
  }
  return pending
}

export function fetchSurahAudioUrl(surahNumber: number, edition: string) {
  return getMp3QuranAudioUrl(surahNumber, edition)
}

export function getCachedSurahAudioUrl(surahNumber: number, edition: string): string | null {
  if (!hasExternalAudioForSurah(surahNumber, edition)) return null
  return readCachedMp3Url(`ward:mp3quran:audio:${edition}:${surahNumber}`)
}

export function getImmediateSurahAudioUrl(surahNumber: number, edition: string): string | null {
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) return null
  const directServers: Record<string, { host: string; folder: string }> = {
    'ar.husary': { host: 'server13.mp3quran.net', folder: 'husr' },
    'ar.minshawi': { host: 'server10.mp3quran.net', folder: 'minsh' },
    'ar.abdulbasit': { host: 'server7.mp3quran.net', folder: 'basit' },
  }
  const server = directServers[edition]
  if (server) {
    return `https://${server.host}/${server.folder}/${String(surahNumber).padStart(3, '0')}.mp3`
  }
  return getCachedSurahAudioUrl(surahNumber, edition)
}

async function getRangeTrack(surahNumber: number, edition: string): Promise<RangeTrack> {
  const cacheKey = `ward:range-track:${edition}:${surahNumber}`
  try {
    const cached = localStorage.getItem(cacheKey)
    if (cached) {
      const parsed = JSON.parse(cached) as RangeTrack
      if (normalizeHttpsUrl(parsed.audioUrl) === parsed.audioUrl && Array.isArray(parsed.ayahs) && parsed.ayahs.length) {
        return parsed
      }
    }
  } catch { /* Storage may be disabled on managed devices. */ }

  const recitationCode = await getMp3QuranRecitationCode(surahNumber, edition)
  const apiBase = mp3QuranSurahEndpoint(recitationCode, surahNumber)
  const [audioUrl, ayahs] = await Promise.all([
    getMp3QuranAudioUrl(surahNumber, edition),
    fetch(`${apiBase}/ayah-timings`).then(async (response) => {
      if (!response.ok) throw new Error('توقيت الآيات غير متوفر لهذا القارئ')
      const result = await response.json() as { data?: { ayahs?: AyahTiming[] } }
      return result.data?.ayahs ?? []
    }),
  ])
  if (!ayahs.length) throw new Error('لم تُستلم توقيتات الآيات')
  const track = { audioUrl, ayahs }
  try { localStorage.setItem(cacheKey, JSON.stringify(track)) } catch { /* In-memory playback still works. */ }
  return track
}

export function primeRangeTrack(surahNumber: number, edition: string, track: RangeTrack) {
  const key = `${edition}:${surahNumber}`
  rangeTrackCache.set(key, Promise.resolve(track))
  try { localStorage.setItem(`ward:range-track:${edition}:${surahNumber}`, JSON.stringify(track)) } catch { /* Cloud metadata still supports playback. */ }
}

export function fetchAyahRangeTrack(surahNumber: number, edition: string) {
  const key = `${edition}:${surahNumber}`
  let trackRequest = rangeTrackCache.get(key)
  if (!trackRequest) {
    trackRequest = getRangeTrack(surahNumber, edition)
    rangeTrackCache.set(key, trackRequest)
    void trackRequest.catch(() => rangeTrackCache.delete(key))
  }
  return trackRequest
}

export async function fetchAyahRangeSegment(surahNumber: number, fromAyah: number, toAyah: number, edition: string): Promise<AyahRangeSegment> {
  const track = await fetchAyahRangeTrack(surahNumber, edition)
  const first = track.ayahs.find(([ayah]) => ayah === fromAyah)
  const last = track.ayahs.find(([ayah]) => ayah === toAyah)
  if (!first || !last || last[2] <= first[1]) throw new Error('توقيت هذا المدى غير متوفر')
  const selected = track.ayahs.filter(([ayah]) => ayah >= fromAyah && ayah <= toAyah)
  return { audioUrl: track.audioUrl, startMs: first[1], endMs: last[2], ayahs: selected }
}

