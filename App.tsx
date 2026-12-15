import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clock3, Cloud, CloudOff, Expand, Headphones, Heart, Layers3, ListFilter, LoaderCircle, LogOut, Maximize2, Minimize2, Minus, Plus,
  Moon, Palette, Search, Sun, UserRound, X,
} from 'lucide-react'
import { fetchAyahRangeSegment, fetchAyahRangeTrack, fetchJuzAyahs, fetchPageAyahs, fetchSurahAyahs, fetchSurahs, fetchTafsir, hasBundledAudioForSurah, hasSiteHostedAudio, isSiteHostedEdition, primeRangeTrack, searchQuran, surahAudioUrl } from './api'
import type { Ayah, BrowseMode, SurahMeta, TajweedRule, ViewMode } from './types'
import type { SavedProgress } from './firebase'
import { fallbackSurahs, sampleAyahs, tajweedRules } from './data'
import { normalizeArabic, tajweedWords } from './tajweed'
import AyahText from './AyahText'
import TajweedBar from './TajweedBar'
import MemorizationPanel, { reciters } from './MemorizationPanel'
import PwaInstallButton from './PwaInstallButton'

type SearchMatch = Ayah & { surah: SurahMeta }
type SavedAyah = { surah: number; ayah: number }
type SavedState = SavedProgress
type CachedContent = { browseMode: BrowseMode; browseId: number; ayahs: Ayah[] }
type SpeechMarks = Record<number, { correct: number[]; wrong: number[] }>
type SpokenWord = { text: string; correct: boolean }
type RecitationTarget = { ayah: number; wordIndex: number; variants: string[] }

const disconnectedLetters: Record<string, string[]> = {
  'الم': ['ا', 'ل', 'م'], 'المص': ['ا', 'ل', 'م', 'ص'], 'الر': ['ا', 'ل', 'ر'],
  'المر': ['ا', 'ل', 'م', 'ر'], 'كهيعص': ['ك', 'ه', 'ي', 'ع', 'ص'], 'طه': ['ط', 'ه'],
  'طسم': ['ط', 'س', 'م'], 'طس': ['ط', 'س'], 'يس': ['ي', 'س'], 'ص': ['ص'],
  'حم': ['ح', 'م'], 'عسق': ['ع', 'س', 'ق'], 'ق': ['ق'], 'ن': ['ن'],
}
const disconnectedLetterNames: Record<string, string[]> = {
  'ا': ['ا', 'الف'], 'ل': ['ل', 'لام'], 'م': ['م', 'ميم'], 'ص': ['ص', 'صاد'],
  'ر': ['ر', 'را', 'راء'], 'ك': ['ك', 'كاف'], 'ه': ['ه', 'ها', 'هاء'], 'ي': ['ي', 'يا', 'ياء'],
  'ع': ['ع', 'عين'], 'ط': ['ط', 'طا', 'طاء'], 'س': ['س', 'سين'], 'ح': ['ح', 'حا', 'حاء'],
  'ق': ['ق', 'قاف'], 'ن': ['ن', 'نون'],
}

function normalizeRecitationWord(value: string) {
  return normalizeArabic(value.replace(/[\u0670\u0672]/gu, 'ا').replace(/\u06E5/gu, 'و').replace(/\u06E6/gu, 'ي'))
    .replace(/الصلوة/gu, 'الصلاة').replace(/صلوة/gu, 'صلاة')
    .replace(/الزكوة/gu, 'الزكاة').replace(/زكوة/gu, 'زكاة')
    .replace(/الحيوة/gu, 'الحياة').replace(/حيوة/gu, 'حياة')
    .replace(/النجوة/gu, 'النجاة').replace(/نجوة/gu, 'نجاة')
    .replace(/الربوا/gu, 'الربا')
}

function normalizeRecitationVariants(value: string) {
  // The source uses both U+0670 (dagger alif) and U+0672 in Uthmani spellings.
  // Include the regular-alif pronunciation and the ordinary unmarked spelling
  // used by speech recognizers (for example, ذَٰلِكَ -> ذالك / ذلك).
  const normalizedDaggerAlif = value.replace(/\u0672/gu, '\u0670')
  const variants = [
    normalizeArabic(normalizedDaggerAlif),
    normalizeRecitationWord(normalizedDaggerAlif),
    normalizeRecitationWord(normalizedDaggerAlif.replace(/\u0670/gu, '')),
  ]
  return [...new Set(variants.filter(Boolean))]
}

function arabicNumber(value: number) {
  return new Intl.NumberFormat('ar-EG').format(value)
}

function toSurahMeta(apiSurah: SurahMeta[]): SurahMeta[] {
  return apiSurah.map((surah) => ({ ...surah, name: surah.name.replace(/^سُورَةُ\s*/u, '') }))
}

function makeRecitationTargets(targetAyahs: Ayah[]): RecitationTarget[] {
  return targetAyahs.flatMap((ayah) => {
    const words = tajweedWords(ayah.text).map((word) => word.map((chunk) => chunk.text).join('')).filter((word) => normalizeArabic(word))
    return words.flatMap((word, wordIndex) => {
      const normalized = normalizeArabic(word)
      const isolatedLetters = ayah.numberInSurah <= 2 ? disconnectedLetters[normalized] : undefined
      if (isolatedLetters) return isolatedLetters.map((letter) => ({
        ayah: ayah.number,
        wordIndex,
        variants: disconnectedLetterNames[letter].map(normalizeRecitationWord),
      }))
      const variants = new Set(normalizeRecitationVariants(word))
      if (normalized === 'ذلك' || normalized === 'ذالك') variants.add('ذلك')
      if (normalized.includes('الرحمن') || normalized.includes('الرحمان')) variants.add('الرحمن')
      if (normalized.includes('الله') || normalized.includes('اللاه')) variants.add('الله')
      return [{ ayah: ayah.number, wordIndex, variants: [...variants].filter(Boolean) }]
    })
  })
}

function compareRecitation(targetAyahs: Ayah[], transcript: string) {
  const targets = makeRecitationTargets(targetAyahs)
  const spoken = normalizeRecitationWord(transcript).split(' ').filter(Boolean)
  const marks: SpeechMarks = {}
  const spokenWords: SpokenWord[] = []
  let cursor = 0

  const mark = (ayah: number, wordIndex: number, status: 'correct' | 'wrong') => {
    const entry = marks[ayah] ?? { correct: [], wrong: [] }
    if (!entry[status].includes(wordIndex)) entry[status].push(wordIndex)
    marks[ayah] = entry
  }

  for (const word of spoken) {
    let match = -1
    for (let index = cursor; index < Math.min(targets.length, cursor + 4); index += 1) {
      if (targets[index].variants.includes(word)) { match = index; break }
    }
    if (match >= 0) {
      for (let skipped = cursor; skipped < match; skipped += 1) mark(targets[skipped].ayah, targets[skipped].wordIndex, 'wrong')
      mark(targets[match].ayah, targets[match].wordIndex, 'correct')
      cursor = match + 1
      spokenWords.push({ text: word, correct: true })
    } else {
      if (cursor < targets.length) {
        mark(targets[cursor].ayah, targets[cursor].wordIndex, 'wrong')
        cursor += 1
      }
      spokenWords.push({ text: word, correct: false })
    }
  }
  return { marks, spokenWords }
}

type AccountAudioBadge = 'guest' | 'checking' | 'available' | 'device' | 'cloud' | 'saving' | 'error' | 'too-large' | 'unavailable'
type AppProps = { uid: string | null; userLabel: string; initialProgress: SavedProgress; progressError: boolean; onSignIn: () => void; onSignOut: () => void }

export default function App({ uid, userLabel, initialProgress, progressError, onSignIn, onSignOut }: AppProps) {
  const savedInitial = initialProgress
  const lastRead = savedInitial.lastRead
  const [surahs, setSurahs] = useState<SurahMeta[]>(fallbackSurahs)
  const [browseMode, setBrowseMode] = useState<BrowseMode>(lastRead?.browseMode ?? 'surah')
  const [browseId, setBrowseId] = useState(lastRead?.browseId ?? 1)
  const [surahNumber, setSurahNumber] = useState(lastRead?.surah ?? 1)
  const [ayahs, setAyahs] = useState<Ayah[]>(sampleAyahs)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem('ward:theme') === 'dark' ? 'dark' : 'light')
  const [viewMode, setViewMode] = useState<ViewMode>('reading')
  const [selectedAyah, setSelectedAyah] = useState(lastRead?.ayah ?? 1)
  const [tafsir, setTafsir] = useState('')
  const [tafsirLoading, setTafsirLoading] = useState(false)
  const [savedAyahs, setSavedAyahs] = useState<SavedAyah[]>(savedInitial.ayahs)
  const [enabledRules, setEnabledRules] = useState<Record<string, boolean>>(() => Object.fromEntries(tajweedRules.map((rule) => [rule.id, true])))
  const [selectedRule, setSelectedRule] = useState<TajweedRule | null>(null)
  const [isFocusMode, setIsFocusMode] = useState(false)
  const [floatingVisible, setFloatingVisible] = useState(true)
  const [focusKeyOpen, setFocusKeyOpen] = useState(false)
  const [practiceDrawerOpen, setPracticeDrawerOpen] = useState(false)
  const [fontScale, setFontScale] = useState(1)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([])
  const [searchBusy, setSearchBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [pageInput, setPageInput] = useState(String(lastRead?.browseMode === 'page' ? lastRead.browseId : 1))
  const [juzInput, setJuzInput] = useState(String(lastRead?.browseMode === 'juz' ? lastRead.browseId : 1))
  const [rangeStart, setRangeStart] = useState(1)
  const [rangeEnd, setRangeEnd] = useState(7)
  const [repeatCount, setRepeatCount] = useState(3)
  const [reciter, setReciter] = useState('ar.husary')
  const [playing, setPlaying] = useState(false)
  const [preparingAudio, setPreparingAudio] = useState(false)
  const [cloudSyncState, setCloudSyncState] = useState<'saved' | 'syncing' | 'offline'>(uid && !progressError ? 'saved' : 'offline')
  const [audioCloudState, setAudioCloudState] = useState<AccountAudioBadge>(uid ? 'checking' : 'guest')
  const [listenPromptAyah, setListenPromptAyah] = useState<Ayah | null>(null)
  const [reciterPickerAyah, setReciterPickerAyah] = useState<Ayah | null>(null)
  const [activeAudioAyah, setActiveAudioAyah] = useState<number | null>(null)
  const [repeatProgress, setRepeatProgress] = useState(0)
  const [maskMode, setMaskMode] = useState<'all' | 'first' | 'random'>('all')
  const [revealedWords, setRevealedWords] = useState<Record<string, boolean>>({})
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [speechError, setSpeechError] = useState('')
  const [speechRemoteAvailable, setSpeechRemoteAvailable] = useState(false)
  const [speechMarks, setSpeechMarks] = useState<SpeechMarks>({})
  const [spokenWords, setSpokenWords] = useState<SpokenWord[]>([])
  const [toast, setToast] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const playbackRun = useRef(0)
  const accountTrackSync = useRef(new Set<string>())
  const speechRef = useRef<any>(null)
  const revealTimers = useRef<Record<string, number>>({})
  const searchTimer = useRef<number | undefined>(undefined)
  const requestedAyah = useRef<number | null>(lastRead?.ayah ?? null)
  const restorePosition = useRef(Boolean(lastRead))
  const searchInputRef = useRef<HTMLInputElement>(null)
  const touchStartPoint = useRef<{ x: number; y: number } | null>(null)
  const ayahPressTimer = useRef<number | null>(null)
  const ayahPressStart = useRef<{ ayah: Ayah; x: number; y: number } | null>(null)
  const ayahLongPressTriggered = useRef(false)
  const ayahPressMoved = useRef(false)

  const currentSurah = surahs.find((surah) => surah.number === surahNumber) ?? fallbackSurahs[surahNumber - 1]
  const maxAyah = currentSurah?.numberOfAyahs ?? 7
  const displayAyahNumber = (ayah: Ayah) => ayah.numberInSurah || 1
  const savedCount = savedAyahs.length
  const completion = Math.min(100, Math.round((savedCount / 6236) * 100))
  const currentSurahSaved = savedAyahs.filter((ayah) => ayah.surah === surahNumber).length
  const correctSpeechCount = Object.values(speechMarks).reduce((count, marks) => count + marks.correct.length, 0)
  const wrongSpeechCount = Object.values(speechMarks).reduce((count, marks) => count + marks.wrong.length, 0)

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const getAccountTrack = useCallback(async (surah: number, edition: string) => {
    const localAudioIncluded = hasBundledAudioForSurah(surah, edition)
    const savedTrack = uid && !localAudioIncluded
      ? await import('./firebase').then(({ loadAccountAudioTrack }) => loadAccountAudioTrack(uid, edition, surah))
      : null
    if (savedTrack) {
      primeRangeTrack(surah, edition, savedTrack)
      return savedTrack
    }
    const track = await fetchAyahRangeTrack(surah, edition)
    const accountTrackKey = `${edition}:${surah}`
    if (uid && !accountTrackSync.current.has(accountTrackKey)) {
      accountTrackSync.current.add(accountTrackKey)
      void import('./firebase').then(async ({ loadAccountAudioTrack, saveAccountAudioTrack }) => {
        if (!await loadAccountAudioTrack(uid, edition, surah)) await saveAccountAudioTrack(uid, edition, surah, track)
      }).catch(() => accountTrackSync.current.delete(accountTrackKey))
    }
    return track
  }, [uid])

  const getAccountSegment = useCallback(async (surah: number, from: number, to: number, edition: string) => {
    await getAccountTrack(surah, edition)
    return fetchAyahRangeSegment(surah, from, to, edition)
  }, [getAccountTrack])

  useEffect(() => {
    if (!uid) { setAudioCloudState('guest'); return }
    if (!hasBundledAudioForSurah(surahNumber, reciter)) { setAudioCloudState('unavailable'); return }
    let active = true
    setAudioCloudState('checking')
    void import('./firebase').then(({ getAccountAudioState }) => getAccountAudioState(uid, surahNumber, reciter))
      .then((state) => { if (active) setAudioCloudState(state === 'none' ? 'available' : state) })
      .catch(() => { if (active) setAudioCloudState('available') })
    return () => { active = false }
  }, [uid, surahNumber, reciter])

  const saveCurrentAudioToAccount = async () => {
    if (!uid) { onSignIn(); return }
    if (!hasBundledAudioForSurah(surahNumber, reciter)) {
      showToast('تلاوة هذا القارئ غير متاحة للحفظ حاليًا.')
      return
    }
    setAudioCloudState('saving')
    try {
      const { saveAudioForAccount } = await import('./firebase')
      await saveAudioForAccount(uid, surahAudioUrl(surahNumber, reciter), surahNumber, reciter)
      setAudioCloudState('cloud')
      showToast(`حُفظت تلاوة سورة ${currentSurah?.name} للقارئ في حسابك.`)
    } catch (error) {
      if ((error as { code?: string })?.code === 'storage/file-too-large') {
        setAudioCloudState('too-large')
        showToast('هذا الملف أكبر من حد التخزين السحابي المتاح.')
      } else {
        setAudioCloudState('error')
        showToast('تعذّر حفظ الصوت سحابيًا. تحقق من اتصالك وإعدادات التخزين.')
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchSurahs(controller.signal).then((data) => setSurahs(toSurahMeta(data))).catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    const load = browseMode === 'surah'
      ? fetchSurahAyahs(browseId, controller.signal)
      : browseMode === 'page'
        ? fetchPageAyahs(browseId, controller.signal)
        : fetchJuzAyahs(browseId, controller.signal)
    load.then((response) => {
      const verses = response.ayahs ?? []
      if (!verses.length) throw new Error('لا توجد آيات في هذا الموضع')
      setAyahs(verses)
      try { localStorage.setItem('ward:last-content', JSON.stringify({ browseMode, browseId, ayahs: verses } satisfies CachedContent)) } catch { /* Cached reading is optional when storage is full. */ }
      if (verses[0].surah?.number) setSurahNumber(verses[0].surah.number)
      const requested = requestedAyah.current
      const initial = requested && verses.some((ayah) => ayah.numberInSurah === requested) ? requested : verses[0].numberInSurah
      requestedAyah.current = null
      setSelectedAyah(initial)
      setRangeStart(Math.min(initial, verses[0].numberInSurah))
      setRangeEnd(Math.max(initial, Math.min(initial + 6, verses[verses.length - 1].numberInSurah)))
    }).catch((error: unknown) => {
      if ((error as Error)?.name === 'AbortError') return
      let cached: CachedContent | null = null
      try {
        const value = localStorage.getItem('ward:last-content')
        if (value) cached = JSON.parse(value) as CachedContent
      } catch { cached = null }
      if (cached?.browseMode === browseMode && cached.browseId === browseId && cached.ayahs.length) {
        setAyahs(cached.ayahs)
        if (cached.ayahs[0].surah?.number) setSurahNumber(cached.ayahs[0].surah.number)
        const first = cached.ayahs[0].numberInSurah || 1
        setSelectedAyah(first)
        setRangeStart(first)
        setRangeEnd(Math.min(first + 6, cached.ayahs[cached.ayahs.length - 1].numberInSurah))
        setLoadError('تعذّر فتح ملف المصحف المحلي؛ نعرض نسخة هذا الموضع المحفوظة على الجهاز.')
      } else {
        setLoadError('تعذّر فتح بيانات المصحف المرفقة بالتطبيق. أعد تحميل الصفحة، وإن استمر الخلل تأكد من نشر ملف quran-data.json مع التطبيق.')
        if (browseMode === 'surah' && browseId === 1) {
          setAyahs(sampleAyahs)
          setLoadError((message) => `${message} المعروض حالياً نص تجريبي لسورة الفاتحة.`)
        }
        else setAyahs([])
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
    // lastRead is the initial bookmark; subsequent navigation is driven by browseMode/browseId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browseMode, browseId, retryKey])

  useEffect(() => {
    localStorage.setItem('ward:theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const saved: SavedState = {
      ayahs: savedAyahs,
      lastRead: { browseMode, browseId, surah: surahNumber, ayah: selectedAyah },
    }
    const progressKey = uid ? `ward:progress:${uid}` : 'ward:progress:guest'
    try { localStorage.setItem(progressKey, JSON.stringify(saved)) } catch { /* Local progress is optional when storage is full. */ }
    if (!uid) {
      setCloudSyncState('offline')
      return
    }
    setCloudSyncState('syncing')
    const timer = window.setTimeout(() => {
      void import('./firebase').then(({ saveUserProgress }) => saveUserProgress(uid, saved))
        .then(() => setCloudSyncState('saved')).catch(() => setCloudSyncState('offline'))
    }, 650)
    return () => window.clearTimeout(timer)
  }, [uid, savedAyahs, browseMode, browseId, surahNumber, selectedAyah])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (practiceDrawerOpen) {
        setPracticeDrawerOpen(false)
        return
      }
      if (isFocusMode && !document.fullscreenElement) setIsFocusMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [isFocusMode, practiceDrawerOpen])

  useEffect(() => {
    const target = rootRef.current
    if (!target || !ayahs.length) return
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (!visible) return
      const globalNumber = Number((visible.target as HTMLElement).dataset.ayahGlobal)
      const ayah = ayahs.find((item) => item.number === globalNumber)
      if (!ayah) return
      const localNumber = ayah.numberInSurah || 1
      const surah = ayah.surah?.number ?? surahNumber
      setSelectedAyah((value) => value === localNumber ? value : localNumber)
      setSurahNumber((value) => value === surah ? value : surah)
    }, { root: isFocusMode ? target : null, rootMargin: '-16% 0px -69% 0px', threshold: 0 })
    target.querySelectorAll<HTMLElement>('[data-ayah-global]').forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [ayahs, browseMode, browseId, isFocusMode, savedAyahs, surahNumber])

  useEffect(() => {
    if (loading || !restorePosition.current || !ayahs.length) return
    const targetAyah = ayahs.find((ayah) => ayah.numberInSurah === selectedAyah && (ayah.surah?.number ?? surahNumber) === surahNumber)
    const row = targetAyah && rootRef.current?.querySelector<HTMLElement>(`[data-ayah-global="${targetAyah.number}"]`)
    if (row) window.setTimeout(() => row.scrollIntoView({ block: 'center' }), 90)
    restorePosition.current = false
  }, [loading, ayahs, selectedAyah, surahNumber])

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])

  useEffect(() => {
    const onSurahArrow = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        chooseSurah(Math.max(1, surahNumber - 1))
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        chooseSurah(Math.min(114, surahNumber + 1))
      }
    }
    window.addEventListener('keydown', onSurahArrow)
    return () => window.removeEventListener('keydown', onSurahArrow)
  }, [surahNumber, isFocusMode])

  useEffect(() => {
    if (!isFocusMode) return
    const onFullScreenChange = () => { if (!document.fullscreenElement) setIsFocusMode(false) }
    document.addEventListener('fullscreenchange', onFullScreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullScreenChange)
  }, [isFocusMode])

  useEffect(() => {
    if (!isFocusMode) setFocusKeyOpen(false)
  }, [isFocusMode])

  useEffect(() => () => {
    playbackRun.current += 1
    audioRef.current?.pause()
    speechRef.current?.stop?.()
    if (ayahPressTimer.current !== null) window.clearTimeout(ayahPressTimer.current)
    Object.values(revealTimers.current).forEach(window.clearTimeout)
  }, [])

  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([])
      setSearchError('')
      return
    }
    window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => {
      if (searchTerm.trim().length < 2) return
      setSearchBusy(true)
      setSearchError('')
      searchQuran(searchTerm.trim())
        .then((data) => { setSearchResults(data.matches ?? []); setSearchOpen(true) })
        .catch(() => { setSearchError('تعذّر البحث الآن؛ تحقق من الاتصال وحاول مجدداً.'); setSearchResults([]) })
        .finally(() => setSearchBusy(false))
    }, 380)
    return () => window.clearTimeout(searchTimer.current)
  }, [searchTerm])

  const saveLastRead = useCallback((ayah: Ayah) => {
    const surah = ayah.surah?.number ?? surahNumber
    setSelectedAyah(ayah.numberInSurah)
    setSurahNumber(surah)
  }, [browseMode, browseId, savedAyahs, surahNumber])

  const openAyah = useCallback(async (ayah: Ayah) => {
    saveLastRead(ayah)
    setListenPromptAyah(null)
    setReciterPickerAyah(null)
    setTafsirLoading(true)
    setTafsir('')
    try {
      const result = await fetchTafsir(ayah.number)
      setTafsir(result.text)
    } catch {
      setTafsir('لم يتوفر التفسير حالياً. جرّب الاتصال بالإنترنت ثم افتح الآية مرة أخرى.')
    } finally { setTafsirLoading(false) }
  }, [saveLastRead])

  const chooseSurah = (number: number) => {
    requestedAyah.current = null
    setListenPromptAyah(null)
    setReciterPickerAyah(null)
    setBrowseMode('surah')
    setBrowseId(number)
    setSurahNumber(number)
    setSelectedAyah(1)
    setSearchOpen(false)
    setTafsir('')
    if (isFocusMode) rootRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    else window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const onAyahTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartPoint.current = null
      return
    }
    const touch = event.touches[0]
    touchStartPoint.current = { x: touch.clientX, y: touch.clientY }
  }

  const onAyahTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartPoint.current
    touchStartPoint.current = null
    const touch = event.changedTouches[0]
    if (!start || !touch) return
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (Math.abs(deltaX) < 72 || Math.abs(deltaX) < Math.abs(deltaY) * 1.3) return
    event.preventDefault()
    chooseSurah(deltaX > 0 ? Math.min(114, surahNumber + 1) : Math.max(1, surahNumber - 1))
  }

  const chooseSearchMatch = (match: SearchMatch) => {
    requestedAyah.current = match.numberInSurah
    setBrowseMode('surah')
    setBrowseId(match.surah.number)
    setSurahNumber(match.surah.number)
    setSelectedAyah(match.numberInSurah)
    setSearchOpen(false)
    setSearchTerm('')
    setTafsir('')
  }

  const toggleSaved = (ayah: Ayah) => {
    const target = { surah: ayah.surah?.number ?? surahNumber, ayah: ayah.numberInSurah }
    const exists = savedAyahs.some((item) => item.surah === target.surah && item.ayah === target.ayah)
    setSavedAyahs((items) => exists ? items.filter((item) => item.surah !== target.surah || item.ayah !== target.ayah) : [...items, target])
    showToast(exists ? 'أُزيلت الآية من المحفوظات' : 'أُضيفت الآية إلى المحفوظات')
  }

  const stopPlayback = useCallback(() => {
    playbackRun.current += 1
    audioRef.current?.pause()
    audioRef.current = null
    setPreparingAudio(false)
    setPlaying(false)
    setActiveAudioAyah(null)
  }, [])

  const startTimedRangePlayback = useCallback((surah: number, fromAyah: number, toAyah: number, edition: string, items: Ayah[], repeats: number) => {
    stopPlayback()
    const run = ++playbackRun.current
    const audio = new Audio()
    audio.preload = 'metadata'
    audioRef.current = audio
    setPreparingAudio(true)
    setPlaying(false)
    setRepeatProgress(1)
    let segment: Awaited<ReturnType<typeof fetchAyahRangeSegment>> | null = null
    let metadataReady = false
    let started = false
    let repetition = 1
    const fail = (message: string) => {
      if (run !== playbackRun.current) return
      audio.pause()
      audio.onerror = null
      audio.onended = null
      audio.ontimeupdate = null
      setPreparingAudio(false)
      setPlaying(false)
      setActiveAudioAyah(null)
      audioRef.current = null
      showToast(message)
    }
    const finish = () => {
      audio.pause()
      audio.ontimeupdate = null
      audio.onended = null
      audioRef.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setActiveAudioAyah(null)
    }
    const startAtRange = () => {
      if (run !== playbackRun.current || !segment || !metadataReady || started) return
      started = true
      audio.currentTime = segment.startMs / 1000
      setActiveAudioAyah(items[0]?.number ?? null)
      void audio.play().catch((error: unknown) => {
        const name = error instanceof DOMException ? error.name : ''
        fail(name === 'NotAllowedError' ? 'المتصفح منع تشغيل الصوت؛ اضغط التلاوة مرة ثانية.' : 'تعذّر بدء ملف السورة.')
      })
    }
    audio.onloadedmetadata = () => { metadataReady = true; startAtRange() }
    audio.onplaying = () => { setPreparingAudio(false); setPlaying(true) }
    audio.onended = () => {
      if (run !== playbackRun.current) return
      finish()
    }
    audio.ontimeupdate = () => {
      if (run !== playbackRun.current || !segment) return
      const currentMs = audio.currentTime * 1000
      const active = segment.ayahs.find(([number, start, end]) => number >= fromAyah && number <= toAyah && currentMs >= start && currentMs < end)
      if (active) {
        const activeAyah = items.find((ayah) => ayah.numberInSurah === active[0])
        if (activeAyah) setActiveAudioAyah(activeAyah.number)
      }
      if (currentMs >= segment.endMs) {
        if (repetition < repeats) {
          repetition += 1
          setRepeatProgress(repetition)
          audio.currentTime = segment.startMs / 1000
          void audio.play().catch(() => fail('تعذّر تكرار المدى الصوتي.'))
        } else finish()
      }
    }
    audio.onerror = () => fail('ملف التلاوة غير متاح من ملفات الموقع.')
    const localAudioIncluded = hasBundledAudioForSurah(surah, edition)
    if (localAudioIncluded) {
      audio.src = surahAudioUrl(surah, edition)
      audio.load()
    }

    void getAccountSegment(surah, fromAyah, toAyah, edition).then(async (data) => {
      if (run !== playbackRun.current) return
      segment = data
      const cloudUrl = uid && !localAudioIncluded
        ? await import('./firebase').then(({ getAccountAudioUrl }) => getAccountAudioUrl(uid, surah, edition))
        : null
      const targetUrl = localAudioIncluded ? data.audioUrl : cloudUrl ?? data.audioUrl
      const absoluteTargetUrl = new URL(targetUrl, window.location.href).href
      if (audio.src !== absoluteTargetUrl) {
        audio.src = targetUrl
        audio.load()
      }
      if (run !== playbackRun.current) return
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) { metadataReady = true; startAtRange() }
    }).catch(() => {
      if (run !== playbackRun.current) return
      fail('تعذّر تحميل توقيت القراءة. تحقق من اتصال الموقع ثم أعد المحاولة.')
    })
  }, [getAccountSegment, showToast, stopPlayback, uid])

  const playRange = () => {
    const selected = ayahs.filter((ayah) => {
      const number = displayAyahNumber(ayah)
      return (ayah.surah?.number ?? surahNumber) === surahNumber && number >= rangeStart && number <= rangeEnd
    })
    if (!selected.length) {
      showToast('حدد مدى آيات موجوداً في المقطع الحالي أولاً')
      return
    }
    startTimedRangePlayback(surahNumber, rangeStart, rangeEnd, reciter, selected, repeatCount)
  }

  const playSingleAyah = (ayah: Ayah, edition = reciter) => {
    const targetSurah = ayah.surah?.number ?? surahNumber
    startTimedRangePlayback(targetSurah, ayah.numberInSurah, ayah.numberInSurah, edition, [ayah], 1)
  }

  const playFullSurah = () => {
    stopPlayback()
    const run = ++playbackRun.current
    const audio = new Audio()
    audio.preload = 'metadata'
    audioRef.current = audio
    setPreparingAudio(true)
    setActiveAudioAyah(null)
    setPlaying(false)
    audio.onplaying = () => { setPreparingAudio(false); setPlaying(true) }
    audio.onended = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      setPreparingAudio(false)
      setPlaying(false)
    }
    audio.onerror = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      setPreparingAudio(false)
      setPlaying(false)
      showToast('تعذّر فتح ملف صوت السورة.')
    }
    if (hasBundledAudioForSurah(surahNumber, reciter)) {
      audio.src = surahAudioUrl(surahNumber, reciter)
      audio.load()
      void audio.play().catch(() => {
        if (run !== playbackRun.current) return
        audioRef.current = null
        setPreparingAudio(false)
        setPlaying(false)
        showToast('المتصفح منع تشغيل الصوت. اضغط الاستماع مرة أخرى.')
      })
      return
    }
    if (isSiteHostedEdition(reciter) && !uid) {
      audioRef.current = null
      setPreparingAudio(false)
      showToast('تلاوة هذه السورة غير موجودة ضمن ملفات الموقع.')
      return
    }
    if (isSiteHostedEdition(reciter) && uid) {
      void import('./firebase').then(({ getAccountAudioUrl }) => getAccountAudioUrl(uid, surahNumber, reciter)).then((url) => {
        if (run !== playbackRun.current) return
        if (!url) throw new Error('audio-not-saved')
        audio.src = url
        audio.load()
        void audio.play().catch(() => {
          if (run !== playbackRun.current) return
          audioRef.current = null
          setPreparingAudio(false)
          setPlaying(false)
          showToast('المتصفح منع تشغيل الصوت. اضغط الاستماع مرة أخرى.')
        })
      }).catch(() => {
        if (run !== playbackRun.current) return
        audioRef.current = null
        setPreparingAudio(false)
        setPlaying(false)
        showToast('لا توجد نسخة محفوظة من صوت هذه السورة في حسابك بعد.')
      })
      return
    }
    void getAccountSegment(surahNumber, 1, maxAyah, reciter).then(async (track) => {
      if (run !== playbackRun.current) return
      const cloudUrl = uid
        ? await import('./firebase').then(({ getAccountAudioUrl }) => getAccountAudioUrl(uid, surahNumber, reciter))
        : null
      audio.src = hasBundledAudioForSurah(surahNumber, reciter) ? track.audioUrl : cloudUrl ?? track.audioUrl
      if (run !== playbackRun.current) return
      audio.load()
      void audio.play().catch(() => {
        if (run !== playbackRun.current) return
        audioRef.current = null
        setPreparingAudio(false)
        setPlaying(false)
        showToast('المتصفح منع تشغيل الصوت. اضغط الاستماع مرة أخرى.')
      })
    }).catch(() => {
      if (run !== playbackRun.current) return
      audio.onerror = null
      audioRef.current = null
      setPreparingAudio(false)
      setPlaying(false)
      showToast('تعذّر تحميل ملف التلاوة. تحقق من اتصال الموقع ثم أعد المحاولة.')
    })
  }

  const handleAyahClick = (ayah: Ayah) => {
    if (playing) stopPlayback()
    saveLastRead(ayah)
    setTafsir('')
    setListenPromptAyah(ayah)
    setReciterPickerAyah(null)
  }

  const cancelAyahLongPress = () => {
    if (ayahPressTimer.current !== null) window.clearTimeout(ayahPressTimer.current)
    ayahPressTimer.current = null
    ayahPressStart.current = null
  }

  const beginAyahLongPress = (ayah: Ayah, event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelAyahLongPress()
    ayahLongPressTriggered.current = false
    ayahPressMoved.current = false
    ayahPressStart.current = { ayah, x: event.clientX, y: event.clientY }
    ayahPressTimer.current = window.setTimeout(() => {
      if (ayahPressStart.current?.ayah.number !== ayah.number) return
      ayahPressTimer.current = null
      ayahPressStart.current = null
      ayahLongPressTriggered.current = true
      handleAyahClick(ayah)
    }, 600)
  }

  const moveAyahLongPress = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const start = ayahPressStart.current
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
      ayahPressMoved.current = true
      cancelAyahLongPress()
    }
  }

  const clickAyah = (ayah: Ayah) => {
    if (ayahLongPressTriggered.current) {
      ayahLongPressTriggered.current = false
      return
    }
    if (ayahPressMoved.current) {
      ayahPressMoved.current = false
      return
    }
    handleAyahClick(ayah)
  }

  const toggleFocusMode = () => {
    if (isFocusMode) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      setIsFocusMode(false)
      setFloatingVisible(true)
      setFocusKeyOpen(false)
      return
    }
    setPracticeDrawerOpen(false)
    setIsFocusMode(true)
    setFloatingVisible(true)
    setFocusKeyOpen(true)
    window.setTimeout(() => rootRef.current?.scrollTo({ top: 0 }), 20)
    if (document.documentElement.requestFullscreen) void document.documentElement.requestFullscreen().catch(() => undefined)
  }

  const onReaderScroll = () => {
    if (!isFocusMode) return
    const top = rootRef.current?.scrollTop ?? 0
    setFloatingVisible(top <= 4)
  }

  const toggleRuleGroup = (ids: string[]) => setEnabledRules((rules) => {
    const shouldEnable = ids.some((id) => rules[id] === false)
    return { ...rules, ...Object.fromEntries(ids.map((id) => [id, shouldEnable])) }
  })

  const revealWord = (key: string) => {
    setRevealedWords((items) => ({ ...items, [key]: true }))
    window.clearTimeout(revealTimers.current[key])
    revealTimers.current[key] = window.setTimeout(() => {
      setRevealedWords((items) => ({ ...items, [key]: false }))
    }, 1500)
  }

  const startListening = async (useOnline = false) => {
    if (listening) {
      speechRef.current?.stop?.()
      setListening(false)
      return
    }
    const speechWindow = window as Window & { SpeechRecognition?: any; webkitSpeechRecognition?: any }
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setSpeechError('التعرّف الصوتي غير متاح في هذا المتصفح. جرّب Chrome على سطح المكتب أو Android.')
      return
    }
    setSpeechError('')
    setTranscript('')
    setSpeechMarks({})
    setSpokenWords([])
    const targetAyahs = ayahs.filter((ayah) =>
      (ayah.surah?.number ?? surahNumber) === surahNumber &&
      displayAyahNumber(ayah) >= rangeStart && displayAyahNumber(ayah) <= rangeEnd,
    )
    if (!targetAyahs.length) {
      setSpeechError('نطاق الآيات المحدد غير موجود في الجزء المعروض. افتح السورة كاملة أو غيّر النطاق.')
      return
    }
    const recognition = new SpeechRecognition()
    const hasLocalControl = 'processLocally' in recognition
    if (!useOnline) {
      if (!hasLocalControl) {
        setSpeechRemoteAvailable(true)
        setSpeechError('متصفح Knox على الهاتف لا يوفّر التعرف العربي المحلي. يمكنك اختيار البديل عبر الإنترنت؛ عند اختياره قد يرسل مزوّد المتصفح صوتك للتعرّف، ولن يعمل إذا حجب Knox الخدمة.')
        return
      }
      if (typeof SpeechRecognition.available === 'function' && typeof SpeechRecognition.install === 'function') {
        try {
          let availability = await SpeechRecognition.available({ langs: ['ar-EG'], processLocally: true })
          if (availability === 'downloadable' || availability === 'downloading') {
            setSpeechError('جارٍ تنزيل حزمة التعرف العربية على هذا الجهاز لأول مرة…')
            const installed = await SpeechRecognition.install({ langs: ['ar-EG'], processLocally: true })
            if (!installed) throw new Error('arabic-pack-install-failed')
            availability = await SpeechRecognition.available({ langs: ['ar-EG'], processLocally: true })
          }
          if (availability !== 'available') throw new Error('arabic-pack-unavailable')
        } catch {
          setSpeechRemoteAvailable(true)
          setSpeechError('حزمة العربية المحلية غير مدعومة أو لم تُثبّت في هذا المتصفح. يمكنك اختيار البديل عبر الإنترنت؛ عند اختياره قد يرسل مزوّد المتصفح صوتك للتعرّف.')
          return
        }
      }
    }
    if (hasLocalControl) {
      recognition.processLocally = !useOnline
    }
    speechRef.current = recognition
    recognition.lang = 'ar-EG'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 3
    recognition.onresult = (event: any) => {
      let acceptedText = ''
      const value = Array.from(event.results as ArrayLike<ArrayLike<{ transcript: string }>>).map((result) => {
        const candidates = Array.from(result).map((alternative) => alternative.transcript)
        const scoreCandidate = (candidate: string) => {
          const compared = compareRecitation(targetAyahs, `${acceptedText} ${candidate}`)
          return compared.spokenWords.reduce((score, word) => score + (word.correct ? 2 : -1), 0)
        }
        let chosen = candidates[0] ?? ''
        let chosenScore = scoreCandidate(chosen)
        for (const candidate of candidates.slice(1)) {
          const candidateScore = scoreCandidate(candidate)
          if (candidateScore > chosenScore) { chosen = candidate; chosenScore = candidateScore }
        }
        acceptedText = `${acceptedText} ${chosen}`.trim()
        return chosen
      }).join(' ')
      setTranscript(value)
      const comparison = compareRecitation(targetAyahs, value)
      setSpeechMarks(comparison.marks)
      setSpokenWords(comparison.spokenWords)
    }
    recognition.onerror = (event: { error?: string }) => {
      const messages: Record<string, string> = {
        'not-allowed': 'اسمح للمتصفح بالوصول إلى الميكروفون، أو تحقق من سياسة Knox على الجهاز.',
        'service-not-allowed': 'تعذر تشغيل خدمة التعرف. تحقق من حزمة العربية أو من اتصال الشبكة وسياسة Knox.',
        'language-not-supported': 'هذه النسخة من المتصفح لا تدعم التعرف العربي المحلي. جرّب البديل عبر الإنترنت إن كانت الشبكة تسمح.',
        network: 'خدمة التعرف عبر الإنترنت محجوبة أو غير متصلة؛ استخدم التعرف المحلي إن كان متاحاً.',
        'audio-capture': 'لم يتم العثور على ميكروفون متاح لهذا المتصفح.',
        'no-speech': 'لم يلتقط المتصفح صوتاً. قرّب الجهاز وتحدث بوضوح ثم حاول مجدداً.',
      }
      setSpeechError(messages[event.error ?? ''] ?? 'توقف التعرف الصوتي. تحقق من الميكروفون وحاول مرة أخرى.')
      if (['service-not-allowed', 'language-not-supported', 'network'].includes(event.error ?? '')) setSpeechRemoteAvailable(true)
      setListening(false)
    }
    recognition.onend = () => setListening(false)
    try { recognition.start(); setListening(true); setSpeechError(useOnline ? 'التعرف عبر الإنترنت مفعّل لهذا التسميع.' : '') } catch { setSpeechError('تعذّر تشغيل الميكروفون. حاول مرة أخرى.') }
  }

  const changePracticeRange = (start: number, end: number) => {
    const nextStart = Math.max(1, Math.min(start, maxAyah))
    const nextEnd = Math.max(nextStart, Math.min(end, maxAyah))
    if (listening) {
      speechRef.current?.stop?.()
      setListening(false)
    }
    setRangeStart(nextStart)
    setRangeEnd(nextEnd)
    setTranscript('')
    setSpeechMarks({})
    setSpokenWords([])
    setSpeechError('')
  }

  const changePage = (value: number) => {
    const page = Math.min(604, Math.max(1, value || 1))
    setPageInput(String(page))
    setBrowseMode('page')
    setBrowseId(page)
    setTafsir('')
  }

  const changeJuz = (value: number) => {
    const juz = Math.min(30, Math.max(1, value || 1))
    setJuzInput(String(juz))
    setBrowseMode('juz')
    setBrowseId(juz)
    setTafsir('')
  }

  const isSaved = (ayah: Ayah) => savedAyahs.some((item) => item.surah === (ayah.surah?.number ?? surahNumber) && item.ayah === ayah.numberInSurah)
  const firstDisplayedAyah = ayahs[0]?.numberInSurah ?? 1
  const lastDisplayedAyah = ayahs[ayahs.length - 1]?.numberInSurah ?? maxAyah
  const handlePrevious = () => {
    if (browseMode === 'surah') chooseSurah(Math.max(1, surahNumber - 1))
    else if (browseMode === 'juz') changeJuz(browseId - 1)
    else changePage(browseId - 1)
  }
  const handleNext = () => {
    if (browseMode === 'surah') chooseSurah(Math.min(114, surahNumber + 1))
    else if (browseMode === 'juz') changeJuz(browseId + 1)
    else changePage(browseId + 1)
  }

  return (
    <div ref={rootRef} className={`app-shell ${isFocusMode ? 'focus-mode' : ''} ${isFocusMode && focusKeyOpen ? 'focus-keybar-open' : ''}`} onScroll={onReaderScroll}>
      {!isFocusMode && <>
        <header className="topbar">
          <div className="brand-lockup">
            <div className="brand-mark"><span>و</span></div>
            <div className="brand-name"><strong>وِرد</strong><small>مصحفٌ بصوتٍ ولون</small></div>
          </div>
          <nav className="main-nav" aria-label="التنقل الرئيسي">
            <button className="nav-item active"><BookOpen size={16} /> المصحف</button>
            <button className="nav-item" onClick={() => { setViewMode('memorize'); setPracticeDrawerOpen(true) }}><Layers3 size={16} /> الحفظ والتسميع</button>
            <button className="nav-item" onClick={() => document.getElementById('progress-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><Heart size={16} /> إنجازي</button>
          </nav>
          <div className="top-actions">
            <div className="search-wrap">
              <label className="search-field">
                {searchBusy ? <LoaderCircle size={17} className="spin" /> : <Search size={17} />}
                <input ref={searchInputRef} value={searchTerm} onFocus={() => setSearchOpen(true)} onChange={(event) => setSearchTerm(event.target.value)} placeholder="ابحث في القرآن" aria-label="ابحث في آيات القرآن" />
                <kbd>⌘ K</kbd>
              </label>
              {searchOpen && (searchResults.length > 0 || searchError || searchTerm.length > 1) && <div className="search-results">
                <div className="search-results-heading">{searchError || (searchResults.length ? `نتائج البحث · ${arabicNumber(searchResults.length)}` : searchBusy ? 'جارٍ البحث…' : 'لا توجد نتائج بعد')}</div>
                {searchResults.slice(0, 8).map((match) => <button key={match.number} onClick={() => chooseSearchMatch(match)} className="search-result-item">
                  <span className="search-result-ayah">{match.text}</span>
                  <small>{match.surah.name} · الآية {arabicNumber(match.numberInSurah)}</small>
                </button>)}
                <button className="search-close" onClick={() => setSearchOpen(false)}>إغلاق</button>
              </div>}
            </div>
            <button className="icon-button theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'تفعيل الوضع الداكن' : 'تفعيل الوضع الفاتح'}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
            <PwaInstallButton />
            <button className="icon-button" onClick={toggleFocusMode} aria-label="وضع القراءة المركزة"><Maximize2 size={17} /></button>
            {uid ? <>
              <div className={`account-sync ${cloudSyncState}`} title={cloudSyncState === 'saved' ? 'الحفظ متزامن مع حسابك' : cloudSyncState === 'syncing' ? 'جارٍ مزامنة الحفظ' : 'الحفظ على الجهاز؛ تعذرت المزامنة مؤقتًا'}>{cloudSyncState === 'offline' ? <CloudOff size={14} /> : <Cloud size={14} />}</div>
              <button className="icon-button account-signout" onClick={onSignOut} title={`تسجيل الخروج من ${userLabel}`} aria-label="تسجيل الخروج"><LogOut size={16} /><span>{userLabel}</span></button>
            </> : <button className="account-signin button-primary" onClick={onSignIn} title="تسجيل الدخول لمزامنة تقدمك وحفظ الصوت"><UserRound size={16} /><span>مزامنة حسابي</span></button>}
          </div>
        </header>
        <div className="breadcrumb-bar">
          <div className="breadcrumbs"><span>الرئيسية</span><ChevronLeft size={14} /><span className="breadcrumb-current">المصحف المجوّد</span></div>
          <div className="daily-verse"><span className="live-dot" /> وِردك اليومي يبدأ بخطوة</div>
        </div>
        <section className="welcome-hero" aria-label="مرحبًا بك في وِرد">
          <div className="welcome-copy">
            <span className="hero-kicker"><BookOpen size={14} /> قراءة مفتوحة للجميع</span>
            <h1>وِردٌ من القرآن، يرافق يومك</h1>
            <p>اقرأ على مهل، وتابع آخر موضع لك. دخولك اختياري للمزامنة وحفظ التلاوات في حسابك.</p>
            <button className="hero-cta" onClick={() => document.querySelector('.mushaf-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>ابدأ القراءة <ArrowDown size={15} /></button>
          </div>
          <div className="hero-ornament" aria-hidden="true">
            <span className="hero-rosette">۞</span>
            <strong>وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا</strong>
            <small>القراءة بهدوء.. آيةً آية</small>
          </div>
        </section>
      </>}

      {isFocusMode && <div className={`floating-reader-bar ${floatingVisible ? 'visible' : ''}`}>
        <div className="floating-controls">
          <button className="floating-exit" onClick={toggleFocusMode} aria-label="خروج من وضع ملء الشاشة" title="خروج من وضع ملء الشاشة"><Minimize2 size={17} /></button>
          <span className="floating-divider" />
          <button onClick={() => setFontScale((value) => Math.max(0.65, Number((value - 0.1).toFixed(2))))} aria-label="تصغير الخط" title="تصغير الخط"><Minus size={16} /></button>
          <button onClick={() => setFontScale((value) => Math.min(2, Number((value + 0.1).toFixed(2))))} aria-label="تكبير الخط" title="تكبير الخط"><Plus size={16} /></button>
        </div>
      </div>}

      <main className="main-layout">
        {!isFocusMode && <aside className="side-column">
          <section className="card progress-card" id="progress-card">
      <div className="progress-topline"><div><span className="eyebrow">رحلتك مع القرآن</span><h2>كل آية، أثرٌ طيب</h2></div><div className="progress-emblem"><BookOpen size={18} /></div></div>
            <div className="progress-numbers"><strong>{arabicNumber(savedCount)}</strong><span>آية محفوظة</span><small>{completion}%</small></div>
            <div className="progress-track"><span style={{ width: `${completion}%` }} /></div>
            <div className="progress-foot"><span>من أصل ٦٬٢٣٦ آية</span><span>{savedCount ? 'أحسنت، واصل' : 'ابدأ بحفظ آية اليوم'}</span></div>
            <div className="today-goal"><div className="goal-icon"><Heart size={15} /></div><span>{currentSurahSaved ? `حفظت ${arabicNumber(currentSurahSaved)} آيات من ${currentSurah?.name}` : 'احفظ آية لتبدأ سجلّك'}</span><ArrowLeft size={14} /></div>
          </section>

          <section className="card navigation-card">
            <div className="card-heading"><div><span className="eyebrow">تنقّل بسهولة</span><h2>فهرس المصحف</h2></div><ListFilter size={17} className="muted-icon" /></div>
            <label className="field-label" htmlFor="surah-select">السورة</label>
            <div className="select-wrap surah-select-wrap"><select id="surah-select" value={browseMode === 'surah' ? browseId : surahNumber} onChange={(event) => chooseSurah(Number(event.target.value))}>{surahs.map((surah) => <option value={surah.number} key={surah.number}>{arabicNumber(surah.number)} · {surah.name}</option>)}</select><ChevronDown size={15} /></div>
            <div className="nav-shortcuts">
              <label className={`shortcut-field ${browseMode === 'page' ? 'shortcut-active' : ''}`}><span>الصفحة</span><div><input aria-label="رقم الصفحة" type="number" min={1} max={604} value={pageInput} onChange={(event) => setPageInput(event.target.value)} onBlur={() => changePage(Number(pageInput))} onKeyDown={(event) => { if (event.key === 'Enter') changePage(Number(pageInput)) }} /><button aria-label="انتقل إلى الصفحة" onClick={() => changePage(Number(pageInput))}><ArrowLeft size={14} /></button></div></label>
              <label className={`shortcut-field ${browseMode === 'juz' ? 'shortcut-active' : ''}`}><span>الجزء</span><div><input aria-label="رقم الجزء" type="number" min={1} max={30} value={juzInput} onChange={(event) => setJuzInput(event.target.value)} onBlur={() => changeJuz(Number(juzInput))} onKeyDown={(event) => { if (event.key === 'Enter') changeJuz(Number(juzInput)) }} /><button aria-label="انتقل إلى الجزء" onClick={() => changeJuz(Number(juzInput))}><ArrowLeft size={14} /></button></div></label>
            </div>
            <div className="surah-summary"><div className="surah-summary-icon">۞</div><div><strong>{currentSurah?.name}</strong><span>{currentSurah?.revelationType === 'Medinan' ? 'مدنية' : 'مكية'} · {arabicNumber(maxAyah)} آية</span></div><button title="السورة السابقة" onClick={() => chooseSurah(Math.max(1, surahNumber - 1))}><ChevronRight size={15} /></button><button title="السورة التالية" onClick={() => chooseSurah(Math.min(114, surahNumber + 1))}><ChevronLeft size={15} /></button></div>
          </section>

          <div className="aside-footer"><span>﴿</span> اللهم اجعل القرآن ربيع قلوبنا <span>﴾</span></div>
        </aside>}

        <section className="reader-column">
          <div className="reader-toolbar">
            <div className="reader-location"><span className="location-mark">۞</span><span>{browseMode === 'surah' ? 'سورة' : browseMode === 'page' ? 'صفحة' : 'الجزء'} {browseMode === 'surah' ? currentSurah?.name : arabicNumber(browseId)}</span><span className="location-dot">·</span><span>{browseMode === 'surah' ? (currentSurah?.revelationType === 'Medinan' ? 'مدنية' : 'مكية') : `سورة ${currentSurah?.name}`}</span></div>
            <div className="toolbar-actions">
              <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} className="toolbar-icon theme-shortcut" aria-label="تبديل المظهر">{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
              <button onClick={toggleFocusMode} className="toolbar-icon focus-shortcut"><Expand size={15} /><span>تركيز</span></button>
            </div>
          </div>

          {loadError && <div className="load-error"><CircleHelp size={16} /><span>{loadError}</span><button onClick={() => { setRetryKey((value) => value + 1) }}>حاول مجدداً</button></div>}

          <div className="mushaf-card" style={{ '--font-scale': fontScale } as CSSProperties}>
            <div className="ornament ornament-top">۞</div>
            <div className="surah-title-area">
              <div className="surah-number-seal"><span>{arabicNumber(surahNumber)}</span></div>
              <div className="surah-heading"><span className="eyebrow">بِسْمِ اللَّهِ نَقْرَأُ</span><h1>{currentSurah?.name}</h1><p>{currentSurah?.revelationType === 'Medinan' ? 'مدنية' : 'مكية'} <span>•</span> {arabicNumber(maxAyah)} آية</p></div>
              <div className="surah-stat"><span>الجزء</span><strong>{arabicNumber(ayahs.find((ayah) => ayah.numberInSurah === selectedAyah)?.juz ?? 1)}</strong></div>
            </div>
            {surahNumber !== 1 && surahNumber !== 9 && browseMode === 'surah' && <div className="basmala">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>}
            <div className="mushaf-divider"><span>✧</span></div>
            <div
              className={`ayahs-area ${viewMode === 'selftest' ? 'selftest-view' : ''}`}
              onTouchStart={onAyahTouchStart}
              onTouchEnd={onAyahTouchEnd}
              onTouchCancel={() => { touchStartPoint.current = null; cancelAyahLongPress() }}
            >
              {loading && <div className="loading-state"><LoaderCircle className="spin" size={24} /><span>نهيّئ موضع القراءة…</span></div>}
              {!loading && ayahs.length === 0 && <div className="empty-state"><BookOpen size={26} /><p>لم تظهر آيات في هذا الموضع.</p></div>}
              {!loading && <div className="quran-flow">
              {ayahs.map((ayah, index) => {
                const actualSurah = ayah.surah?.number ?? surahNumber
                const isCurrent = selectedAyah === displayAyahNumber(ayah) && actualSurah === surahNumber
                const inPracticeRange = viewMode === 'memorize' && displayAyahNumber(ayah) >= rangeStart && displayAyahNumber(ayah) <= rangeEnd
                const previouslyDisplayed = index > 0 && (ayahs[index - 1].surah?.number ?? surahNumber) !== actualSurah
                return <Fragment key={ayah.number}>
                  {browseMode !== 'surah' && (index === 0 || previouslyDisplayed) && <span className="inline-surah-title">سورة {ayah.surah?.name ?? currentSurah?.name}</span>}
                  {listenPromptAyah?.number === ayah.number && <div className="ayah-listen-card" role="group" aria-label="خيارات الاستماع للآية" aria-live="polite">
                    <div className="ayah-listen-copy"><Headphones size={17} /><span><strong>سماع الآية {arabicNumber(displayAyahNumber(listenPromptAyah))}؟</strong><small>سورة {listenPromptAyah.surah?.name ?? currentSurah?.name}</small></span></div>
                    <div className="ayah-listen-actions">
                      <button className="listen-dismiss" onClick={() => setListenPromptAyah(null)}>لا شكرًا</button>
                      <button className="button-primary" onClick={() => { setReciterPickerAyah(listenPromptAyah); setListenPromptAyah(null) }}>سماع الآية</button>
                    </div>
                  </div>}
                  {reciterPickerAyah?.number === ayah.number && <section className="reciter-picker-card" role="dialog" aria-label="اختيار قارئ الآية">
                    <div className="reciter-picker-heading"><span><span className="eyebrow">الآية {arabicNumber(displayAyahNumber(reciterPickerAyah))}</span><strong>اختر القارئ</strong></span><button onClick={() => setReciterPickerAyah(null)} aria-label="إغلاق قائمة القراء"><X size={16} /></button></div>
                    <div className="reciter-options">
                      {reciters.map((item) => <button key={item.value} className={reciter === item.value ? 'selected' : ''} onClick={() => {
                        setReciter(item.value)
                        setReciterPickerAyah(null)
                        playSingleAyah(reciterPickerAyah, item.value)
                      }}><Headphones size={15} /><span>{item.label}</span>{reciter === item.value && <Check size={14} />}</button>)}
                    </div>
                  </section>}
                  <span
                    className={`ayah-run ${isCurrent ? 'ayah-selected' : ''} ${inPracticeRange ? 'ayah-in-range' : ''} ${activeAudioAyah === ayah.number ? 'ayah-playing' : ''}`}
                    data-ayah-global={ayah.number}
                    onPointerDown={(event) => beginAyahLongPress(ayah, event)}
                    onPointerMove={moveAyahLongPress}
                    onPointerUp={cancelAyahLongPress}
                    onPointerCancel={cancelAyahLongPress}
                    onPointerLeave={cancelAyahLongPress}
                    onClick={() => clickAyah(ayah)}
                    onContextMenu={(event) => event.preventDefault()}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleAyahClick(ayah) } }}
                    role="button"
                    tabIndex={0}
                    aria-label={`الآية ${displayAyahNumber(ayah)} · اضغط لاختيار الاستماع، أو اضغط مطولًا`}
                  >
                    <span className="quran-text"><AyahText text={ayah.text} ayahKey={String(ayah.number)} colorRules={enabledRules} masked={viewMode === 'selftest' ? maskMode : undefined} revealed={revealedWords} correctWordIndexes={speechMarks[ayah.number]?.correct} wrongWordIndexes={speechMarks[ayah.number]?.wrong} onReveal={revealWord} /></span>
                    <span className="ayah-end" aria-label={`الآية ${displayAyahNumber(ayah)}`}><span>{arabicNumber(displayAyahNumber(ayah))}</span></span>
                  </span>{' '}
                </Fragment>
              })}
              </div>}
              {!loading && viewMode === 'selftest' && (correctSpeechCount > 0 || wrongSpeechCount > 0) && <div className={`recognition-feedback ${wrongSpeechCount ? 'recognition-has-errors' : ''}`}><Check size={13} /> {arabicNumber(correctSpeechCount)} صحيحة · {arabicNumber(wrongSpeechCount)} تحتاج مراجعة</div>}
            </div>
            {!loading && ayahs.length > 0 && <div className="ayah-controls">
              <div className="selected-ayah-label"><span>موضع القراءة</span><strong>سورة {currentSurah?.name} · الآية {arabicNumber(selectedAyah)}</strong></div>
              <div className="selected-ayah-actions">
                <button onClick={() => { const selected = ayahs.find((ayah) => ayah.numberInSurah === selectedAyah && (ayah.surah?.number ?? surahNumber) === surahNumber); if (selected) playSingleAyah(selected) }}><Headphones size={15} /><span>استمع</span></button>
                <button className={ayahs.find((ayah) => ayah.numberInSurah === selectedAyah && (ayah.surah?.number ?? surahNumber) === surahNumber && isSaved(ayah)) ? 'saved' : ''} onClick={() => { const selected = ayahs.find((ayah) => ayah.numberInSurah === selectedAyah && (ayah.surah?.number ?? surahNumber) === surahNumber); if (selected) toggleSaved(selected) }}><Bookmark size={15} /><span>احفظ الآية</span></button>
                <button onClick={() => { const selected = ayahs.find((ayah) => ayah.numberInSurah === selectedAyah && (ayah.surah?.number ?? surahNumber) === surahNumber); if (selected) void openAyah(selected) }}><CircleHelp size={15} /><span>التفسير</span></button>
              </div>
            </div>}
            {tafsir && <section className="tafsir-card" aria-live="polite"><div className="tafsir-top"><div className="tafsir-label"><span className="tafsir-icon">ت</span><div><span className="eyebrow">تدبّر الآية {arabicNumber(selectedAyah)}</span><h3>التفسير الميسّر</h3></div></div><button className="close-tafsir" onClick={() => setTafsir('')} aria-label="إغلاق التفسير"><X size={17} /></button></div>{tafsirLoading ? <div className="tafsir-loading"><LoaderCircle size={16} className="spin" /> جارٍ تحميل التفسير…</div> : <p>{tafsir}</p>}<small>المصدر: التفسير الميسّر · AlQuran Cloud</small></section>}
            <div className="ornament ornament-bottom">۞</div>
          </div>

          <div className="reader-pagination">
            <button onClick={handlePrevious} disabled={browseMode === 'surah' ? surahNumber === 1 : browseId === 1}><ArrowRight size={15} /><span>السابق</span></button>
            <div className="page-indicator"><span>{browseMode === 'page' ? 'الصفحة' : 'الآيات'}</span><strong>{browseMode === 'page' ? arabicNumber(browseId) : `${arabicNumber(firstDisplayedAyah)} — ${arabicNumber(lastDisplayedAyah)}`}</strong></div>
            <button onClick={handleNext} disabled={browseMode === 'surah' ? surahNumber === 114 : browseMode === 'page' ? browseId === 604 : browseId === 30}><span>التالي</span><ArrowLeft size={15} /></button>
          </div>
          {!isFocusMode && <div className="reader-tip"><Clock3 size={14} /><span>آخر موضع قراءة يُحفظ تلقائياً على هذا الجهاز</span><span className="tip-separator">·</span><span>تصفّح هادئ، على وتيرتك</span></div>}
        </section>
      </main>

      {practiceDrawerOpen && <button className="practice-drawer-backdrop" onClick={() => setPracticeDrawerOpen(false)} aria-label="إغلاق لوحة الحفظ والتسميع" />}
      <aside className={`practice-drawer ${practiceDrawerOpen ? 'is-open' : ''}`} aria-label="لوحة القراءة والحفظ والتسميع">
        <button
          className="practice-drawer-toggle"
          onClick={() => setPracticeDrawerOpen((open) => !open)}
          aria-label={practiceDrawerOpen ? 'إخفاء لوحة القراءة والحفظ والتسميع' : 'إظهار لوحة القراءة والحفظ والتسميع'}
          aria-expanded={practiceDrawerOpen}
          aria-controls="practice-drawer-content"
          title={practiceDrawerOpen ? 'إخفاء اللوحة' : 'إظهار أوضاع القراءة والحفظ والتسميع'}
        >
          {practiceDrawerOpen ? <X size={17} /> : <Layers3 size={19} />}
          <span className="sr-only">الحفظ والتسميع</span>
        </button>
        <div id="practice-drawer-content" className="practice-drawer-content" aria-hidden={!practiceDrawerOpen}>
          {practiceDrawerOpen && <MemorizationPanel
            mode={viewMode} onMode={setViewMode} start={rangeStart} end={rangeEnd} max={maxAyah}
            onRange={changePracticeRange}
            repeat={repeatCount} onRepeat={setRepeatCount} reciter={reciter} onReciter={setReciter}
            playing={playing} preparing={preparingAudio} siteAudioIncluded={hasSiteHostedAudio()}
            audioSurahName={currentSurah?.name ?? ''} audioAvailable={hasBundledAudioForSurah(surahNumber, reciter)}
            signedIn={Boolean(uid)} audioCloudState={audioCloudState} onSaveAudio={() => void saveCurrentAudioToAccount()} onSignIn={onSignIn}
            onPlay={playRange} onPlaySurah={playFullSurah} onStop={stopPlayback} mask={maskMode} onMask={setMaskMode}
            listening={listening} onListen={() => void startListening()} onListenOnline={() => void startListening(true)} transcript={transcript} spokenWords={spokenWords} speechError={speechError} speechRemoteAvailable={speechRemoteAvailable}
          />}
        </div>
      </aside>

      {!isFocusMode && <footer className="app-footer"><span>وِرد</span><span>﴿ وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا ﴾</span><button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>إلى الأعلى <ArrowDown size={13} /></button></footer>}

      {(!isFocusMode || focusKeyOpen) && <TajweedBar active={enabledRules} onToggleGroup={toggleRuleGroup} onSelect={setSelectedRule} />}

      {isFocusMode && <>
        <button
          className={`floating-key-button ${focusKeyOpen ? 'is-open' : ''}`}
          onClick={() => setFocusKeyOpen((open) => !open)}
          aria-label={focusKeyOpen ? 'إخفاء مفتاح الألوان' : 'إظهار مفتاح الألوان'}
          aria-expanded={focusKeyOpen}
          aria-controls="tajweed-bar"
          title={focusKeyOpen ? 'إخفاء مفتاح الألوان' : 'إظهار مفتاح الألوان'}
        ><Palette size={16} /><span className="sr-only">مفتاح الألوان</span></button>
      </>}

      {selectedRule && <div className="modal-backdrop" role="presentation" onClick={() => setSelectedRule(null)}><section className="rule-modal" role="dialog" aria-modal="true" aria-labelledby="rule-title" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setSelectedRule(null)} aria-label="إغلاق"><X size={18} /></button>
        <span className="rule-modal-dot" style={{ background: selectedRule.color }} />
        <span className="eyebrow">حكم من أحكام التجويد</span><h2 id="rule-title">{selectedRule.title}</h2><p>{selectedRule.description}</p>
        <div className="rule-example"><small>مثال</small><strong>{selectedRule.example}</strong></div>
        {!selectedRule.supported && <div className="unsupported-note">للتعلّم فقط: مصدر التلوين الحالي لا يضع علامة مستقلة لهذا الحكم.</div>}
        {selectedRule.supported && <button className="button-primary full-width" onClick={() => {
          const ruleIds = selectedRule.codes.length ? selectedRule.codes : [selectedRule.id]
          const shouldEnable = ruleIds.some((id) => enabledRules[id] === false)
          setEnabledRules((rules) => ({ ...rules, ...Object.fromEntries(ruleIds.map((id) => [id, shouldEnable])) }))
          setSelectedRule(null)
        }}>{selectedRule.codes.every((id) => enabledRules[id] !== false) ? 'أخفِ هذا اللون أثناء القراءة' : 'أظهر هذا اللون أثناء القراءة'}</button>}
      </section></div>}

      {toast && <div className="toast-message"><Check size={16} /> {toast}</div>}
      <div className="sr-only" aria-live="polite">{playing ? `الآية ${activeAudioAyah}، التكرار ${repeatProgress}` : ''}</div>
    </div>
  )
}
