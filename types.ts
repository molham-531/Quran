export type SurahMeta = {
  number: number
  name: string
  englishName?: string
  numberOfAyahs: number
  revelationType?: string
}

export type Ayah = {
  number: number
  numberInSurah: number
  text: string
  juz?: number
  page?: number
  surah?: SurahMeta
  audio?: string
}

export type ApiEnvelope<T> = { code: number; status: string; data: T }
export type ViewMode = 'reading' | 'memorize' | 'selftest'
export type BrowseMode = 'surah' | 'page' | 'juz'

export type TajweedRule = {
  id: string
  codes: string[]
  title: string
  short: string
  description: string
  example: string
  color: string
  supported: boolean
}

export type TajweedChunk = { text: string; rule?: TajweedRule }
export type TajweedWord = TajweedChunk[]
