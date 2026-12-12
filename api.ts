import type { ApiEnvelope, Ayah, SurahMeta } from './types'

const API = 'https://api.alquran.cloud/v1'
const CDN = 'https://cdn.islamic.network/quran'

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

export const fetchSurahs = (signal?: AbortSignal) => request<SurahMeta[]>('/surah', signal)
export const fetchSurahAyahs = (surah: number, signal?: AbortSignal) => request<{ ayahs: Ayah[]; number: number; name: string }>(`/surah/${surah}/quran-tajweed`, signal)
export const fetchPageAyahs = (page: number, signal?: AbortSignal) => request<{ ayahs: Ayah[] }>(`/page/${page}/quran-tajweed`, signal)
export const fetchJuzAyahs = (juz: number, signal?: AbortSignal) => request<{ ayahs: Ayah[] }>(`/juz/${juz}/quran-tajweed`, signal)
export const fetchTafsir = (ayah: number, signal?: AbortSignal) => request<{ text: string; number: number }>(`/ayah/${ayah}/ar.muyassar`, signal)
export const searchQuran = (query: string, signal?: AbortSignal) => request<{ matches: (Ayah & { surah: SurahMeta })[] }>(`/search/${encodeURIComponent(query)}/all/ar`, signal)

export function ayahAudioUrl(ayahNumber: number, edition: string) {
  return `${CDN}/audio/128/${edition}/${ayahNumber}.mp3`
}

export function surahAudioUrl(surahNumber: number, edition: string) {
  const paddedSurah = String(surahNumber).padStart(3, '0')
  if (edition === 'ar.husary') {
    return `https://cdn.mp3quran.net/audio/mahmoud-husary/r1/${paddedSurah}.mp3`
  }
  const surahEdition = edition === 'ar.minshawi' ? 'ar.muhammadsiddiqalminshawimujawwad' : edition
  return `${CDN}/audio-surah/128/${surahEdition}/${surahNumber}.mp3`
}
