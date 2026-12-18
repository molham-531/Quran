import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from 'react'
import {
  ArrowDown, ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clock3, Cloud, CloudOff, Copy, Expand, Headphones, Heart, Layers3, ListFilter, LoaderCircle, LogOut, Maximize2, Minimize2, Minus, Plus,
  Moon, Palette, Search, Sun, UserRound, X,
} from 'lucide-react'
import { fetchAyahRangeSegment, fetchAyahRangeTrack, fetchJuzAyahs, fetchPageAyahs, fetchSurahAudioUrl, fetchSurahAyahs, fetchSurahs, fetchTafsir, getImmediateSurahAudioUrl, hasExternalAudio, hasExternalAudioForSurah, primeRangeTrack, searchQuran } from './api'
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
type RecitationTarget = { ayah: number; wordIndex: number; variants: string[]; spokenSequences?: string[][] }
const VODAFONE_CASH_DONATION_NUMBER = '+201097536921'
const BANK_DONATION_ACCOUNT_NUMBER = '7071000252510283'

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
    .replace(/ؤ/gu, 'و').replace(/ئ/gu, 'ي').replace(/ء/gu, '')
    .replace(/الصلو(?:ا)?ة/gu, 'الصلاة').replace(/صلو(?:ا)?ة/gu, 'صلاة')
    .replace(/الزكو(?:ا)?ة/gu, 'الزكاة').replace(/زكو(?:ا)?ة/gu, 'زكاة')
    .replace(/الحيو(?:ا)?ة/gu, 'الحياة').replace(/حيو(?:ا)?ة/gu, 'حياة')
    .replace(/النجو(?:ا)?ة/gu, 'النجاة').replace(/نجو(?:ا)?ة/gu, 'نجاة')
    .replace(/الربوا/gu, 'الربا')
    .replace(/ة/gu, 'ه')
    .replace(/ا{2,}/gu, 'ا')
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
      const variants = new Set(normalizeRecitationVariants(word))
      if (normalized === 'ذلك' || normalized === 'ذالك') { variants.add('ذلك'); variants.add('ذالك') }
      if (normalized.includes('الرحمن') || normalized.includes('الرحمان')) { variants.add('الرحمن'); variants.add('الرحمان') }
      if (normalized.includes('الله') || normalized.includes('اللاه')) { variants.add('الله'); variants.add('اللاه') }
      if (!isolatedLetters) return { ayah: ayah.number, wordIndex, variants: [...variants].filter(Boolean) }

      let spokenSequences: string[][] = [[]]
      for (const letter of isolatedLetters) {
        const names = disconnectedLetterNames[letter].map(normalizeRecitationWord)
        spokenSequences = spokenSequences.flatMap((sequence) => names.map((name) => [...sequence, name]))
      }
      return {
        ayah: ayah.number,
        wordIndex,
        variants: [...variants].filter(Boolean),
        spokenSequences,
      }
    })
  })
}

type RecitationMatch = { targetCount: number; spokenCount: number; quality: 'exact' | 'near' }
type ForwardMatch = RecitationMatch & { targetIndex: number; context: number }
type RepeatedMatch = { spokenCount: number; targetMatches: { targetIndex: number; targetCount: number }[] }

function isOneEditApart(left: string, right: string) {
  const a = Array.from(left)
  const b = Array.from(right)
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false
  let first = 0
  let second = 0
  let edits = 0
  while (first < a.length && second < b.length) {
    if (a[first] === b[second]) { first += 1; second += 1; continue }
    edits += 1
    if (edits > 1) return false
    if (a.length > b.length) first += 1
    else if (b.length > a.length) second += 1
    else { first += 1; second += 1 }
  }
  if (first < a.length || second < b.length) edits += 1
  return edits <= 1
}

function matchQuality(targetVariants: string[], spoken: string): 'exact' | 'near' | null {
  if (targetVariants.includes(spoken)) return 'exact'
  return targetVariants.some((variant) => isOneEditApart(variant, spoken)) ? 'near' : null
}

function matchAt(targets: RecitationTarget[], targetIndex: number, spoken: string[], spokenIndex: number): RecitationMatch | null {
  const firstTarget = targets[targetIndex]
  if (!firstTarget || !spoken[spokenIndex]) return null

  for (const sequence of firstTarget.spokenSequences ?? []) {
    if (sequence.length && sequence.every((word, index) => spoken[spokenIndex + index] === word)) {
      return { targetCount: 1, spokenCount: sequence.length, quality: 'exact' }
    }
  }

  let combinedVariants = firstTarget.variants
  for (let targetCount = 1; targetCount <= 3; targetCount += 1) {
    const target = targets[targetIndex + targetCount - 1]
    if (!target || target.ayah !== firstTarget.ayah) break
    if (targetCount > 1) {
      combinedVariants = combinedVariants.flatMap((left) => target.variants.map((right) => `${left}${right}`))
    }
    for (let spokenCount = 1; spokenCount <= 3; spokenCount += 1) {
      const spokenValue = spoken.slice(spokenIndex, spokenIndex + spokenCount).join('')
      if (!spokenValue) continue
      const quality = matchQuality(combinedVariants, spokenValue)
      if (quality) return { targetCount, spokenCount, quality }
    }
  }
  return null
}

function countFollowingMatches(targets: RecitationTarget[], spoken: string[], targetIndex: number, spokenIndex: number) {
  let targetCursor = targetIndex
  let spokenCursor = spokenIndex
  let matches = 0
  for (let lookahead = 0; lookahead < 3 && spokenCursor < spoken.length; lookahead += 1) {
    let next: { targetIndex: number; match: RecitationMatch } | null = null
    for (let candidate = targetCursor; candidate < Math.min(targets.length, targetCursor + 6); candidate += 1) {
      const match = matchAt(targets, candidate, spoken, spokenCursor)
      if (match?.quality === 'exact') { next = { targetIndex: candidate, match }; break }
    }
    if (next) {
      matches += 1
      targetCursor = next.targetIndex + next.match.targetCount
      spokenCursor += next.match.spokenCount
    } else {
      spokenCursor += 1
    }
  }
  return matches
}

function findForwardMatch(targets: RecitationTarget[], spoken: string[], cursor: number, spokenIndex: number): ForwardMatch | null {
  const currentAyah = targets[cursor]?.ayah
  if (currentAyah === undefined) return null
  let best: ForwardMatch | null = null
  for (let targetIndex = cursor + 1; targetIndex < targets.length && targets[targetIndex].ayah <= currentAyah + 1; targetIndex += 1) {
    const match = matchAt(targets, targetIndex, spoken, spokenIndex)
    if (!match) continue
    const context = countFollowingMatches(targets, spoken, targetIndex + match.targetCount, spokenIndex + match.spokenCount)
    const candidate = { ...match, targetIndex, context }
    const candidateScore = context * 10 + (match.quality === 'exact' ? 2 : 0) - (targetIndex - cursor) * 0.02
    const bestScore = best ? best.context * 10 + (best.quality === 'exact' ? 2 : 0) - (best.targetIndex - cursor) * 0.02 : -Infinity
    if (candidateScore > bestScore) best = candidate
  }
  return best
}

function findRepeatedMatch(targets: RecitationTarget[], spoken: string[], cursor: number, spokenIndex: number): RepeatedMatch | null {
  const currentAyah = targets[cursor]?.ayah ?? targets[targets.length - 1]?.ayah
  if (currentAyah === undefined) return null
  let best: RepeatedMatch | null = null
  const earliestTarget = Math.max(0, cursor - 80)
  for (let start = earliestTarget; start < cursor; start += 1) {
    if (targets[start].ayah < currentAyah - 2) continue
    let targetCursor = start
    let inputCursor = spokenIndex
    const targetMatches: RepeatedMatch['targetMatches'] = []
    while (targetCursor < cursor && inputCursor < spoken.length && targetMatches.length < 8) {
      const match = matchAt(targets, targetCursor, spoken, inputCursor)
      if (!match || match.quality !== 'exact' || targetCursor + match.targetCount > cursor) break
      targetMatches.push({ targetIndex: targetCursor, targetCount: match.targetCount })
      targetCursor += match.targetCount
      inputCursor += match.spokenCount
    }
    const spokenCount = inputCursor - spokenIndex
    if (targetMatches.length >= 3 && (!best || spokenCount > best.spokenCount)) best = { spokenCount, targetMatches }
  }
  return best
}

function compareRecitation(targetAyahs: Ayah[], transcript: string) {
  const targets = makeRecitationTargets(targetAyahs)
  const spoken = normalizeRecitationWord(transcript).split(' ').filter(Boolean)
  const marks: SpeechMarks = {}
  const spokenWords: SpokenWord[] = []
  let cursor = 0

  const mark = (ayah: number, wordIndex: number, status: 'correct' | 'wrong') => {
    const entry = marks[ayah] ?? { correct: [], wrong: [] }
    const opposite = status === 'correct' ? 'wrong' : 'correct'
    entry[opposite] = entry[opposite].filter((index) => index !== wordIndex)
    if (!entry[status].includes(wordIndex)) entry[status].push(wordIndex)
    marks[ayah] = entry
  }

  const appendMatchedWords = (spokenIndex: number, spokenCount: number) => {
    for (const word of spoken.slice(spokenIndex, spokenIndex + spokenCount)) spokenWords.push({ text: word, correct: true })
  }

  let spokenIndex = 0
  while (spokenIndex < spoken.length) {
    if (cursor >= targets.length) {
      const repeated = findRepeatedMatch(targets, spoken, cursor, spokenIndex)
      if (repeated) {
        for (const previous of repeated.targetMatches) {
          for (let offset = 0; offset < previous.targetCount; offset += 1) {
            const target = targets[previous.targetIndex + offset]
            mark(target.ayah, target.wordIndex, 'correct')
          }
        }
        spokenIndex += repeated.spokenCount
      } else {
        spokenWords.push({ text: spoken[spokenIndex], correct: false })
        spokenIndex += 1
      }
      continue
    }

    const currentMatch = matchAt(targets, cursor, spoken, spokenIndex)
    if (currentMatch) {
      for (let offset = 0; offset < currentMatch.targetCount; offset += 1) {
        const target = targets[cursor + offset]
        mark(target.ayah, target.wordIndex, 'correct')
      }
      appendMatchedWords(spokenIndex, currentMatch.spokenCount)
      cursor += currentMatch.targetCount
      spokenIndex += currentMatch.spokenCount
      continue
    }

    const forward = findForwardMatch(targets, spoken, cursor, spokenIndex)
    const repeated = findRepeatedMatch(targets, spoken, cursor, spokenIndex)
    if (repeated && (!forward || (forward.targetIndex - cursor > 3 && forward.context < 2))) {
      for (const previous of repeated.targetMatches) {
        for (let offset = 0; offset < previous.targetCount; offset += 1) {
          const target = targets[previous.targetIndex + offset]
          mark(target.ayah, target.wordIndex, 'correct')
        }
      }
      spokenIndex += repeated.spokenCount
      continue
    }

    if (forward) {
      for (let skipped = cursor; skipped < forward.targetIndex; skipped += 1) mark(targets[skipped].ayah, targets[skipped].wordIndex, 'wrong')
      for (let offset = 0; offset < forward.targetCount; offset += 1) {
        const target = targets[forward.targetIndex + offset]
        mark(target.ayah, target.wordIndex, 'correct')
      }
      appendMatchedWords(spokenIndex, forward.spokenCount)
      cursor = forward.targetIndex + forward.targetCount
      spokenIndex += forward.spokenCount
      continue
    }

    mark(targets[cursor].ayah, targets[cursor].wordIndex, 'wrong')
    spokenWords.push({ text: spoken[spokenIndex], correct: false })
    spokenIndex += 1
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
  const [tafsirAyah, setTafsirAyah] = useState<Ayah | null>(null)
  const [savedAyahs, setSavedAyahs] = useState<SavedAyah[]>(savedInitial.ayahs)
  const [enabledRules, setEnabledRules] = useState<Record<string, boolean>>(() => Object.fromEntries(tajweedRules.map((rule) => [rule.id, true])))
  const [selectedRule, setSelectedRule] = useState<TajweedRule | null>(null)
  const [isFocusMode, setIsFocusMode] = useState(false)
  const [floatingVisible, setFloatingVisible] = useState(true)
  const [keyOpen, setKeyOpen] = useState(false)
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
  const [playbackPaused, setPlaybackPaused] = useState(false)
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
  const tafsirRequest = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const accountAudioObjectUrl = useRef<string | null>(null)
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

  const decreaseFontScale = () => setFontScale((value) => Math.max(0.65, Number((value - 0.1).toFixed(2))))
  const increaseFontScale = () => setFontScale((value) => Math.min(2, Number((value + 0.1).toFixed(2))))

  const copyDonationNumber = async () => {
    try {
      await navigator.clipboard.writeText(VODAFONE_CASH_DONATION_NUMBER)
      showToast('تم نسخ رقم فودافون كاش')
    } catch {
      showToast(`رقم التحويل: ${VODAFONE_CASH_DONATION_NUMBER}`)
    }
  }

  const copyBankAccountNumber = async () => {
    try {
      await navigator.clipboard.writeText(BANK_DONATION_ACCOUNT_NUMBER)
      showToast('تم نسخ رقم الحساب البنكي')
    } catch {
      showToast(`رقم الحساب البنكي: ${BANK_DONATION_ACCOUNT_NUMBER}`)
    }
  }

  const getAccountTrack = useCallback(async (surah: number, edition: string) => {
    if (uid) {
      void import('./firebase').then(({ loadAccountAudioTrack }) => loadAccountAudioTrack(uid, edition, surah))
        .then((savedTrack) => {
          if (savedTrack && /^https:\/\//u.test(savedTrack.audioUrl)) primeRangeTrack(surah, edition, savedTrack)
        })
        .catch(() => undefined)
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
    if (hasExternalAudioForSurah(surahNumber, reciter)) {
      void fetchSurahAudioUrl(surahNumber, reciter).catch(() => undefined)
      if (surahNumber < 114) {
        void fetchSurahAudioUrl(surahNumber + 1, reciter).catch(() => undefined)
        void fetchAyahRangeTrack(surahNumber + 1, reciter).catch(() => undefined)
      }
    }
    if (!uid) { setAudioCloudState('guest'); return }
    if (!hasExternalAudioForSurah(surahNumber, reciter)) { setAudioCloudState('unavailable'); return }
    let active = true
    setAudioCloudState('checking')
    void fetchSurahAudioUrl(surahNumber, reciter).catch(() => undefined)
    void import('./firebase').then(({ getAccountAudioState }) => getAccountAudioState(uid, surahNumber, reciter))
      .then((state) => { if (active) setAudioCloudState(state === 'none' ? 'available' : state) })
      .catch(() => { if (active) setAudioCloudState('available') })
    return () => { active = false }
  }, [uid, surahNumber, reciter])

  const saveCurrentAudioToAccount = async () => {
    if (!uid) { onSignIn(); return }
    if (!hasExternalAudioForSurah(surahNumber, reciter)) {
      showToast('تلاوة هذا القارئ غير متاحة للحفظ حاليًا.')
      return
    }
    setAudioCloudState('saving')
    try {
      const { saveAudioForAccount } = await import('./firebase')
      const audioUrl = await fetchSurahAudioUrl(surahNumber, reciter)
      await saveAudioForAccount(uid, audioUrl, surahNumber, reciter)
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
    if (browseMode === 'surah') {
      if (browseId < 114) void fetchSurahAyahs(browseId + 1).catch(() => undefined)
      return
    }
    if (browseMode === 'page') {
      if (browseId < 604) void fetchPageAyahs(browseId + 1).catch(() => undefined)
      return
    }
    if (browseId < 30) void fetchJuzAyahs(browseId + 1).catch(() => undefined)
  }, [browseMode, browseId])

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

  useEffect(() => () => {
    playbackRun.current += 1
    audioRef.current?.pause()
    if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
    accountAudioObjectUrl.current = null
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
    const requestId = ++tafsirRequest.current
    saveLastRead(ayah)
    setListenPromptAyah(null)
    setReciterPickerAyah(null)
    setTafsirAyah(ayah)
    setTafsirLoading(true)
    setTafsir('')
    try {
      const result = await fetchTafsir(ayah.number)
      if (tafsirRequest.current === requestId) setTafsir(result.text)
    } catch {
      if (tafsirRequest.current === requestId) setTafsir('لم يتوفر التفسير حالياً. جرّب الاتصال بالإنترنت ثم افتح الآية مرة أخرى.')
    } finally { if (tafsirRequest.current === requestId) setTafsirLoading(false) }
  }, [saveLastRead])

  const chooseSurah = (number: number) => {
    tafsirRequest.current += 1
    requestedAyah.current = null
    setListenPromptAyah(null)
    setReciterPickerAyah(null)
    setBrowseMode('surah')
    setBrowseId(number)
    setSurahNumber(number)
    setSelectedAyah(1)
    setSearchOpen(false)
    setTafsir('')
    setTafsirAyah(null)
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
    tafsirRequest.current += 1
    requestedAyah.current = match.numberInSurah
    setBrowseMode('surah')
    setBrowseId(match.surah.number)
    setSurahNumber(match.surah.number)
    setSelectedAyah(match.numberInSurah)
    setSearchOpen(false)
    setSearchTerm('')
    setTafsir('')
    setTafsirAyah(null)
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
    if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
    accountAudioObjectUrl.current = null
    setPreparingAudio(false)
    setPlaying(false)
    setPlaybackPaused(false)
    setActiveAudioAyah(null)
  }, [])

  const togglePlaybackPause = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      void audio.play().catch(() => showToast('تعذّر استكمال التلاوة.'))
    } else {
      audio.pause()
    }
  }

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
      if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
      accountAudioObjectUrl.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setPlaybackPaused(false)
      setActiveAudioAyah(null)
      audioRef.current = null
      showToast(message)
    }
    const finish = () => {
      audio.pause()
      audio.ontimeupdate = null
      audio.onended = null
      audioRef.current = null
      if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
      accountAudioObjectUrl.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setPlaybackPaused(false)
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
    audio.onplaying = () => { setPreparingAudio(false); setPlaying(true); setPlaybackPaused(false) }
    audio.onpause = () => {
      if (run !== playbackRun.current || audio.ended) return
      setPlaying(false)
      setPlaybackPaused(true)
      setActiveAudioAyah(null)
    }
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
    audio.onerror = () => fail('ملف التلاوة غير متاح من المصدر الخارجي.')

    const immediateUrl = getImmediateSurahAudioUrl(surah, edition)
    if (immediateUrl) {
      audio.src = immediateUrl
      audio.load()
    } else {
      void fetchSurahAudioUrl(surah, edition).then((url) => {
        if (run !== playbackRun.current || audio.src) return
        audio.src = url
        audio.load()
      }).catch(() => undefined)
    }

    void getAccountSegment(surah, fromAyah, toAyah, edition).then(async (data) => {
      if (run !== playbackRun.current) return
      segment = data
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
    setPlaybackPaused(false)
    let playbackTimings: [number, number, number][] = []
    let playbackAyahs: Ayah[] = []
    const syncActiveAyah = () => {
      if (run !== playbackRun.current) return
      const currentMs = audio.currentTime * 1000
      const active = playbackTimings.find(([number, start, end]) => number > 0 && currentMs >= start && currentMs < end)
      const activeAyah = active && playbackAyahs.find((ayah) => ayah.numberInSurah === active[0])
      setActiveAudioAyah(activeAyah?.number ?? null)
    }
    audio.onplaying = () => { setPreparingAudio(false); setPlaying(true); setPlaybackPaused(false); syncActiveAyah() }
    audio.ontimeupdate = syncActiveAyah
    audio.onpause = () => {
      if (run === playbackRun.current && !audio.ended) {
        setPlaying(false)
        setPlaybackPaused(true)
        setActiveAudioAyah(null)
      }
    }
    audio.onended = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
      accountAudioObjectUrl.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setPlaybackPaused(false)
      setActiveAudioAyah(null)
    }
    audio.onerror = () => {
      if (run !== playbackRun.current) return
      audioRef.current = null
      if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
      accountAudioObjectUrl.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setPlaybackPaused(false)
      showToast('تعذّر فتح ملف صوت السورة.')
    }
    void fetchSurahAyahs(surahNumber).then(({ ayahs: data }) => {
      if (run !== playbackRun.current) return
      playbackAyahs = data
      syncActiveAyah()
    }).catch(() => undefined)
    void fetchAyahRangeTrack(surahNumber, reciter).then((track) => {
      if (run !== playbackRun.current) return
      playbackTimings = track.ayahs
      syncActiveAyah()
    }).catch(() => undefined)
    const immediateUrl = getImmediateSurahAudioUrl(surahNumber, reciter)
    if (immediateUrl) {
      audio.src = immediateUrl
      audio.load()
      void audio.play().catch(() => undefined)
    } else {
      void fetchSurahAudioUrl(surahNumber, reciter).then((targetUrl) => {
        if (run !== playbackRun.current || audio.src) return
        audio.src = targetUrl
        audio.load()
        void audio.play().catch(() => undefined)
      }).catch(() => {
        if (run !== playbackRun.current) return
        audio.onerror = null
        audioRef.current = null
        setPreparingAudio(false)
        setPlaying(false)
        setPlaybackPaused(false)
        showToast('تعذّر فتح ملف صوت السورة.')
      })
    }
    if (uid) {
      void import('./firebase').then(({ getAccountAudioUrl }) => getAccountAudioUrl(uid, surahNumber, reciter))
        .then((cloudUrl) => {
          if (!cloudUrl?.startsWith('blob:') || run !== playbackRun.current || audio.currentTime > 0) return
          accountAudioObjectUrl.current = cloudUrl
          audio.src = cloudUrl
          audio.load()
        })
        .catch(() => undefined)
    }
    void fetchSurahAudioUrl(surahNumber, reciter).catch(() => {
      if (run !== playbackRun.current) return
      audio.onerror = null
      audioRef.current = null
      if (accountAudioObjectUrl.current) URL.revokeObjectURL(accountAudioObjectUrl.current)
      accountAudioObjectUrl.current = null
      setPreparingAudio(false)
      setPlaying(false)
      setPlaybackPaused(false)
      showToast('تعذّر تحميل ملف التلاوة. تحقق من اتصال الموقع ثم أعد المحاولة.')
    })
  }

  const handleAyahClick = (ayah: Ayah) => {
    tafsirRequest.current += 1
    if (playing) stopPlayback()
    saveLastRead(ayah)
    setTafsir('')
    setTafsirAyah(null)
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
      setKeyOpen(false)
      return
    }
    setPracticeDrawerOpen(false)
    setIsFocusMode(true)
    setFloatingVisible(true)
    setKeyOpen(true)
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
    if (playing || preparingAudio) stopPlayback()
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
    tafsirRequest.current += 1
    const page = Math.min(604, Math.max(1, value || 1))
    setPageInput(String(page))
    setBrowseMode('page')
    setBrowseId(page)
    setTafsir('')
    setTafsirAyah(null)
  }

  const changeJuz = (value: number) => {
    tafsirRequest.current += 1
    const juz = Math.min(30, Math.max(1, value || 1))
    setJuzInput(String(juz))
    setBrowseMode('juz')
    setBrowseId(juz)
    setTafsir('')
    setTafsirAyah(null)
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
    <div ref={rootRef} className={`app-shell ${isFocusMode ? 'focus-mode' : ''} ${keyOpen ? 'keybar-open' : ''}`} onScroll={onReaderScroll}>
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
                  <span className="search-result-ayah"><AyahText text={match.text} ayahKey={`search-${match.number}`} colorRules={enabledRules} /></span>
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
            <div className="hero-actions">
              <button className="hero-cta" onClick={() => document.querySelector('.mushaf-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>ابدأ القراءة <ArrowDown size={15} /></button>
              <button className="hero-cta hero-donate-cta" onClick={() => document.getElementById('donation-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><Heart size={14} /> تبرع للموقع</button>
            </div>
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
          <button onClick={decreaseFontScale} aria-label="تصغير الخط" title="تصغير الخط" disabled={fontScale <= 0.65}><Minus size={16} /></button>
          <button onClick={increaseFontScale} aria-label="تكبير الخط" title="تكبير الخط" disabled={fontScale >= 2}><Plus size={16} /></button>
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
              <div className="font-scale-controls" role="group" aria-label="حجم الخط">
                <button onClick={decreaseFontScale} className="toolbar-icon" aria-label="تصغير الخط" title="تصغير الخط" disabled={fontScale <= 0.65}><Minus size={15} /></button>
                <button onClick={increaseFontScale} className="toolbar-icon" aria-label="تكبير الخط" title="تكبير الخط" disabled={fontScale >= 2}><Plus size={15} /></button>
              </div>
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
                const audioHighlightEnabled = playing && !listening && viewMode !== 'selftest'
                const inPracticeRange = audioHighlightEnabled && viewMode === 'memorize' && displayAyahNumber(ayah) >= rangeStart && displayAyahNumber(ayah) <= rangeEnd
                const previouslyDisplayed = index > 0 && (ayahs[index - 1].surah?.number ?? surahNumber) !== actualSurah
                return <Fragment key={ayah.number}>
                  {browseMode !== 'surah' && (index === 0 || previouslyDisplayed) && <span className="inline-surah-title">سورة {ayah.surah?.name ?? currentSurah?.name}</span>}
                  {listenPromptAyah?.number === ayah.number && <div className="ayah-listen-card" role="dialog" aria-label="خيارات الآية" aria-live="polite">
                    <button className="listen-dismiss-icon" onClick={() => setListenPromptAyah(null)} aria-label="إغلاق خيارات الآية"><X size={14} /></button>
                    <div className="ayah-listen-copy"><CircleHelp size={17} /><span><strong>ماذا تريد للآية {arabicNumber(displayAyahNumber(listenPromptAyah))}؟</strong><small>سورة {listenPromptAyah.surah?.name ?? currentSurah?.name}</small></span></div>
                    <div className="ayah-listen-actions">
                      <button className="listen-tafsir-action" onClick={() => void openAyah(listenPromptAyah)}><CircleHelp size={15} />تفسير الآية</button>
                      <button className="button-primary" onClick={() => { setReciterPickerAyah(listenPromptAyah); setListenPromptAyah(null) }}><Headphones size={15} />استماع الآية</button>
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
                  {tafsirAyah?.number === ayah.number && <section className="tafsir-card" aria-live="polite">
                    <div className="tafsir-top">
                      <div className="tafsir-label"><span className="tafsir-icon">ت</span><div><span className="eyebrow">تدبّر الآية {arabicNumber(displayAyahNumber(tafsirAyah))}</span><h3>التفسير الميسّر</h3></div></div>
                      <button className="close-tafsir" onClick={() => { tafsirRequest.current += 1; setTafsirAyah(null); setTafsir(''); setTafsirLoading(false) }} aria-label="إغلاق التفسير"><X size={17} /></button>
                    </div>
                    {tafsirLoading ? <div className="tafsir-loading"><LoaderCircle size={16} className="spin" /> جارٍ تحميل التفسير…</div> : <p>{tafsir}</p>}
                    {!tafsirLoading && <small>المصدر: التفسير الميسّر · AlQuran Cloud</small>}
                  </section>}
                  <span
                    className={`ayah-run ${inPracticeRange ? 'ayah-in-range' : ''} ${audioHighlightEnabled && activeAudioAyah === ayah.number ? 'ayah-playing' : ''}`}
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

      {!isFocusMode && <section id="donation-section" className="donation-section" aria-labelledby="donation-title">
        <div className="donation-copy">
          <div className="donation-emblem"><Heart size={19} /></div>
          <div>
            <span className="eyebrow">باب للمساندة</span>
            <h2 id="donation-title">ساهم في دعم الموقع</h2>
            <p>اختر وسيلة التحويل المناسبة لدعم الموقع، وانسخ بيانات الاستقبال لاستخدامها في تطبيق الدفع.</p>
            <small>تحقّق من اسم المستلم الظاهر في التطبيق قبل تأكيد التحويل.</small>
          </div>
        </div>
        <div className="donation-methods">
          <div className="donation-details">
            <span className="donation-method">Vodafone Cash</span>
            <strong dir="ltr" lang="en">{VODAFONE_CASH_DONATION_NUMBER}</strong>
            <button className="button-primary donation-copy-button" onClick={() => void copyDonationNumber()}><Copy size={15} /> انسخ رقم التحويل</button>
          </div>
          <div className="donation-details">
            <span className="donation-method">الحساب البنكي</span>
            <strong dir="ltr" lang="en">{BANK_DONATION_ACCOUNT_NUMBER}</strong>
            <span className="donation-recipient">ملهم · بنك القاهرة</span>
            <button className="button-primary donation-copy-button" onClick={() => void copyBankAccountNumber()}><Copy size={15} /> انسخ رقم الحساب البنكي</button>
          </div>
        </div>
      </section>}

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
            playing={playing} playbackPaused={playbackPaused} preparing={preparingAudio} siteAudioIncluded={hasExternalAudio()}
            audioSurahName={currentSurah?.name ?? ''} audioAvailable={hasExternalAudioForSurah(surahNumber, reciter)}
            signedIn={Boolean(uid)} audioCloudState={audioCloudState} onSaveAudio={() => void saveCurrentAudioToAccount()} onSignIn={onSignIn}
            onPlay={playRange} onPlaySurah={playFullSurah} onStop={stopPlayback} onTogglePause={togglePlaybackPause} mask={maskMode} onMask={setMaskMode}
            listening={listening} onListen={() => void startListening()} onListenOnline={() => void startListening(true)} transcript={transcript} spokenWords={spokenWords} speechError={speechError} speechRemoteAvailable={speechRemoteAvailable}
          />}
        </div>
      </aside>

      {!isFocusMode && <footer className="app-footer"><span>وِرد</span><span>﴿ وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا ﴾</span><button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>إلى الأعلى <ArrowDown size={13} /></button></footer>}

      <TajweedBar open={keyOpen} active={enabledRules} onToggleGroup={toggleRuleGroup} onSelect={setSelectedRule} />

      <button
        className={`floating-key-button ${keyOpen ? 'is-open' : ''}`}
        onClick={() => setKeyOpen((open) => !open)}
        aria-label={keyOpen ? 'إخفاء مفتاح الألوان' : 'إظهار مفتاح الألوان'}
        aria-expanded={keyOpen}
        aria-controls="tajweed-bar"
        title={keyOpen ? 'إخفاء مفتاح الألوان' : 'إظهار مفتاح الألوان'}
      ><Palette size={16} /><span className="sr-only">مفتاح الألوان</span></button>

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
