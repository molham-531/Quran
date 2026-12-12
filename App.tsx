import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clock3, Expand, Headphones, Heart, Layers3, ListFilter, LoaderCircle, Maximize2,
  Moon, Palette, Search, Sun, X,
} from 'lucide-react'
import { ayahAudioUrl, fetchJuzAyahs, fetchPageAyahs, fetchSurahAyahs, fetchSurahs, fetchTafsir, searchQuran, surahAudioUrl } from './api'
import type { Ayah, BrowseMode, SurahMeta, TajweedRule, ViewMode } from './types'
import { fallbackSurahs, sampleAyahs, tajweedRules } from './data'
import { normalizeArabic } from './tajweed'
import AyahText from './AyahText'
import TajweedBar from './TajweedBar'
import MemorizationPanel, { reciters } from './MemorizationPanel'
import PwaInstallButton from './PwaInstallButton'

type SearchMatch = Ayah & { surah: SurahMeta }
type SavedAyah = { surah: number; ayah: number }
type SavedState = { ayahs: SavedAyah[]; lastRead?: { browseMode: BrowseMode; browseId: number; surah: number; ayah: number } }
type CachedContent = { browseMode: BrowseMode; browseId: number; ayahs: Ayah[] }

function readStorage<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? { ...fallback, ...JSON.parse(value) } : fallback
  } catch { return fallback }
}

function arabicNumber(value: number) {
  return new Intl.NumberFormat('ar-EG').format(value)
}

function toSurahMeta(apiSurah: SurahMeta[]): SurahMeta[] {
  return apiSurah.map((surah) => ({ ...surah, name: surah.name.replace(/^سُورَةُ\s*/u, '') }))
}

function trimAudioSilence(buffer: AudioBuffer) {
  const threshold = 0.003
  const padding = Math.round(buffer.sampleRate * 0.012)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel))
  const peakAt = (sample: number) => {
    let peak = 0
    for (const channel of channels) {
      peak = Math.max(peak, Math.abs(channel[sample]))
    }
    return peak
  }
  let first = 0
  while (first < buffer.length && peakAt(first) < threshold) first += 1
  if (first === buffer.length) return { offset: 0, duration: buffer.duration }
  let last = buffer.length - 1
  while (last > first && peakAt(last) < threshold) last -= 1
  first = Math.max(0, first - padding)
  last = Math.min(buffer.length - 1, last + padding)
  return { offset: first / buffer.sampleRate, duration: (last - first + 1) / buffer.sampleRate }
}

export default function App() {
  const savedInitial = useMemo(() => readStorage<SavedState>('ward:progress', { ayahs: [] }), [])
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
  const [listenPromptAyah, setListenPromptAyah] = useState<Ayah | null>(null)
  const [reciterPickerAyah, setReciterPickerAyah] = useState<Ayah | null>(null)
  const [activeAudioAyah, setActiveAudioAyah] = useState<number | null>(null)
  const [repeatProgress, setRepeatProgress] = useState(0)
  const [maskMode, setMaskMode] = useState<'all' | 'first' | 'random'>('all')
  const [revealedWords, setRevealedWords] = useState<Record<string, boolean>>({})
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [speechError, setSpeechError] = useState('')
  const [correctWords, setCorrectWords] = useState<string[]>([])
  const [toast, setToast] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const audioSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const audioTimersRef = useRef<number[]>([])
  const playbackRun = useRef(0)
  const speechRef = useRef<any>(null)
  const revealTimers = useRef<Record<string, number>>({})
  const searchTimer = useRef<number | undefined>(undefined)
  const requestedAyah = useRef<number | null>(lastRead?.ayah ?? null)
  const restorePosition = useRef(Boolean(lastRead))
  const searchInputRef = useRef<HTMLInputElement>(null)
  const touchStartPoint = useRef<{ x: number; y: number } | null>(null)
  const lastHorizontalSwipeAt = useRef(0)

  const currentSurah = surahs.find((surah) => surah.number === surahNumber) ?? fallbackSurahs[surahNumber - 1]
  const maxAyah = currentSurah?.numberOfAyahs ?? 7
  const displayAyahNumber = (ayah: Ayah) => ayah.numberInSurah || 1
  const savedCount = savedAyahs.length
  const completion = Math.min(100, Math.round((savedCount / 6236) * 100))
  const currentSurahSaved = savedAyahs.filter((ayah) => ayah.surah === surahNumber).length

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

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
    localStorage.setItem('ward:progress', JSON.stringify(saved))
  }, [savedAyahs, browseMode, browseId, surahNumber, selectedAyah])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (event.clientY < 76) setFloatingVisible(true)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isFocusMode && !document.fullscreenElement) setIsFocusMode(false)
    }
    window.addEventListener('pointermove', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [isFocusMode])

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
      localStorage.setItem('ward:progress', JSON.stringify({
        ayahs: savedAyahs,
        lastRead: { browseMode, browseId, surah, ayah: localNumber },
      } satisfies SavedState))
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
    audioSourcesRef.current.forEach((source) => { try { source.stop() } catch { /* Already ended. */ } })
    audioTimersRef.current.forEach(window.clearTimeout)
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') void audioContextRef.current.close()
    speechRef.current?.stop?.()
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
    localStorage.setItem('ward:progress', JSON.stringify({
      ayahs: savedAyahs,
      lastRead: { browseMode, browseId, surah, ayah: ayah.numberInSurah },
    } satisfies SavedState))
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
    lastHorizontalSwipeAt.current = Date.now()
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
    audioSourcesRef.current.forEach((source) => {
      source.onended = null
      try { source.stop() } catch { /* A source may already have ended. */ }
      source.disconnect()
    })
    audioSourcesRef.current = []
    audioTimersRef.current.forEach(window.clearTimeout)
    audioTimersRef.current = []
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
    setPreparingAudio(false)
    setPlaying(false)
    setActiveAudioAyah(null)
  }, [])

  const startPlayback = useCallback((items: Ayah[], repeats: number, edition: string) => {
    if (!items.length) return
    stopPlayback()
    const run = ++playbackRun.current
    setPreparingAudio(false)
    setPlaying(true)
    const play = (index: number, repetition: number) => {
      if (run !== playbackRun.current) return
      if (index >= items.length) {
        audioRef.current = null
        setPlaying(false)
        setActiveAudioAyah(null)
        return
      }
      const current = items[index]
      setActiveAudioAyah(current.number)
      setRepeatProgress(repetition)
      const audio = new Audio(ayahAudioUrl(current.number, edition))
      audioRef.current = audio
      audio.onended = () => {
        if (run !== playbackRun.current) return
        if (repetition < repeats) play(index, repetition + 1)
        else play(index + 1, 1)
      }
      audio.onerror = () => {
        if (run !== playbackRun.current) return
        setPlaying(false)
        setActiveAudioAyah(null)
        audioRef.current = null
        showToast('تعذّر تشغيل التلاوة الصوتية. تحقق من اتصالك بالإنترنت.')
      }
      void audio.play().catch(() => {
        if (run === playbackRun.current) {
          setPlaying(false)
          audioRef.current = null
          setActiveAudioAyah(null)
          showToast('تعذّر بدء التلاوة؛ قد يمنع المتصفح تشغيل الصوت.')
        }
      })
    }
    play(0, 1)
  }, [showToast, stopPlayback])

  const startContinuousPlayback = useCallback((items: Ayah[], repeats: number, edition: string) => {
    if (!items.length) return
    const AudioContextConstructor = window.AudioContext
    if (!AudioContextConstructor) {
      showToast('التشغيل المتصل غير مدعوم في هذا المتصفح. حدّث المتصفح ثم حاول مجدداً.')
      return
    }

    stopPlayback()
    const run = ++playbackRun.current
    const context = new AudioContextConstructor()
    audioContextRef.current = context
    setPreparingAudio(true)
    setRepeatProgress(1)

    void (async () => {
      try {
        // Resume immediately during the button gesture so mobile browsers allow playback.
        await context.resume()
        const uniqueItems = [...new Map(items.map((ayah) => [ayah.number, ayah])).values()]
        const buffers = new Map<number, AudioBuffer>()
        let nextItem = 0
        const workers = Array.from({ length: Math.min(4, uniqueItems.length) }, async () => {
          while (run === playbackRun.current) {
            const index = nextItem++
            if (index >= uniqueItems.length) return
            const ayah = uniqueItems[index]
            const response = await fetch(ayahAudioUrl(ayah.number, edition), { cache: 'force-cache' })
            if (!response.ok) throw new Error(`audio ${response.status}`)
            const encoded = await response.arrayBuffer()
            const decoded = await context.decodeAudioData(encoded)
            buffers.set(ayah.number, decoded)
          }
        })
        await Promise.all(workers)
        if (run !== playbackRun.current) return

        const sequence = Array.from({ length: repeats }, (_, repetition) =>
          items.map((ayah) => ({ ayah, repetition: repetition + 1 })),
        ).flat()
        let startAt = context.currentTime + 0.12
        setPreparingAudio(false)
        setPlaying(true)
        sequence.forEach(({ ayah, repetition }, index) => {
          const buffer = buffers.get(ayah.number)
          if (!buffer) throw new Error('missing decoded ayah')
          const segment = trimAudioSilence(buffer)
          const source = context.createBufferSource()
          source.buffer = buffer
          source.connect(context.destination)
          audioSourcesRef.current.push(source)
          source.start(startAt, segment.offset, segment.duration)
          const delay = Math.max(0, (startAt - context.currentTime) * 1000)
          const timer = window.setTimeout(() => {
            if (run !== playbackRun.current) return
            setActiveAudioAyah(ayah.number)
            setRepeatProgress(repetition)
          }, delay)
          audioTimersRef.current.push(timer)
          if (index === 0) setActiveAudioAyah(ayah.number)
          if (index === sequence.length - 1) {
            source.onended = () => {
              if (run !== playbackRun.current) return
              audioSourcesRef.current = []
              audioTimersRef.current.forEach(window.clearTimeout)
              audioTimersRef.current = []
              audioContextRef.current = null
              setPlaying(false)
              setActiveAudioAyah(null)
              if (context.state !== 'closed') void context.close()
            }
          }
          startAt += segment.duration
        })
      } catch {
        if (run !== playbackRun.current) return
        audioSourcesRef.current.forEach((source) => { try { source.stop() } catch { /* Not started yet. */ } })
        audioSourcesRef.current = []
        audioTimersRef.current.forEach(window.clearTimeout)
        audioTimersRef.current = []
        audioContextRef.current = null
        if (context.state !== 'closed') void context.close()
        setPreparingAudio(false)
        setPlaying(false)
        setActiveAudioAyah(null)
        showToast('تعذّر تجهيز التلاوة. تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.')
      }
    })()
  }, [showToast, stopPlayback])

  const playRange = () => {
    const selected = ayahs.filter((ayah) => {
      const number = displayAyahNumber(ayah)
      return (ayah.surah?.number ?? surahNumber) === surahNumber && number >= rangeStart && number <= rangeEnd
    })
    if (!selected.length) {
      showToast('حدد مدى آيات موجوداً في المقطع الحالي أولاً')
      return
    }
    startContinuousPlayback(selected, repeatCount, reciter)
  }

  const playSingleAyah = (ayah: Ayah, edition = reciter) => startPlayback([ayah], 1, edition)

  const playFullSurah = () => {
    stopPlayback()
    const run = ++playbackRun.current
    const audio = new Audio(surahAudioUrl(surahNumber, reciter))
    audioRef.current = audio
    setPreparingAudio(false)
    setActiveAudioAyah(null)
    setPlaying(true)
    audio.onended = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      setPlaying(false)
    }
    audio.onerror = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      setPlaying(false)
      showToast('تعذّر تحميل تلاوة السورة كاملة لهذا القارئ. تحقق من الاتصال وحاول مجدداً.')
    }
    void audio.play().catch(() => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      setPlaying(false)
      showToast('تعذّر بدء التلاوة؛ قد يمنع المتصفح تشغيل الصوت.')
    })
  }

  const handleAyahClick = (ayah: Ayah) => {
    if (playing) stopPlayback()
    saveLastRead(ayah)
    setTafsir('')
    setListenPromptAyah(ayah)
    setReciterPickerAyah(null)
  }

  const toggleFocusMode = () => {
    if (isFocusMode) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      setIsFocusMode(false)
      setFloatingVisible(true)
      setFocusKeyOpen(false)
      return
    }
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

  const startListening = () => {
    if (listening) {
      speechRef.current?.stop?.()
      setListening(false)
      return
    }
    const speechWindow = window as Window & { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setSpeechError('التعرّف الصوتي غير متاح في هذا المتصفح. جرّب Chrome على سطح المكتب أو Android.')
      return
    }
    setSpeechError('')
    setTranscript('')
    setCorrectWords([])
    const recognition = new SpeechRecognition()
    speechRef.current = recognition
    recognition.lang = 'ar-SA'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event: any) => {
      const value = Array.from(event.results as ArrayLike<{ 0: { transcript: string } }>).map((result) => result[0].transcript).join(' ')
      setTranscript(value)
      const spoken = normalizeArabic(value).split(' ').filter(Boolean)
      const verse = ayahs.find((ayah) => displayAyahNumber(ayah) === selectedAyah)?.text ?? ''
      const verseWords = normalizeArabic(verse).split(' ').filter(Boolean)
      setCorrectWords(verseWords.filter((word) => spoken.includes(word)))
    }
    recognition.onerror = (event: { error?: string }) => {
      setSpeechError(event.error === 'not-allowed' ? 'اسمح للمتصفح بالوصول إلى الميكروفون ثم حاول مجدداً.' : 'توقف التعرف الصوتي. تحقق من الميكروفون وحاول مرة أخرى.')
      setListening(false)
    }
    recognition.onend = () => setListening(false)
    try { recognition.start(); setListening(true) } catch { setSpeechError('تعذّر تشغيل الميكروفون. حاول مرة أخرى.') }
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
            <button className="nav-item" onClick={() => setViewMode('memorize')}><Layers3 size={16} /> الحفظ والتسميع</button>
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
          </div>
        </header>
        <div className="breadcrumb-bar">
          <div className="breadcrumbs"><span>الرئيسية</span><ChevronLeft size={14} /><span className="breadcrumb-current">المصحف المجوّد</span></div>
          <div className="daily-verse"><span className="live-dot" /> وِردك اليومي يبدأ بخطوة</div>
        </div>
      </>}

      {isFocusMode && <div className={`floating-reader-bar ${floatingVisible ? 'visible' : ''}`}>
        <div className="floating-brand"><span className="brand-mark tiny"><span>و</span></span><span>{currentSurah?.name}</span></div>
        <div className="floating-controls">
          <button onClick={() => setFontScale((value) => Math.min(1.45, value + 0.08))} aria-label="تكبير الخط">A+</button>
          <button onClick={() => setFontScale((value) => Math.max(0.8, value - 0.08))} aria-label="تصغير الخط">A−</button>
          <span className="floating-divider" />
          <button className="floating-exit" onClick={toggleFocusMode}><X size={16} /> خروج</button>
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

          <MemorizationPanel
            mode={viewMode} onMode={setViewMode} start={rangeStart} end={rangeEnd} max={maxAyah}
            onRange={(start, end) => { setRangeStart(Math.max(1, Math.min(start, maxAyah))); setRangeEnd(Math.max(start, Math.min(end, maxAyah))) }}
            repeat={repeatCount} onRepeat={setRepeatCount} reciter={reciter} onReciter={setReciter}
            playing={playing} preparing={preparingAudio} onPlay={playRange} onPlaySurah={playFullSurah} onStop={stopPlayback} mask={maskMode} onMask={setMaskMode}
            listening={listening} onListen={startListening} transcript={transcript} speechError={speechError}
          />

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
              onTouchCancel={() => { touchStartPoint.current = null }}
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
                    onClick={() => { if (Date.now() - lastHorizontalSwipeAt.current > 700) handleAyahClick(ayah) }}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleAyahClick(ayah) } }}
                    role="button"
                    tabIndex={0}
                    aria-label={`الآية ${displayAyahNumber(ayah)} · اضغط لاختيار الاستماع`}
                  >
                    <span className="quran-text"><AyahText text={ayah.text} ayahKey={String(ayah.number)} colorRules={enabledRules} masked={viewMode === 'selftest' ? maskMode : undefined} revealed={revealedWords} correctWords={correctWords} onReveal={revealWord} /></span>
                    <span className="ayah-end" aria-label={`الآية ${displayAyahNumber(ayah)}`}><span>{arabicNumber(displayAyahNumber(ayah))}</span></span>
                  </span>{' '}
                </Fragment>
              })}
              </div>}
              {!loading && viewMode === 'selftest' && correctWords.length > 0 && <div className="recognition-feedback"><Check size={13} /> {arabicNumber(correctWords.length)} كلمات مطابقة في الآية المحددة</div>}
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
        ><Palette size={20} /><span className="sr-only">مفتاح الألوان</span></button>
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
