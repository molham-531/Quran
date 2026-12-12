const DEFAULT_SURAH = 1;
const FONT_SIZE_MIN = 24;
const FONT_SIZE_MAX = 46;
const TAJWEED_CLASSES = new Set([
  "ghunnah", "ham_wasl", "idgham_ghunnah", "idgham_mutajanisayn",
  "idgham_mutaqaribayn", "idgham_shafawi", "idgham_wo_ghunnah", "ikhafa",
  "ikhafa_shafawi", "iqlab", "laam_shamsiyah", "madda_necessary",
  "madda_normal", "madda_obligatory", "madda_permissible", "qalaqah", "slnt",
]);

const MADD_CLASSES = new Set(["madda_normal", "madda_permissible", "madda_obligatory", "madda_necessary"]);
const HIGHLIGHT_API_SUPPORTED = typeof CSS !== "undefined"
  && Boolean(CSS.highlights)
  && typeof CSS.supports === "function"
  && CSS.supports("selector(.verse::highlight(tajweed-test))")
  && typeof window.Highlight === "function"
  // Standalone browsers can expose CSS.highlights but fail to paint them consistently.
  && !window.matchMedia("(display-mode: standalone)").matches;

const elements = {
  list: document.querySelector("#surah-list"),
  title: document.querySelector("#surah-title"),
  details: document.querySelector("#surah-details"),
  location: document.querySelector("#location-label"),
  surahJump: document.querySelector("#surah-jump"),
  text: document.querySelector("#quran-text"),
  bismillah: document.querySelector("#bismillah"),
  previousVerseSentinel: document.querySelector("#previous-verse-sentinel"),
  shell: document.querySelector(".site-shell"),
  loading: document.querySelector("#loading-message"),
  error: document.querySelector("#error-message"),
  search: document.querySelector("#quran-search"),
  searchResults: document.querySelector("#search-results"),
  size: document.querySelector("#size-value"),
  colorKey: document.querySelector(".color-key"),
  colorKeyToggle: document.querySelector("#color-key-toggle"),
  zoomToggle: document.querySelector("#reader-zoom-toggle"),
  readerControls: document.querySelector(".reader-controls"),
  zoomLabel: document.querySelector("#reader-zoom-label"),
  zoomIcon: document.querySelector("#reader-zoom-icon"),
  themeToggle: document.querySelector("#theme-toggle"),
  themeLabel: document.querySelector("#theme-label"),
  themeIcon: document.querySelector("#theme-icon"),
  installButton: document.querySelector("#install-app"),
  installHelp: document.querySelector("#install-help"),
  installHelpMessage: document.querySelector("#install-help-message"),
  panel: document.querySelector("#surah-panel"),
  mobileChapters: document.querySelector("#mobile-chapters"),
  previous: document.querySelector("#previous-surah"),
  next: document.querySelector("#next-surah"),
  toast: document.querySelector("#toast"),
  practiceSurah: document.querySelector("#practice-surah"),
  practiceFrom: document.querySelector("#practice-from"),
  practiceTo: document.querySelector("#practice-to"),
  practiceFullSurah: document.querySelector("#practice-full-surah"),
  writeTab: document.querySelector("#practice-write-tab"),
  audioTab: document.querySelector("#practice-audio-tab"),
  writePanel: document.querySelector("#practice-write-panel"),
  audioPanel: document.querySelector("#practice-audio-panel"),
  practiceReference: document.querySelector("#practice-reference"),
  practiceReveal: document.querySelector("#practice-reveal"),
  practiceAnswer: document.querySelector("#practice-answer"),
  practiceCheck: document.querySelector("#practice-check"),
  practiceFeedback: document.querySelector("#practice-feedback"),
  memoryPoints: document.querySelector("#memory-points"),
  memoryWrittenCount: document.querySelector("#memory-written-count"),
  memoryAudioCount: document.querySelector("#memory-audio-count"),
  memoryStreak: document.querySelector("#memory-streak"),
  badgeShelf: document.querySelector("#badge-shelf"),
  recordToggle: document.querySelector("#record-toggle"),
  recordingStatus: document.querySelector("#recording-status"),
  speechStatus: document.querySelector("#speech-status"),
  speechResult: document.querySelector("#speech-result"),
  speechScore: document.querySelector("#speech-score"),
  speechTranscript: document.querySelector("#speech-transcript"),
  speechFeedback: document.querySelector("#speech-feedback"),
  onlineRecognitionConsent: document.querySelector("#online-recognition-consent"),
  recordingUnsupported: document.querySelector("#recording-unsupported"),
  recordedAudio: document.querySelector("#recorded-audio"),
  audioActions: document.querySelector("#audio-actions"),
  audioReviewAgain: document.querySelector("#audio-review-again"),
  audioMarkMastered: document.querySelector("#audio-mark-mastered"),
  audioFeedback: document.querySelector("#audio-feedback"),
};

let verses = [];
let versesBySurah = new Map();
let chapters = [];
let activeSurah = DEFAULT_SURAH;
let toastTimer;
let deferredInstallPrompt = null;
let scrollBeforeZoom = 0;
let prewarmGeneration = 0;
let readingProgressObserver;
let previousVerseObserver;
let touchStartPoint = null;
let surahRenderGeneration = 0;
let renderedVerseStartIndex = 0;
let renderedVerseEndIndex = 0;
let activeChapterVerses = [];
const pendingTajweedHighlights = new Map();
let memoryProgress = { points: 0, best: {}, written: {}, audioReviewed: {}, audioMastered: {}, streak: 0, lastDay: "" };
let mediaRecorder = null;
let recorderStream = null;
let recordingChunks = [];
let recordedAudioUrl = null;
let recordingVerseKey = "";
let speechRecognition = null;
let speechCheckLocalOnly = true;
let speechTranscriptText = "";
let speechRecognitionError = "";
let speechRecognitionEnded = true;
let audioCaptureFinished = false;
let speechCheckFinished = false;

const arabicDigits = new Intl.NumberFormat("ar-EG", { useGrouping: false });

function arabicNumber(value) {
  return arabicDigits.format(value);
}

function indexVersesBySurah() {
  versesBySurah = new Map();
  for (const verse of verses) {
    const separator = verse.verse_key.indexOf(":");
    const surahId = Number(verse.verse_key.slice(0, separator));
    if (!versesBySurah.has(surahId)) versesBySurah.set(surahId, []);
    versesBySurah.get(surahId).push(verse);
  }
}

function readPreference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The page still works when file URLs disable storage. */ }
}

const MEMORY_PROGRESS_KEY = "mushaf-memory-progress";
const RECORDING_DB_NAME = "quran-memory-audio";
const RECORDING_STORE_NAME = "recordings";

function loadMemoryProgress() {
  try {
    const saved = JSON.parse(readPreference(MEMORY_PROGRESS_KEY) || "{}");
    memoryProgress = {
      points: Number.isFinite(saved.points) ? Math.max(0, saved.points) : 0,
      best: saved.best && typeof saved.best === "object" ? saved.best : {},
      written: saved.written && typeof saved.written === "object" ? saved.written : {},
      audioReviewed: saved.audioReviewed && typeof saved.audioReviewed === "object" ? saved.audioReviewed : {},
      audioMastered: saved.audioMastered && typeof saved.audioMastered === "object" ? saved.audioMastered : {},
      streak: Number.isFinite(saved.streak) ? Math.max(0, saved.streak) : 0,
      lastDay: typeof saved.lastDay === "string" ? saved.lastDay : "",
    };
  } catch {
    memoryProgress = { points: 0, best: {}, written: {}, audioReviewed: {}, audioMastered: {}, streak: 0, lastDay: "" };
  }
}

function saveMemoryProgress() {
  savePreference(MEMORY_PROGRESS_KEY, JSON.stringify(memoryProgress));
}

function localDayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function markPracticeDay() {
  const today = localDayKey();
  if (memoryProgress.lastDay === today) return;
  const previous = memoryProgress.lastDay ? new Date(`${memoryProgress.lastDay}T00:00:00`) : null;
  const todayDate = new Date(`${today}T00:00:00`);
  const daysApart = previous ? Math.round((todayDate - previous) / 86400000) : 0;
  memoryProgress.streak = daysApart === 1 ? memoryProgress.streak + 1 : 1;
  memoryProgress.lastDay = today;
}

function masteredVerseCount() {
  const written = Object.entries(memoryProgress.best)
    .filter(([, score]) => Number(score) >= 90)
    .map(([key]) => key);
  return new Set([...written, ...Object.keys(memoryProgress.audioMastered)]).size;
}

function renderMemoryProgress() {
  elements.memoryPoints.textContent = arabicNumber(memoryProgress.points);
  elements.memoryWrittenCount.textContent = arabicNumber(Object.keys(memoryProgress.written).length);
  elements.memoryAudioCount.textContent = arabicNumber(Object.keys(memoryProgress.audioReviewed).length);
  elements.memoryStreak.textContent = arabicNumber(memoryProgress.streak);

  const writtenCount = Object.keys(memoryProgress.written).length;
  const audioCount = Object.keys(memoryProgress.audioReviewed).length;
  const mastered = masteredVerseCount();
  const badges = [
    { icon: "🌱", title: "أول خطوة", earned: writtenCount + audioCount > 0 },
    { icon: "⭐", title: "٥ نطاقات", earned: mastered >= 5 },
    { icon: "🏅", title: "٢٠ نطاقًا", earned: mastered >= 20 },
    { icon: "💎", title: "١٠٠ نقطة", earned: memoryProgress.points >= 100 },
  ];
  elements.badgeShelf.replaceChildren();
  for (const badge of badges) {
    const item = document.createElement("span");
    item.className = `memory-badge${badge.earned ? " is-earned" : ""}`;
    item.title = badge.earned ? `وسام مكتسب: ${badge.title}` : `وسام مقفل: ${badge.title}`;
    const icon = document.createElement("span");
    icon.textContent = badge.earned ? badge.icon : "🔒";
    const title = document.createElement("span");
    title.textContent = badge.title;
    item.append(icon, title);
    elements.badgeShelf.append(item);
  }
}

function openRecordingDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("التخزين المحلي غير متاح"));
      return;
    }
    const request = indexedDB.open(RECORDING_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(RECORDING_STORE_NAME)) {
        request.result.createObjectStore(RECORDING_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذر فتح التخزين"));
  });
}

async function storeRecording(key, blob) {
  const database = await openRecordingDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(RECORDING_STORE_NAME, "readwrite");
      transaction.objectStore(RECORDING_STORE_NAME).put({ blob, savedAt: Date.now() }, key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("تعذر حفظ التسجيل"));
      transaction.onabort = () => reject(transaction.error || new Error("تعذر حفظ التسجيل"));
    });
  } finally {
    database.close();
  }
}

async function readRecording(key) {
  const database = await openRecordingDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(RECORDING_STORE_NAME, "readonly");
      const request = transaction.objectStore(RECORDING_STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result?.blob || null);
      request.onerror = () => reject(request.error || new Error("تعذر قراءة التسجيل"));
    });
  } finally {
    database.close();
  }
}

function selectedPracticeRange() {
  const surahId = Number(elements.practiceSurah.value);
  const fromAyah = Number(elements.practiceFrom.value);
  const toAyah = Number(elements.practiceTo.value);
  return (versesBySurah.get(surahId) || []).filter((verse) => {
    const ayah = Number(verse.verse_key.split(":")[1]);
    return ayah >= fromAyah && ayah <= toAyah;
  });
}

function currentPracticeKey() {
  const surahId = Number(elements.practiceSurah.value);
  const fromAyah = Number(elements.practiceFrom.value);
  const toAyah = Number(elements.practiceTo.value);
  if (!surahId || !fromAyah || !toAyah) return "";
  return fromAyah === toAyah ? `${surahId}:${fromAyah}` : `${surahId}:${fromAyah}-${toAyah}`;
}

function practiceVerseText(verse) {
  if (!verse) return "";
  return stripMarkup(verse.text_uthmani_tajweed)
    .replace(/[\u06dd\u06de\u06e9\u0660-\u0669\u06f0-\u06f9]/g, "")
    .trim();
}

function practiceRangeText(includeBismillah = false) {
  const range = selectedPracticeRange().map(practiceVerseText).filter(Boolean);
  const chapter = chapters.find((item) => item.id === Number(elements.practiceSurah.value));
  if (includeBismillah && chapter?.bismillah_pre && Number(elements.practiceFrom.value) === 1 && verses[0]) {
    const bismillah = practiceVerseText({
      text_uthmani_tajweed: verses[0].text_uthmani_tajweed.replace(/<span class=end>[\s\S]*?<\/span>/, ""),
    });
    range.unshift(bismillah);
  }
  return range.join("، ");
}

function normalizedPracticeText(text) {
  return text.normalize("NFKC")
    .replace(/[\u0640\u06d6-\u06ed]/g, "")
    .replace(/\p{M}/gu, "")
    .replace(/[أإآٱٲٳ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ک]/g, "ك")
    .replace(/[ی]/g, "ي")
    .replace(/[٠-٩۰-۹]/g, "")
    .replace(/[^\p{Script=Arabic}]/gu, "");
}

function insertionDeletionDistance(left, right) {
  let a = Array.from(left);
  let b = Array.from(right);
  if (a.length > b.length) [a, b] = [b, a];
  const maxDistance = Math.min(a.length + b.length, 4096);
  const offset = maxDistance + 1;
  const frontier = new Int32Array(maxDistance * 2 + 3);
  frontier.fill(-1);
  frontier[offset + 1] = 0;

  for (let distance = 0; distance <= maxDistance; distance += 1) {
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const index = offset + diagonal;
      let x = diagonal === -distance
        || (diagonal !== distance && frontier[index - 1] < frontier[index + 1])
        ? frontier[index + 1]
        : frontier[index - 1] + 1;
      if (x < 0) x = 0;
      let y = x - diagonal;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      frontier[index] = x;
      if (x >= a.length && y >= b.length) return distance;
    }
  }
  return null;
}

function populatePracticeSurahs() {
  const fragment = document.createDocumentFragment();
  const navigationFragment = document.createDocumentFragment();
  for (const chapter of chapters) {
    const option = document.createElement("option");
    option.value = String(chapter.id);
    option.textContent = chapter.name_arabic;
    fragment.append(option);
    const navigationOption = document.createElement("option");
    navigationOption.value = String(chapter.id);
    navigationOption.textContent = chapter.name_arabic;
    navigationFragment.append(navigationOption);
  }
  elements.practiceSurah.replaceChildren(fragment);
  elements.practiceSurah.value = String(activeSurah);
  elements.surahJump.replaceChildren(navigationFragment);
  elements.surahJump.value = String(activeSurah);
}

function populatePracticeRange(chapterVerses, preferredAyah = 1) {
  const fromFragment = document.createDocumentFragment();
  const toFragment = document.createDocumentFragment();
  for (const verse of chapterVerses) {
    const ayah = Number(verse.verse_key.split(":")[1]);
    const fromOption = document.createElement("option");
    fromOption.value = String(ayah);
    fromOption.textContent = arabicNumber(ayah);
    fromFragment.append(fromOption);
    const toOption = document.createElement("option");
    toOption.value = String(ayah);
    toOption.textContent = arabicNumber(ayah);
    toFragment.append(toOption);
  }
  elements.practiceFrom.replaceChildren(fromFragment);
  elements.practiceTo.replaceChildren(toFragment);
  const start = Math.min(Math.max(Number(preferredAyah) || 1, 1), chapterVerses.length);
  const end = Math.min(start + 2, chapterVerses.length);
  elements.practiceFrom.value = String(start);
  elements.practiceTo.value = String(end);
  elements.practiceFullSurah.disabled = chapterVerses.length <= 1;
  resetPracticePanel();
}

function setPracticeMode(mode) {
  const writeMode = mode === "write";
  if (writeMode && mediaRecorder?.state === "recording") mediaRecorder.stop();
  elements.writeTab.classList.toggle("is-active", writeMode);
  elements.audioTab.classList.toggle("is-active", !writeMode);
  elements.writeTab.setAttribute("aria-selected", String(writeMode));
  elements.audioTab.setAttribute("aria-selected", String(!writeMode));
  elements.writePanel.hidden = !writeMode;
  elements.audioPanel.hidden = writeMode;
  if (!writeMode) loadSavedRecording();
}

function resetPracticePanel() {
  elements.practiceReference.textContent = practiceRangeText();
  elements.practiceReference.hidden = true;
  elements.practiceReveal.setAttribute("aria-pressed", "false");
  elements.practiceReveal.textContent = "إظهار النطاق";
  elements.practiceAnswer.value = "";
  elements.practiceFeedback.hidden = true;
  elements.practiceFeedback.textContent = "";
  elements.audioFeedback.hidden = true;
  elements.audioFeedback.textContent = "";
  elements.audioActions.hidden = true;
  elements.speechResult.hidden = true;
  elements.speechTranscript.textContent = "";
  elements.speechFeedback.textContent = "";
  elements.speechScore.textContent = "٠٪";
  elements.speechStatus.textContent = "التصحيح الآلي يستخدم التعرف المحلي على الكلام عند دعمه؛ أول مرة قد تحتاج تنزيل حزمة العربية.";
  elements.recordedAudio.hidden = true;
  elements.recordedAudio.removeAttribute("src");
  if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
  recordedAudioUrl = null;
  elements.recordingStatus.textContent = "التسجيل يحتاج إذن الميكروفون.";
  if (elements.audioTab.getAttribute("aria-selected") === "true") loadSavedRecording();
}

async function loadSavedRecording() {
  const key = currentPracticeKey();
  if (!key || !elements.recordedAudio) return;
  try {
    const blob = await readRecording(key);
    if (currentPracticeKey() !== key || !blob) return;
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    recordedAudioUrl = URL.createObjectURL(blob);
    elements.recordedAudio.src = recordedAudioUrl;
    elements.recordedAudio.hidden = false;
    elements.audioActions.hidden = false;
    elements.recordingStatus.textContent = "آخر تسجيلك جاهز للاستماع.";
  } catch {
    /* Recording is optional; writing practice still works without IndexedDB. */
  }
}

function renderRecordedBlob(blob) {
  if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
  recordedAudioUrl = URL.createObjectURL(blob);
  elements.recordedAudio.src = recordedAudioUrl;
  elements.recordedAudio.hidden = false;
}

function comparePracticeText(text, includeBismillah = false) {
  const expected = normalizedPracticeText(practiceRangeText(includeBismillah));
  const answer = normalizedPracticeText(text);
  if (!expected.length || !answer.length) {
    return { expectedLength: expected.length, answerLength: answer.length, matchedLetters: 0, accuracy: 0 };
  }
  const distance = insertionDeletionDistance(expected, answer);
  let matchedLetters;
  if (distance === null) {
    let prefix = 0;
    while (prefix < expected.length && prefix < answer.length && expected[prefix] === answer[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < expected.length - prefix && suffix < answer.length - prefix
      && expected[expected.length - suffix - 1] === answer[answer.length - suffix - 1]) suffix += 1;
    matchedLetters = prefix + suffix;
  } else {
    matchedLetters = Math.max(0, Math.floor((expected.length + answer.length - distance) / 2));
  }
  const accuracy = Math.round((matchedLetters / Math.max(expected.length, answer.length)) * 100);
  return { expectedLength: expected.length, answerLength: answer.length, matchedLetters, accuracy };
}

function savePracticeGrade(key, accuracy, source) {
  const previousBest = Number(memoryProgress.best[key]) || 0;
  let gained = 0;
  if (accuracy > previousBest) {
    gained = Math.max(1, Math.floor(accuracy / 10) - Math.floor(previousBest / 10));
    if (accuracy >= 90 && previousBest < 90) gained += 2;
    memoryProgress.best[key] = accuracy;
  }
  if (source === "write") memoryProgress.written[key] = true;
  if (source === "audio") memoryProgress.audioReviewed[key] = true;
  if (source === "audio" && accuracy >= 90 && !memoryProgress.audioMastered[key]) {
    memoryProgress.audioMastered[key] = true;
    gained += 5;
  }
  memoryProgress.points += gained;
  markPracticeDay();
  saveMemoryProgress();
  renderMemoryProgress();
  return { gained, previousBest };
}

function speechRecognitionConstructor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function speechRecognitionUnavailable(message) {
  speechRecognitionError = message;
  speechRecognitionEnded = true;
  elements.speechStatus.textContent = message;
}

function recognitionErrorMessage(error) {
  const messages = {
    "not-allowed": "المتصفح لم يسمح بالتعرف الصوتي المحلي. راجع إذن الميكروفون.",
    "service-not-allowed": "التعرف العربي غير متاح؛ استخدم التصحيح الكتابي أو استمع للتسجيل.",
    "language-not-supported": "حزمة التعرف العربي غير متاحة في هذا المتصفح.",
    "no-speech": "لم يلتقط المتصفح كلامًا واضحًا. جرّب التسجيل مرة أخرى.",
    network: "تعذر الاتصال بخدمة التعرف على الكلام.",
  };
  return messages[error] || "تعذر على المتصفح التعرف على الصوت. التسجيل محفوظ ويمكنك المحاولة مرة أخرى.";
}

function activateSpeechRecognition(recognition, localOnly) {
  speechRecognition = recognition;
  speechCheckLocalOnly = localOnly;
  speechRecognitionEnded = false;
  speechRecognitionError = "";
  recognition.lang = "ar-SA";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  if (localOnly) recognition.processLocally = true;

  recognition.addEventListener("result", (event) => {
    if (speechRecognition !== recognition) return;
    const finalSegments = [];
    for (let index = 0; index < event.results.length; index += 1) {
      const result = event.results[index];
      if (result.isFinal && result[0]?.transcript) finalSegments.push(result[0].transcript);
    }
    speechTranscriptText = finalSegments.join(" ").trim();
  });
  recognition.addEventListener("error", (event) => {
    if (speechRecognition !== recognition) return;
    speechRecognitionError = recognitionErrorMessage(event.error);
    if (localOnly && elements.onlineRecognitionConsent.checked
        && ["language-not-supported", "service-not-allowed", "network"].includes(event.error)) {
      speechRecognitionEnded = true;
      speechRecognition = null;
      startOnlineSpeechRecognition();
      return;
    }
    elements.speechStatus.textContent = speechRecognitionError;
  });
  recognition.addEventListener("end", () => {
    if (speechRecognition !== recognition) return;
    speechRecognitionEnded = true;
    if (audioCaptureFinished) finishSpeechCheck();
  });

  try {
    recognition.start();
    elements.speechStatus.textContent = localOnly
      ? "التصحيح المحلي بدأ. اقرأ النطاق كاملًا بوضوح ثم أوقف التسجيل."
      : "التصحيح عبر خدمة المتصفح بدأ؛ قد يُرسل الصوت للمعالجة عبر الإنترنت.";
    return true;
  } catch (error) {
    speechRecognition = null;
    speechRecognitionUnavailable(recognitionErrorMessage(error.name));
    return false;
  }
}

function startOnlineSpeechRecognition(Recognition = speechRecognitionConstructor()) {
  if (!elements.onlineRecognitionConsent.checked) {
    speechRecognitionUnavailable("التصحيح المحلي غير متاح الآن. فعّل خيار الإنترنت للتعرف الصوتي أو استخدم المراجعة الكتابية.");
    return false;
  }
  if (!Recognition) {
    speechRecognitionUnavailable("التعرف الصوتي غير مدعوم في هذا المتصفح.");
    return false;
  }
  let recognition;
  try { recognition = new Recognition(); } catch {
    speechRecognitionUnavailable("تعذر بدء خدمة التعرف الصوتي في هذا المتصفح.");
    return false;
  }
  return activateSpeechRecognition(recognition, false);
}

async function startLocalSpeechRecognition() {
  const Recognition = speechRecognitionConstructor();
  if (!Recognition) {
    return startOnlineSpeechRecognition();
  }

  let recognition;
  try {
    recognition = new Recognition();
  } catch {
    return startOnlineSpeechRecognition(Recognition);
  }
  if (!("processLocally" in recognition)) {
    return startOnlineSpeechRecognition(Recognition);
  }

  recognition.lang = "ar-SA";

  try {
    let availability = "unknown";
    if (typeof Recognition.available === "function") {
      availability = await Recognition.available({ langs: [recognition.lang], processLocally: true });
    }
    if (availability !== "available") {
      if (availability !== "unknown" && availability !== "downloadable") throw new Error("language-not-supported");
      if (typeof Recognition.install === "function") {
        elements.speechStatus.textContent = "بننزّل حزمة العربية للتصحيح المحلي؛ ده بيحصل مرة واحدة…";
        const installed = await Recognition.install({ langs: [recognition.lang] });
        if (!installed) throw new Error("language-not-supported");
      } else if (availability !== "unknown") {
        throw new Error("language-not-supported");
      }
    }
  } catch (error) {
    speechRecognition = null;
    speechRecognitionUnavailable(recognitionErrorMessage(error.message));
    return startOnlineSpeechRecognition(Recognition);
  }
  return activateSpeechRecognition(recognition, true);
}

function finishSpeechCheck() {
  if (speechCheckFinished || !audioCaptureFinished || !speechRecognitionEnded) return;
  speechCheckFinished = true;
  if (currentPracticeKey() !== recordingVerseKey) return;
  if (!speechTranscriptText) {
    elements.speechStatus.textContent = speechRecognitionError || "ما قدرش المتصفح يلتقط كلمات كفاية للتصحيح. اسمع التسجيل وجرّب مرة تانية.";
    elements.audioActions.hidden = false;
    return;
  }

  const { expectedLength, answerLength, matchedLetters, accuracy } = comparePracticeText(speechTranscriptText, true);
  if (!expectedLength || !answerLength) {
    elements.speechStatus.textContent = "ما قدرش المتصفح يكوّن نصًا واضحًا للتصحيح. جرّب مرة أخرى.";
    elements.audioActions.hidden = false;
    return;
  }

  const { gained } = savePracticeGrade(recordingVerseKey, accuracy, "audio");
  elements.speechResult.hidden = false;
  elements.speechScore.textContent = `${arabicNumber(accuracy)}٪`;
  elements.speechTranscript.textContent = speechTranscriptText;
  elements.speechFeedback.textContent = accuracy >= 90
    ? `ممتاز! طابقت ${arabicNumber(matchedLetters)} من ${arabicNumber(expectedLength)} حرفًا بعد تجاهل التشكيل.${gained ? ` أضفنا ${arabicNumber(gained)} نقاط.` : " حافظت على أفضل نتيجة لك."}`
    : `طابقت ${arabicNumber(matchedLetters)} من ${arabicNumber(expectedLength)} حرفًا بعد تجاهل التشكيل. استمع للمقطع وحاول النطاق مرة أخرى.${gained ? ` كسبت ${arabicNumber(gained)} نقطة.` : ""}`;
  elements.speechFeedback.className = `practice-feedback ${accuracy >= 90 ? "is-success" : "is-gentle"}`;
  elements.speechStatus.textContent = speechCheckLocalOnly
    ? "اكتمل التصحيح المحلي للتسجيل الحالي."
    : "اكتمل التصحيح عبر خدمة المتصفح للتسجيل الحالي.";
  elements.audioActions.hidden = true;
  elements.practiceReference.hidden = false;
  if (gained) showToast(`نتيجة التسميع +${arabicNumber(gained)} نقاط ✨`);
}

function checkWrittenAnswer() {
  const { expectedLength, answerLength, matchedLetters, accuracy } = comparePracticeText(elements.practiceAnswer.value);
  if (!expectedLength || !answerLength) {
    elements.practiceFeedback.textContent = "اكتب النطاق الأول، وبعدها أراجع إجابتك معاك.";
    elements.practiceFeedback.className = "practice-feedback is-gentle";
    elements.practiceFeedback.hidden = false;
    return;
  }

  const key = currentPracticeKey();
  const { gained } = savePracticeGrade(key, accuracy, "write");
  elements.practiceReference.hidden = false;
  elements.practiceFeedback.textContent = accuracy >= 90
    ? `ممتاز! دقتك ${arabicNumber(accuracy)}٪ — طابقت ${arabicNumber(matchedLetters)} من ${arabicNumber(expectedLength)} حرفًا بعد تجاهل التشكيل. ${gained ? `كسبت ${arabicNumber(gained)} نقاط!` : "احتفظت بأفضل نتيجتك."}`
    : `دقتك ${arabicNumber(accuracy)}٪ — طابقت ${arabicNumber(matchedLetters)} من ${arabicNumber(expectedLength)} حرفًا بعد تجاهل التشكيل. قارن إجابتك بالنطاق وحاول مرة تانية.${gained ? ` كسبت ${arabicNumber(gained)} نقطة.` : ""}`;
  elements.practiceFeedback.className = `practice-feedback ${accuracy >= 90 ? "is-success" : "is-gentle"}`;
  elements.practiceFeedback.hidden = false;
  if (gained) showToast(`أحسنت! +${arabicNumber(gained)} نقاط ✨`);
}

async function toggleAudioRecording() {
  if (mediaRecorder?.state === "recording") {
    mediaRecorder.stop();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    elements.recordingUnsupported.hidden = false;
    elements.recordingStatus.textContent = "لا يدعم هذا المتصفح تسجيل الصوت.";
    return;
  }
  elements.recordingUnsupported.hidden = true;
  recordingVerseKey = currentPracticeKey();
  speechTranscriptText = "";
  speechRecognitionError = "";
  speechRecognitionEnded = true;
  audioCaptureFinished = false;
  speechCheckFinished = false;
  elements.speechResult.hidden = true;
  elements.audioActions.hidden = true;
  elements.practiceSurah.disabled = true;
  elements.practiceFrom.disabled = true;
  elements.practiceTo.disabled = true;
  elements.practiceFullSurah.disabled = true;
  elements.recordToggle.disabled = true;
  elements.recordingStatus.textContent = "بنجهّز الميكروفون والتصحيح المحلي…";
  elements.recordToggle.textContent = "جار التجهيز…";
  try {
    await startLocalSpeechRecognition();
    recorderStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
      .find((type) => MediaRecorder.isTypeSupported?.(type));
    mediaRecorder = new MediaRecorder(recorderStream, mimeType ? { mimeType } : undefined);
    recordingChunks = [];
    mediaRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    mediaRecorder.addEventListener("stop", async () => {
      recorderStream?.getTracks().forEach((track) => track.stop());
      recorderStream = null;
      elements.practiceSurah.disabled = false;
      elements.practiceFrom.disabled = false;
      elements.practiceTo.disabled = false;
      elements.practiceFullSurah.disabled = false;
      elements.recordToggle.classList.remove("is-recording");
      elements.recordToggle.innerHTML = '<span aria-hidden="true">●</span> ابدأ التسجيل';
      const blob = new Blob(recordingChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      if (!blob.size) {
        elements.recordingStatus.textContent = "ما اتسجلش صوت. جرّب تاني.";
        audioCaptureFinished = true;
        if (speechRecognition && !speechRecognitionEnded) speechRecognition.abort();
        else finishSpeechCheck();
        return;
      }
      memoryProgress.audioReviewed[recordingVerseKey] = true;
      markPracticeDay();
      saveMemoryProgress();
      renderMemoryProgress();
      audioCaptureFinished = true;
      if (speechRecognition && !speechRecognitionEnded) {
        try { speechRecognition.stop(); } catch { speechRecognitionEnded = true; }
      }
      if (speechRecognitionEnded) finishSpeechCheck();
      if (currentPracticeKey() === recordingVerseKey) {
        renderRecordedBlob(blob);
        elements.recordingStatus.textContent = "التسجيل جاهز للاستماع.";
      }
      try {
        await storeRecording(recordingVerseKey, blob);
        if (currentPracticeKey() === recordingVerseKey) showToast("حفظنا تسجيلك على جهازك 🎙️");
      } catch {
        if (currentPracticeKey() === recordingVerseKey) {
          elements.recordingStatus.textContent = "التسجيل جاهز للاستماع، لكن المتصفح منع حفظه بعد إغلاق الصفحة.";
        }
      }
    }, { once: true });
    mediaRecorder.start();
    elements.recordToggle.disabled = false;
    elements.practiceSurah.disabled = true;
    elements.practiceFrom.disabled = true;
    elements.practiceTo.disabled = true;
    elements.practiceFullSurah.disabled = true;
    elements.recordToggle.classList.add("is-recording");
    elements.recordToggle.innerHTML = '<span aria-hidden="true">■</span> أوقف التسجيل';
    elements.recordingStatus.textContent = "بنسجّل دلوقتي… اضغط لإيقافه.";
  } catch {
    recorderStream?.getTracks().forEach((track) => track.stop());
    recorderStream = null;
    speechCheckFinished = true;
    if (speechRecognition && !speechRecognitionEnded) {
      try { speechRecognition.abort(); } catch { /* The local recognizer may already have stopped. */ }
    }
    speechRecognition = null;
    speechRecognitionEnded = true;
    audioCaptureFinished = true;
    elements.practiceSurah.disabled = false;
    elements.practiceFrom.disabled = false;
    elements.practiceTo.disabled = false;
    elements.practiceFullSurah.disabled = false;
    elements.recordToggle.disabled = false;
    elements.recordToggle.innerHTML = '<span aria-hidden="true">●</span> ابدأ التسجيل';
    elements.recordingStatus.textContent = "لم نتمكن من فتح الميكروفون. راجع إذن المتصفح وحاول مرة أخرى.";
  }
}

function gradeAudioRecitation(mastered) {
  const key = currentPracticeKey();
  if (!key) return;
  memoryProgress.audioReviewed[key] = true;
  let firstTime = false;
  elements.audioFeedback.className = `practice-feedback ${mastered ? "is-success" : "is-gentle"}`;
  if (mastered) {
    firstTime = !memoryProgress.audioMastered[key];
    memoryProgress.audioMastered[key] = true;
    if (firstTime) memoryProgress.points += 5;
    elements.audioFeedback.textContent = firstTime
      ? "ما شاء الله! سجّلنا إنك أتقنت النطاق وأضفنا ٥ نقاط."
      : "ما شاء الله، النطاق ده محسوب ضمن النطاقات المتقنة عندك.";
  } else {
    elements.audioFeedback.textContent = "ولا يهمك، المراجعة جزء من الحفظ. اسمع التسجيل وجرّب النطاق مرة تانية.";
  }
  markPracticeDay();
  saveMemoryProgress();
  renderMemoryProgress();
  elements.audioFeedback.hidden = false;
  if (firstTime) showToast("وسام إتقان جديد +٥ نقاط 🌟");
}

function clearTajweedHighlights() {
  if (!HIGHLIGHT_API_SUPPORTED) return;
  for (const rule of TAJWEED_CLASSES) CSS.highlights.delete(`tajweed-${rule}`);
  pendingTajweedHighlights.clear();
}

function queueTajweedHighlight(rule, textNode, start, end) {
  if (!pendingTajweedHighlights.has(rule)) pendingTajweedHighlights.set(rule, []);
  pendingTajweedHighlights.get(rule).push({ textNode, start, end });
}

function applyTajweedHighlights() {
  if (!HIGHLIGHT_API_SUPPORTED) return;
  for (const [rule, segments] of pendingTajweedHighlights) {
    const name = `tajweed-${rule}`;
    const highlight = CSS.highlights.get(name) || new Highlight();
    for (const segment of segments) {
      const range = document.createRange();
      range.setStart(segment.textNode, segment.start);
      range.setEnd(segment.textNode, segment.end);
      highlight.add(range);
    }
    CSS.highlights.set(name, highlight);
  }
  pendingTajweedHighlights.clear();
}

function quranDisplayText(text) {
  // Hide Quranic ornament and stop glyphs that render as circle placeholders in this font.
  return text
    .replace(/\u0672/g, "\u0670")
    .replace(/[\u06DE-\u06E0\u06EA-\u06ED]/g, "");
}

function isWaqfSign(character) {
  const codePoint = character.codePointAt(0);
  return (codePoint >= 0x06d6 && codePoint <= 0x06dd)
    || codePoint === 0x06de
    || (codePoint >= 0x06e9 && codePoint <= 0x06ed);
}

function setTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  elements.themeToggle.setAttribute("aria-pressed", String(dark));
  elements.themeToggle.setAttribute("aria-label", dark ? "تفعيل الوضع الفاتح" : "تفعيل الوضع الداكن");
  elements.themeLabel.textContent = dark ? "الوضع الفاتح" : "الوضع الداكن";
  elements.themeIcon.textContent = dark ? "☼" : "◐";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#171815" : "#f5f0e5";
  savePreference("mushaf-theme", dark ? "dark" : "light");
}

function isAttachedArabicMark(character) {
  const codePoint = character.codePointAt(0);
  if (isWaqfSign(character)) return false;
  // Tatweel is a visible extender, not a combining mark. Keeping it as its
  // own cluster lets a tajweed tag color the extender without coloring the
  // letter that it follows (for example the madd marker in مَـٰن).
  return (codePoint >= 0x064b && codePoint <= 0x065f)
    || codePoint === 0x0670
    || (codePoint >= 0x06d6 && codePoint <= 0x06dc)
    || (codePoint >= 0x06df && codePoint <= 0x06e3)
    || (codePoint >= 0x06e5 && codePoint <= 0x06e8)
    || (codePoint >= 0x06ea && codePoint <= 0x06ed);
}

const parsedTextMarkupRuns = new Map();
const PARSED_RUN_CACHE_LIMIT = 1200;
const INITIAL_RENDER_VERSES = 24;
const VERSE_RENDER_CHUNK = 16;

function parseTextMarkupRuns(markup) {
  markup = quranDisplayText(markup);
  const entries = [];
  const activeRules = [];
  const tokenPattern = /<tajweed\b[^>]*>|<\/tajweed>|<span class=end>[\s\S]*?<\/span>/g;
  let cursor = 0;
  let match;

  function addText(text) {
    for (const character of quranDisplayText(text)) {
      entries.push({ type: isWaqfSign(character) ? "waqf" : "character", character, rules: isWaqfSign(character) ? [] : [...activeRules] });
    }
  }

  while ((match = tokenPattern.exec(markup)) !== null) {
    if (match.index > cursor) addText(markup.slice(cursor, match.index));
    const token = match[0];
    if (token.startsWith("<tajweed class=") && token.endsWith(">")) {
      const className = token.slice(15, -1).replace(/["']/g, "");
      if (TAJWEED_CLASSES.has(className)) {
        activeRules.push(className);
      } else {
        addText(token);
      }
    } else if (token === "</tajweed>") {
      activeRules.pop();
    } else {
      entries.push({ type: "end", text: token.slice("<span class=end>".length, -"</span>".length) });
    }
    cursor = tokenPattern.lastIndex;
  }

  if (cursor < markup.length) addText(markup.slice(cursor));

  const clusters = [];
  for (const entry of entries) {
    if (entry.type === "end" || entry.type === "waqf") {
      clusters.push(entry);
      continue;
    }
    const previousCluster = clusters[clusters.length - 1];
    if (isAttachedArabicMark(entry.character) && previousCluster?.type === "text") {
      const cluster = previousCluster;
      cluster.text += entry.character;
      cluster.markRules.push(...entry.rules);
      continue;
    }
    const mark = isAttachedArabicMark(entry.character);
    clusters.push({
      type: "text",
      text: entry.character,
      baseRules: mark ? [] : entry.rules,
      markRules: mark ? entry.rules : [],
    });
  }

  for (let index = 0; index < clusters.length - 1; index += 1) {
    const cluster = clusters[index];
    const next = clusters[index + 1];
    if (cluster.type !== "text" || next.type !== "text" || !cluster.markRules.length || !next.baseRules.length) continue;
    const rulesOnNextLetter = new Set(next.baseRules);
    cluster.markRules = cluster.markRules.filter((rule) => !rulesOnNextLetter.has(rule));
  }

  const runs = [];
  for (const cluster of clusters) {
    if (cluster.type === "end" || cluster.type === "waqf") {
      runs.push(cluster);
      continue;
    }
    const rules = [...cluster.baseRules, ...cluster.markRules];
    const maddRule = rules.filter((name) => MADD_CLASSES.has(name)).pop();
    const rule = maddRule || cluster.baseRules[cluster.baseRules.length - 1] || cluster.markRules[cluster.markRules.length - 1] || null;
    const previous = runs[runs.length - 1];
    if (previous?.type === "text" && previous.rule === rule) previous.text += cluster.text;
    else runs.push({ type: "text", text: cluster.text, rule });
  }

  return runs;
}

function getTextMarkupRuns(markup) {
  const cached = parsedTextMarkupRuns.get(markup);
  if (cached) {
    parsedTextMarkupRuns.delete(markup);
    parsedTextMarkupRuns.set(markup, cached);
    return cached;
  }

  const runs = parseTextMarkupRuns(markup);
  parsedTextMarkupRuns.set(markup, runs);
  if (parsedTextMarkupRuns.size > PARSED_RUN_CACHE_LIMIT) {
    parsedTextMarkupRuns.delete(parsedTextMarkupRuns.keys().next().value);
  }
  return runs;
}

function prewarmNextSurah(surahId) {
  const generation = ++prewarmGeneration;
  const nextVerses = versesBySurah.get(surahId + 1);
  if (!nextVerses?.length) return;

  let index = 0;
  function warm(deadline = null) {
    if (generation !== prewarmGeneration) return;
    let processed = 0;
    while (index < nextVerses.length && processed < 8) {
      if (deadline && processed > 0 && deadline.timeRemaining() < 4) break;
      getTextMarkupRuns(nextVerses[index].text_uthmani_tajweed);
      index += 1;
      processed += 1;
    }
    if (index < nextVerses.length) schedule();
  }

  function schedule() {
    if ("requestIdleCallback" in window) window.requestIdleCallback(warm, { timeout: 1200 });
    else window.setTimeout(() => warm(), 30);
  }

  schedule();
}

function observeReadingProgress() {
  if (!("IntersectionObserver" in window)) return;
  readingProgressObserver?.disconnect();
  readingProgressObserver = new IntersectionObserver((entries) => {
    const visibleVerses = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => Math.abs(a.boundingClientRect.top - window.innerHeight * 0.43)
        - Math.abs(b.boundingClientRect.top - window.innerHeight * 0.43));
    const verseKey = visibleVerses[0]?.target?.dataset.key;
    if (verseKey) savePreference("mushaf-last-read", verseKey);
  }, { rootMargin: "-38% 0px -52% 0px", threshold: 0 });

  for (const verse of elements.text.querySelectorAll(".verse")) readingProgressObserver.observe(verse);
}

function decodeTextMarkup(markup, options = {}) {
  const fragment = document.createDocumentFragment();
  const runs = getTextMarkupRuns(markup);

  if (HIGHLIGHT_API_SUPPORTED) {
    let textBuffer = "";
    const textRuns = [];

    function flushTextBuffer() {
      if (!textBuffer) return;
      const textNode = document.createTextNode(textBuffer);
      fragment.append(textNode);
      let offset = 0;
      for (const run of textRuns) {
        if (run.rule) queueTajweedHighlight(run.rule, textNode, offset, offset + run.text.length);
        offset += run.text.length;
      }
      textBuffer = "";
      textRuns.length = 0;
    }

    for (const run of runs) {
      if (run.type === "text") {
        textBuffer += run.text;
        textRuns.push(run);
        continue;
      }

      flushTextBuffer();
      if (run.type === "end") {
        const marker = document.createElement("span");
        marker.className = options.hideEnd ? "ayah-number visually-hidden" : "ayah-number";
        marker.textContent = run.text;
        fragment.append(marker);
      } else {
        const sign = document.createElement("span");
        sign.className = "waqf-sign";
        sign.textContent = run.character;
        fragment.append(sign);
      }
    }
    flushTextBuffer();
    return fragment;
  }

  for (const run of runs) {
    if (run.type === "end") {
      const marker = document.createElement("span");
      marker.className = options.hideEnd ? "ayah-number visually-hidden" : "ayah-number";
      marker.textContent = run.text;
      fragment.append(marker);
    } else if (run.type === "waqf") {
      const sign = document.createElement("span");
      sign.className = "waqf-sign";
      sign.textContent = run.character;
      fragment.append(sign);
    } else if (run.rule) {
      const span = document.createElement("span");
      span.className = `rule ${run.rule}`;
      span.textContent = run.text;
      fragment.append(span);
    } else {
      fragment.append(document.createTextNode(run.text));
    }
  }
  return fragment;
}

function renderSurahList() {
  elements.list.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const chapter of chapters) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "surah-item";
    button.dataset.surah = chapter.id;
    button.setAttribute("role", "listitem");
    button.setAttribute("aria-current", String(chapter.id === activeSurah ? "page" : "false"));

    const number = document.createElement("span");
    number.className = "surah-number";
    const numberValue = document.createElement("span");
    numberValue.textContent = arabicNumber(chapter.id);
    number.append(numberValue);

    const name = document.createElement("span");
    name.className = "surah-name";
    name.textContent = chapter.name_arabic;

    const count = document.createElement("span");
    count.className = "surah-count";
    count.textContent = `${arabicNumber(chapter.verses_count)} آية`;

    button.append(number, name, count);
    button.addEventListener("click", () => {
      selectSurah(chapter.id);
      closeMobilePanel();
    });
    fragment.append(button);
  }
  elements.list.append(fragment);
}

function renderVerse(verse) {
  const wrapper = document.createElement("span");
  wrapper.className = "verse";
  wrapper.id = `verse-${verse.verse_key.replace(":", "-")}`;
  wrapper.dataset.key = verse.verse_key;
  wrapper.append(decodeTextMarkup(verse.text_uthmani_tajweed));
  return wrapper;
}

function renderVerseRange(chapterVerses, start, end, prepend = false) {
  const fragment = document.createDocumentFragment();
  const rendered = [];
  for (let index = start; index < end; index += 1) {
    const verse = renderVerse(chapterVerses[index]);
    rendered.push(verse);
    fragment.append(verse, document.createTextNode(" "));
  }
  if (prepend) elements.text.prepend(fragment);
  else elements.text.append(fragment);
  if (readingProgressObserver) {
    for (const verse of rendered) readingProgressObserver.observe(verse);
  }
  applyTajweedHighlights();
}

function scheduleRemainingVerses(generation) {
  if (renderedVerseEndIndex >= activeChapterVerses.length) return;
  const renderNext = () => {
    if (generation !== surahRenderGeneration || renderedVerseEndIndex >= activeChapterVerses.length) return;
    const start = renderedVerseEndIndex;
    const end = Math.min(start + VERSE_RENDER_CHUNK, activeChapterVerses.length);
    renderVerseRange(activeChapterVerses, start, end);
    renderedVerseEndIndex = end;
    scheduleRemainingVerses(generation);
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(renderNext, { timeout: 700 });
  else window.setTimeout(renderNext, 16);
}

function loadPreviousVerseChunk() {
  if (renderedVerseStartIndex <= 0) return;
  const start = Math.max(0, renderedVerseStartIndex - VERSE_RENDER_CHUNK);
  const oldTop = elements.text.getBoundingClientRect().top;
  renderVerseRange(activeChapterVerses, start, renderedVerseStartIndex, true);
  renderedVerseStartIndex = start;
  elements.previousVerseSentinel.hidden = start === 0;
  const shift = elements.text.getBoundingClientRect().top - oldTop;
  if (document.body.classList.contains("reader-zoom")) elements.shell.scrollTop += shift;
  else window.scrollBy(0, shift);
}

function observePreviousVerses() {
  previousVerseObserver?.disconnect();
  if (!("IntersectionObserver" in window)) return;
  previousVerseObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) loadPreviousVerseChunk();
  }, { rootMargin: "120px 0px 0px 0px", threshold: 0 });
  previousVerseObserver.observe(elements.previousVerseSentinel);
}

function renderSurah(surahId, focusAyah = null) {
  if (mediaRecorder?.state === "recording") mediaRecorder.stop();
  const chapter = chapters.find((item) => item.id === surahId);
  if (!chapter) return;
  clearTajweedHighlights();
  const generation = ++surahRenderGeneration;
  readingProgressObserver?.disconnect();
  readingProgressObserver = null;
  activeSurah = chapter.id;
  elements.surahJump.value = String(chapter.id);
  const chapterVerses = versesBySurah.get(chapter.id) || [];
  const targetAyah = focusAyah && chapterVerses.some((verse) => verse.verse_key === `${chapter.id}:${focusAyah}`)
    ? Number(focusAyah)
    : null;
  elements.practiceSurah.value = String(chapter.id);
  populatePracticeRange(chapterVerses, targetAyah || 1);
  savePreference("mushaf-last-read", `${chapter.id}:${targetAyah || 1}`);

  elements.title.textContent = chapter.name_arabic;
  elements.details.textContent = `السورة ${arabicNumber(chapter.id)} من ١١٤ · ${arabicNumber(chapter.verses_count)} آيات`;
  elements.location.textContent = `القرآن الكريم · ${chapter.name_arabic}`;
  elements.text.replaceChildren();
  activeChapterVerses = chapterVerses;
  const requestedIndex = targetAyah ? targetAyah - 1 : 0;
  renderedVerseStartIndex = Math.max(0, requestedIndex - Math.floor(INITIAL_RENDER_VERSES / 2));
  renderedVerseEndIndex = Math.min(renderedVerseStartIndex + INITIAL_RENDER_VERSES, chapterVerses.length);
  elements.previousVerseSentinel.hidden = renderedVerseStartIndex === 0;

  elements.bismillah.replaceChildren();
  elements.bismillah.hidden = !chapter.bismillah_pre;
  if (chapter.bismillah_pre) {
    const firstVerseMarkup = verses[0].text_uthmani_tajweed.replace(/<span class=end>[\s\S]*?<\/span>/, "").trim();
    elements.bismillah.append(decodeTextMarkup(firstVerseMarkup, { hideEnd: true }));
  }
  renderVerseRange(chapterVerses, renderedVerseStartIndex, renderedVerseEndIndex);

  for (const item of elements.list.querySelectorAll(".surah-item")) {
    item.setAttribute("aria-current", String(Number(item.dataset.surah) === chapter.id ? "page" : "false"));
  }
  elements.previous.disabled = chapter.id === 1;
  elements.next.disabled = chapter.id === 114;
  elements.loading.hidden = true;
  elements.error.hidden = true;
  const targetHash = targetAyah ? `#verse-${chapter.id}-${targetAyah}` : "";
  if (window.location.protocol !== "file:") {
    try { history.replaceState(null, "", `?surah=${chapter.id}${targetHash}`); } catch { /* Navigation still works without a URL update. */ }
  }
  if (document.body.classList.contains("reader-zoom")) elements.shell.scrollTo({ top: 0, behavior: "auto" });
  else window.scrollTo({ top: 0, behavior: "auto" });
  requestAnimationFrame(() => {
    observeReadingProgress();
    observePreviousVerses();
    if (targetAyah) {
      document.querySelector(`#verse-${chapter.id}-${targetAyah}`)?.scrollIntoView({ block: "center", behavior: "auto" });
    }
  });
  scheduleRemainingVerses(generation);
  prewarmNextSurah(chapter.id);
}

function selectSurah(surahId, focusAyah = null) {
  renderSurah(surahId, focusAyah);
}

function stripMarkup(text) {
  return quranDisplayText(text.replace(/<[^>]*>/g, ""));
}

function normalizeArabic(text) {
  return text
    .replace(/[\u064B-\u065F\u06D6-\u06ED]/g, "")
    .replace(/[\u0670\u0672]/g, "ا")
    .replace(/[أإآٱٲ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ـ/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function updateSearchResults() {
  const query = normalizeArabic(elements.search.value);
  elements.searchResults.replaceChildren();
  if (query.length < 2) {
    elements.searchResults.hidden = true;
    return;
  }

  const matches = [];
  for (const verse of verses) {
    if (normalizeArabic(stripMarkup(verse.text_uthmani_tajweed)).includes(query)) {
      matches.push(verse);
      if (matches.length === 30) break;
    }
  }

  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "no-results";
    empty.textContent = "لا توجد نتائج";
    elements.searchResults.append(empty);
  } else {
    for (const verse of matches) {
      const [surahId, ayah] = verse.verse_key.split(":").map(Number);
      const chapter = chapters[surahId - 1];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-result";
      const reference = document.createElement("span");
      reference.className = "result-reference";
      reference.textContent = `${chapter.name_arabic} · آية ${arabicNumber(ayah)}`;
      const snippet = document.createElement("span");
      snippet.className = "result-snippet";
      snippet.textContent = stripMarkup(verse.text_uthmani_tajweed);
      button.append(reference, snippet);
      button.addEventListener("click", () => {
        elements.searchResults.hidden = true;
        elements.search.value = "";
        selectSurah(surahId, ayah);
      });
      elements.searchResults.append(button);
    }
  }
  elements.searchResults.hidden = false;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 1800);
}

function hideInstallButton() {
  elements.installButton.hidden = true;
}

function showInstallHelp() {
  const isAppleMobile = /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  elements.installHelpMessage.textContent = isAppleMobile
    ? "اضغط زر المشاركة في المتصفح، ثم اختر «إضافة إلى الشاشة الرئيسية»."
    : "افتح قائمة المتصفح، ثم اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». يلزم فتح الموقع عبر HTTPS.";
  elements.installHelp.showModal();
}

function closeMobilePanel() {
  elements.panel.classList.remove("open");
  elements.mobileChapters.setAttribute("aria-expanded", "false");
}

function setFontSize(size) {
  const safeSize = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, size));
  document.documentElement.style.setProperty("--quran-size", `${safeSize}px`);
  elements.size.textContent = arabicNumber(safeSize);
  savePreference("mushaf-font-size", String(safeSize));
}

async function setReaderZoom(enabled, exitBrowserFullscreen = true) {
  if (enabled) {
    scrollBeforeZoom = window.scrollY;
    elements.searchResults.hidden = true;
  }
  document.body.classList.toggle("reader-zoom", enabled);
  document.body.classList.remove("reader-controls-hidden");
  elements.readerControls.inert = false;
  if (enabled) {
    document.body.classList.remove("color-key-hidden");
    elements.colorKeyToggle.setAttribute("aria-expanded", "true");
    elements.colorKeyToggle.setAttribute("aria-label", "إخفاء مفتاح الألوان");
    elements.colorKeyToggle.title = "إخفاء مفتاح الألوان";
  }
  elements.zoomToggle.setAttribute("aria-pressed", String(enabled));
  elements.zoomToggle.setAttribute("aria-label", enabled ? "إنهاء وضع ملء الشاشة" : "عرض المصحف بملء الشاشة");
  elements.zoomLabel.textContent = enabled ? "إنهاء ملء الشاشة" : "ملء الشاشة";
  elements.zoomIcon.textContent = enabled ? "×" : "⛶";
  if (enabled) {
    elements.shell.scrollTo({ top: 0, behavior: "auto" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  else window.scrollTo({ top: scrollBeforeZoom, behavior: "auto" });

  if (enabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    try { await document.documentElement.requestFullscreen(); } catch { /* Keep the expanded reading layout if native fullscreen is unavailable. */ }
  } else if (!enabled && exitBrowserFullscreen && document.fullscreenElement && document.exitFullscreen) {
    try { await document.exitFullscreen(); } catch { /* The reading layout has already closed. */ }
  }
}

function init() {
  try {
    const quranData = window.QURAN_DATA;
    const chapterData = window.CHAPTERS_DATA;
    if (!quranData?.verses?.length || !chapterData?.chapters?.length) throw new Error("بيانات المصحف غير موجودة");
    verses = quranData.verses;
    indexVersesBySurah();
    chapters = chapterData.chapters;
    loadMemoryProgress();
    renderMemoryProgress();
    populatePracticeSurahs();
    renderSurahList();
    const params = new URLSearchParams(window.location.search);
    const requestedSurah = Number(params.get("surah"));
    const explicitSurah = chapters.some((chapter) => chapter.id === requestedSurah);
    const savedLocation = readPreference("mushaf-last-read")?.match(/^(\d+):(\d+)$/);
    const savedSurah = savedLocation ? Number(savedLocation[1]) : null;
    const initialSurah = explicitSurah
      ? requestedSurah
      : chapters.some((chapter) => chapter.id === savedSurah) ? savedSurah : DEFAULT_SURAH;
    const requestedAyah = window.location.hash.match(/^#verse-\d+-(\d+)$/)?.[1];
    const savedAyah = savedSurah === initialSurah && savedLocation ? Number(savedLocation[2]) : null;
    renderSurah(initialSurah, requestedAyah ? Number(requestedAyah) : savedAyah);
  } catch (error) {
    console.error(error);
    elements.loading.hidden = true;
    elements.error.hidden = false;
    elements.location.textContent = "المصحف غير جاهز";
  }
}

function registerPwaServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const localDevelopment = window.location.protocol === "http:"
    && ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (window.location.protocol !== "https:" && !localDevelopment) return;

  const register = () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(register, { timeout: 2500 });
  else window.setTimeout(register, 1000);
}

elements.search.addEventListener("input", updateSearchResults);
elements.search.addEventListener("keydown", (event) => {
  if (event.key === "Enter") elements.searchResults.querySelector(".search-result")?.click();
  if (event.key === "Escape") elements.searchResults.hidden = true;
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-box") && !event.target.closest(".search-results")) elements.searchResults.hidden = true;
});
elements.themeToggle.addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});
elements.installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    showInstallHelp();
    return;
  }
  const installPrompt = deferredInstallPrompt;
  deferredInstallPrompt = null;
  try {
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") hideInstallButton();
  } catch {
    showInstallHelp();
  }
});
elements.installHelp.addEventListener("click", (event) => {
  if (event.target === elements.installHelp) elements.installHelp.close();
});
document.querySelector("#install-help-close").addEventListener("click", () => elements.installHelp.close());
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  hideInstallButton();
  showToast("تم تثبيت المصحف على جهازك");
});
if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) hideInstallButton();
elements.surahJump.addEventListener("change", () => selectSurah(Number(elements.surahJump.value), 1));
elements.practiceSurah.addEventListener("change", () => {
  selectSurah(Number(elements.practiceSurah.value), 1);
});
elements.practiceFrom.addEventListener("change", () => {
  if (Number(elements.practiceTo.value) < Number(elements.practiceFrom.value)) {
    elements.practiceTo.value = elements.practiceFrom.value;
  }
  resetPracticePanel();
});
elements.practiceTo.addEventListener("change", () => {
  if (Number(elements.practiceFrom.value) > Number(elements.practiceTo.value)) {
    elements.practiceFrom.value = elements.practiceTo.value;
  }
  resetPracticePanel();
});
elements.practiceFullSurah.addEventListener("click", () => {
  elements.practiceFrom.value = elements.practiceFrom.options[0]?.value || "1";
  elements.practiceTo.value = elements.practiceTo.options[elements.practiceTo.options.length - 1]?.value || "1";
  resetPracticePanel();
});
elements.writeTab.addEventListener("click", () => setPracticeMode("write"));
elements.audioTab.addEventListener("click", () => setPracticeMode("audio"));
elements.practiceReveal.addEventListener("click", () => {
  const revealing = elements.practiceReference.hidden;
  elements.practiceReference.hidden = !revealing;
  elements.practiceReveal.setAttribute("aria-pressed", String(revealing));
  elements.practiceReveal.textContent = revealing ? "إخفاء النطاق" : "إظهار النطاق";
});
elements.practiceCheck.addEventListener("click", checkWrittenAnswer);
elements.practiceAnswer.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") checkWrittenAnswer();
});
elements.recordToggle.addEventListener("click", toggleAudioRecording);
elements.audioReviewAgain.addEventListener("click", () => gradeAudioRecitation(false));
elements.audioMarkMastered.addEventListener("click", () => gradeAudioRecitation(true));
elements.zoomToggle.addEventListener("click", () => {
  setReaderZoom(!document.body.classList.contains("reader-zoom"));
});
elements.colorKeyToggle.addEventListener("click", () => {
  const hidden = document.body.classList.toggle("color-key-hidden");
  const label = hidden ? "إظهار مفتاح الألوان" : "إخفاء مفتاح الألوان";
  elements.colorKeyToggle.setAttribute("aria-expanded", String(!hidden));
  elements.colorKeyToggle.setAttribute("aria-label", label);
  elements.colorKeyToggle.title = label;
});
elements.shell.addEventListener("scroll", () => {
  if (!document.body.classList.contains("reader-zoom")) return;
  const hideControls = elements.shell.scrollTop > 24;
  document.body.classList.toggle("reader-controls-hidden", hideControls);
  elements.readerControls.inert = hideControls;
}, { passive: true });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("reader-zoom")) setReaderZoom(false);
  if (event.altKey || event.ctrlKey || event.metaKey
      || event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
  if (event.key === "ArrowLeft" && activeSurah > 1) {
    event.preventDefault();
    selectSurah(activeSurah - 1);
  } else if (event.key === "ArrowRight" && activeSurah < 114) {
    event.preventDefault();
    selectSurah(activeSurah + 1);
  }
});
const mushafSwipeArea = document.querySelector(".mushaf-page");
mushafSwipeArea.addEventListener("touchstart", (event) => {
  if (event.touches.length !== 1 || event.target.closest("button, a, input, select, textarea")) {
    touchStartPoint = null;
    return;
  }
  touchStartPoint = { x: event.touches[0].clientX, y: event.touches[0].clientY };
}, { passive: true });
mushafSwipeArea.addEventListener("touchend", (event) => {
  if (!touchStartPoint || event.changedTouches.length !== 1) return;
  const deltaX = event.changedTouches[0].clientX - touchStartPoint.x;
  const deltaY = event.changedTouches[0].clientY - touchStartPoint.y;
  touchStartPoint = null;
  if (Math.abs(deltaX) < 64 || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) return;
  // Move forward in the surah list when the finger travels to the right.
    const swipeRight = deltaX > 0;
  if (!swipeRight && activeSurah < 114) selectSurah(activeSurah + 1);
  else if (swipeRight && activeSurah > 1) selectSurah(activeSurah - 1);
}, { passive: true });
mushafSwipeArea.addEventListener("touchcancel", () => { touchStartPoint = null; }, { passive: true });
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("reader-zoom")) setReaderZoom(false, false);
});
elements.previous.addEventListener("click", () => selectSurah(Math.max(1, activeSurah - 1)));
elements.next.addEventListener("click", () => selectSurah(Math.min(114, activeSurah + 1)));
document.querySelector("#smaller-text").addEventListener("click", () => {
  const current = Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue("--quran-size"), 10) || 32;
  setFontSize(current - 2);
});
document.querySelector("#larger-text").addEventListener("click", () => {
  const current = Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue("--quran-size"), 10) || 32;
  setFontSize(current + 2);
});
elements.mobileChapters.addEventListener("click", () => {
  const isOpen = elements.panel.classList.toggle("open");
  elements.mobileChapters.setAttribute("aria-expanded", String(isOpen));
});

setTheme(readPreference("mushaf-theme") === "dark" ? "dark" : "light");
const savedSize = Number(readPreference("mushaf-font-size"));
if (Number.isFinite(savedSize) && savedSize >= FONT_SIZE_MIN && savedSize <= FONT_SIZE_MAX) setFontSize(savedSize);

init();
registerPwaServiceWorker();
