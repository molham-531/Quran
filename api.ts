import type { ApiEnvelope, Ayah, SurahMeta } from './types'
import { normalizeArabic } from './tajweed'

const API = 'https://api.alquran.cloud/v1'
const CDN = 'https://cdn.islamic.network/quran'
type LocalSurah = SurahMeta & { ayahs: Ayah[] }
type LocalQuran = { surahs: LocalSurah[] }
let localQuranPromise: Promise<LocalQuran> | null = null

function loadLocalQuran(signal?: AbortSignal): Promise<LocalQuran> {
  if (!localQuranPromise) {
    localQuranPromise = fetch(`${import.meta.env.BASE_URL}quran-data.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`بيانات المصحف المحلية غير متاحة (${response.status})`)
        return response.json() as Promise<LocalQuran>
      })
      .catch((error: unknown) => {
        localQuranPromise = null
        throw error
      })
  }
  if (signal?.aborted) return Promise.reject(new DOMException('تم إلغاء الطلب', 'AbortError'))
  return localQuranPromise.then((quran) => {
    if (signal?.aborted) throw new DOMException('تم إلغاء الطلب', 'AbortError')
    return quran
  })
}

async function allLocalAyahs(signal?: AbortSignal): Promise<Ayah[]> {
  const quran = await loadLocalQuran(signal)
  return quran.surahs.flatMap((surah) => {
    const metadata: SurahMeta = {
      number: surah.number,
      name: surah.name,
      englishName: surah.englishName,
      revelationType: surah.revelationType,
      numberOfAyahs: surah.ayahs.length,
    }
    return surah.ayahs.map((ayah) => ({ ...ayah, surah: metadata }))
  })
}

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
  const quran = await loadLocalQuran(signal)
  return quran.surahs.map(({ ayahs, ...surah }) => ({ ...surah, numberOfAyahs: ayahs.length }))
}

export async function fetchSurahAyahs(surahNumber: number, signal?: AbortSignal) {
  const quran = await loadLocalQuran(signal)
  const surah = quran.surahs.find((item) => item.number === surahNumber)
  if (!surah) throw new Error('السورة المطلوبة غير موجودة')
  const metadata: SurahMeta = {
    number: surah.number,
    name: surah.name,
    englishName: surah.englishName,
    revelationType: surah.revelationType,
    numberOfAyahs: surah.ayahs.length,
  }
  return { number: surah.number, name: surah.name, ayahs: surah.ayahs.map((ayah) => ({ ...ayah, surah: metadata })) }
}

export async function fetchPageAyahs(page: number, signal?: AbortSignal) {
  const ayahs = await allLocalAyahs(signal)
  const pageAyahs = ayahs.filter((ayah) => ayah.page === page)
  if (!pageAyahs.length) throw new Error('رقم الصفحة خارج نطاق المصحف')
  return { ayahs: pageAyahs }
}

export async function fetchJuzAyahs(juz: number, signal?: AbortSignal) {
  const ayahs = await allLocalAyahs(signal)
  const juzAyahs = ayahs.filter((ayah) => ayah.juz === juz)
  if (!juzAyahs.length) throw new Error('رقم الجزء خارج نطاق المصحف')
  return { ayahs: juzAyahs }
}

export const fetchTafsir = (ayah: number, signal?: AbortSignal) => request<{ text: string; number: number }>(`/ayah/${ayah}/ar.muyassar`, signal)

export async function searchQuran(query: string, signal?: AbortSignal): Promise<{ matches: (Ayah & { surah: SurahMeta })[] }> {
  const needle = normalizeArabic(query)
  if (!needle) return { matches: [] }
  const ayahs = await allLocalAyahs(signal)
  return { matches: ayahs
    .filter((ayah) => normalizeArabic(ayah.text).includes(needle))
    .slice(0, 100) as (Ayah & { surah: SurahMeta })[] }
}

export function ayahAudioUrl(ayahNumber: number, edition: string) {
  return `${CDN}/audio/128/${edition}/${ayahNumber}.mp3`
}

export function hasBundledAudioPack() {
  return import.meta.env.VITE_OFFLINE_AUDIO_PACK === 'true'
}

const mp3QuranReciterSearch: Record<string, string> = {
  'ar.minshawi': 'minshawi',
  'ar.alafasy': 'alafasy',
}
const mp3QuranRecitationCache: Record<string, string> = { 'ar.husary': 'mahmoud-husary/r1' }
type AyahTiming = [number, number, number]
export type RangeTrack = { audioUrl: string; ayahs: AyahTiming[] }
type AyahRangeSegment = { audioUrl: string; startMs: number; endMs: number; ayahs: AyahTiming[] }
const rangeTrackCache = new Map<string, Promise<RangeTrack>>()

async function getRangeTrack(surahNumber: number, edition: string): Promise<RangeTrack> {
  if (hasBundledAudioPack()) {
    const paddedSurah = String(surahNumber).padStart(3, '0')
    const response = await fetch(`${import.meta.env.BASE_URL}audio-timings/${edition}/${paddedSurah}.json`)
    if (!response.ok) throw new Error('توقيت الآيات غير موجود في ملفات الموقع')
    const payload = await response.json() as { data?: { ayahs?: AyahTiming[] } }
    const ayahs = payload.data?.ayahs ?? []
    if (!ayahs.length) throw new Error('توقيت الآيات غير متوفر لهذه السورة')
    const track = { audioUrl: surahAudioUrl(surahNumber, edition), ayahs }
    try { localStorage.setItem(`ward:range-track:${edition}:${surahNumber}`, JSON.stringify(track)) } catch { /* Local file remains the source of truth. */ }
    return track
  }

  const cacheKey = `ward:range-track:${edition}:${surahNumber}`
  try {
    const cached = localStorage.getItem(cacheKey)
    if (cached) {
      const parsed = JSON.parse(cached) as RangeTrack
      if (parsed.audioUrl && Array.isArray(parsed.ayahs) && parsed.ayahs.length) {
        return { ...parsed, audioUrl: hasBundledAudioPack() ? surahAudioUrl(surahNumber, edition) : parsed.audioUrl }
      }
    }
  } catch { /* Storage may be disabled on managed devices. */ }

  // MP3Quran's existing full-surah recording is seekable; use its timing data
  // instead of waiting for a generated clip to be prepared on the server.
  let recitationCode = mp3QuranRecitationCache[edition]
  if (!recitationCode) {
    const query = mp3QuranReciterSearch[edition]
    if (!query) throw new Error('هذا القارئ غير متاح للتشغيل المحلي')
    const recitersResponse = await fetch(`https://api.mp3quran.net/v4/reciters?q=${encodeURIComponent(query)}`)
    if (!recitersResponse.ok) throw new Error('تعذّر البحث عن القارئ')
    const recitersData = await recitersResponse.json() as { data?: { code: string }[] }
    const reciterCode = recitersData.data?.[0]?.code
    if (!reciterCode) throw new Error('القارئ غير متوفر لخدمة المقاطع')

    const recitationsResponse = await fetch(`https://api.mp3quran.net/v4/recitations?reciter=${encodeURIComponent(reciterCode)}&riwayah=hafs_an_asim&has=ayah_timings&all=true`)
    if (!recitationsResponse.ok) throw new Error('لا توجد بيانات توقيت لهذا القارئ')
    const recitationsData = await recitationsResponse.json() as {
      data?: { code: string; style?: string; has_ayah_timings?: boolean; coverage?: { surahs?: number[] }; riwayahs?: { code: string }[] }[]
    }
    const recitation = recitationsData.data?.find((item) =>
      item.has_ayah_timings !== false && item.coverage?.surahs?.includes(surahNumber) &&
      item.riwayahs?.some((riwayah) => riwayah.code === 'hafs_an_asim'),
    ) ?? recitationsData.data?.find((item) => item.has_ayah_timings !== false && item.coverage?.surahs?.includes(surahNumber))
    if (!recitation) throw new Error('لا يتوفر مدى متصل لهذه السورة عند هذا القارئ')
    recitationCode = recitation.code
    mp3QuranRecitationCache[edition] = recitationCode
  }
  const encodedCode = recitationCode.split('/').map(encodeURIComponent).join('/')
  const apiBase = `https://api.mp3quran.net/v4/recitations/${encodedCode}/surahs/${surahNumber}`
  const audioRequest = edition === 'ar.husary'
    ? Promise.resolve({ url: surahAudioUrl(surahNumber, edition) })
    : fetch(apiBase).then(async (response) => {
      if (!response.ok) throw new Error('تعذّر تحميل ملف السورة')
      const result = await response.json() as { data?: { files?: { original?: { url?: string } } } }
      const url = result.data?.files?.original?.url
      if (!url) throw new Error('رابط تلاوة السورة غير متوفر')
      return { url }
    })
  const timingRequest = fetch(`${apiBase}/ayah-timings`).then(async (response) => {
    if (!response.ok) throw new Error('توقيت الآيات غير متوفر لهذا القارئ')
    const result = await response.json() as { data?: { ayahs?: AyahTiming[] } }
    return result.data?.ayahs ?? []
  })
  const [audio, ayahs] = await Promise.all([audioRequest, timingRequest])
  if (!ayahs.length) throw new Error('لم تُستلم توقيتات الآيات')
  const track = { audioUrl: audio.url, ayahs }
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

export function surahAudioUrl(surahNumber: number, edition: string) {
  const paddedSurah = String(surahNumber).padStart(3, '0')
  if (hasBundledAudioPack()) return `${import.meta.env.BASE_URL}audio/${edition}/${paddedSurah}.mp3`
  if (edition === 'ar.husary') {
    return `https://cdn.mp3quran.net/audio/mahmoud-husary/r1/${paddedSurah}.mp3`
  }
  const surahEdition = edition === 'ar.minshawi' ? 'ar.muhammadsiddiqalminshawimujawwad' : edition
  return `${CDN}/audio-surah/128/${surahEdition}/${surahNumber}.mp3`
}
