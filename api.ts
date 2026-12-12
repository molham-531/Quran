import type { ApiEnvelope, Ayah, SurahMeta } from './types'
import { normalizeArabic } from './tajweed'

const API = 'https://api.alquran.cloud/v1'
const CDN = 'https://cdn.islamic.network/quran'
type LocalSurah = SurahMeta & { ayahs: Ayah[] }
type LocalQuran = { surahs: LocalSurah[] }
let localQuranPromise: Promise<LocalQuran> | null = null

function loadLocalQuran(signal?: AbortSignal): Promise<LocalQuran> {
  if (!localQuranPromise) {
    localQuranPromise = fetch('/quran-data.json')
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
      numberOfAyahs: surah.numberOfAyahs,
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
  return quran.surahs.map(({ ayahs: _ayahs, ...surah }) => surah)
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
    numberOfAyahs: surah.numberOfAyahs,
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

export function ayahRangeAudioUrl(surahNumber: number, fromAyah: number, toAyah: number, edition: string) {
  // Keep the selection in one continuous surah recording. MP3Quran prepares a
  // single clip, avoiding per-ayah audio restarts on mobile browsers.
  if (edition !== 'ar.husary') return null
  return `https://api.mp3quran.net/v4/recitations/mahmoud-husary/r1/surahs/${surahNumber}/clip?ayah=${fromAyah}-${toAyah}`
}

export function surahAudioUrl(surahNumber: number, edition: string) {
  const paddedSurah = String(surahNumber).padStart(3, '0')
  if (edition === 'ar.husary') {
    return `https://cdn.mp3quran.net/audio/mahmoud-husary/r1/${paddedSurah}.mp3`
  }
  const surahEdition = edition === 'ar.minshawi' ? 'ar.muhammadsiddiqalminshawimujawwad' : edition
  return `${CDN}/audio-surah/128/${surahEdition}/${surahNumber}.mp3`
}
