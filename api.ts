import type { ApiEnvelope, Ayah, SurahMeta } from './types'

const API = 'https://api.alquran.cloud/v1'
const CDN = 'https://cdn.islamic.network/quran'

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API}${path}`, { signal })
  if (!response.ok) throw new Error(`تعذّر الاتصال بخدمة القرآن (${response.status})`)
  const payload = (await response.json()) as ApiEnvelope<T>
  if (payload.code !== 200) throw new Error('لم تصل بيانات القراءة المطلوبة')
  return payload.data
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
