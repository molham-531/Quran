import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  browserLocalPersistence, createUserWithEmailAndPassword, getAuth, GoogleAuthProvider,
  onAuthStateChanged, reload, sendEmailVerification, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, signOut, type User,
} from 'firebase/auth'
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore'
import {
  getBlob, getDownloadURL, getMetadata, getStorage, ref, uploadBytes,
} from 'firebase/storage'

export type SavedProgress = {
  ayahs: { surah: number; ayah: number }[]
  lastRead?: { browseMode: 'surah' | 'page' | 'juz'; browseId: number; surah: number; ayah: number }
}

export type AccountAudioTrack = { audioUrl: string; ayahs: [number, number, number][] }
export type AccountAudioState = 'device' | 'cloud' | 'none'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCpBWzFCHRvtwwdC88WHtrQgq3vo48C8oQ',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'quran-1bc60.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'quran-1bc60',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'quran-1bc60.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '495017535708',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:495017535708:web:36f7f8aa7587cb6da72c19',
}

const requiredConfig = ['apiKey', 'authDomain', 'projectId', 'appId'] as const
export const missingFirebaseConfig = requiredConfig.filter((key) => !config[key])
export const firebaseConfigured = missingFirebaseConfig.length === 0
export const firebaseApp = firebaseConfigured ? (getApps().length ? getApp() : initializeApp(config)) : null
export const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null
export const firestore = firebaseApp ? getFirestore(firebaseApp) : null
export const firebaseStorage = firebaseApp && config.storageBucket ? getStorage(firebaseApp) : null

export function keepAuthOnDevice() {
  return firebaseAuth ? setPersistence(firebaseAuth, browserLocalPersistence) : Promise.resolve()
}

export { createUserWithEmailAndPassword, GoogleAuthProvider, onAuthStateChanged, reload, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut }
export type { User }

const emptyProgress: SavedProgress = { ayahs: [] }
const progressPath = (uid: string) => doc(firestore!, 'users', uid, 'app', 'progress')
const audioTrackPath = (uid: string, edition: string, surah: number) => doc(firestore!, 'users', uid, 'audioTracks', `${safeEdition(edition)}-${surah}`)
const audioFilePath = (uid: string, edition: string, surah: number) => {
  if (!firebaseStorage) throw Object.assign(new Error('Firebase Storage is not configured'), { code: 'storage/bucket-not-found' })
  return ref(firebaseStorage, `users/${uid}/audio/${safeEdition(edition)}/${surah}.mp3`)
}
const localProgressKey = (uid: string) => `ward:progress:${uid}`
const localAudioKey = (uid: string, edition: string, surah: number) => `ward:offline-audio:${uid}:${edition}:${surah}`

function safeEdition(edition: string) {
  return edition.replace(/[^a-z0-9_-]/giu, '_')
}

function readProgress(key: string): SavedProgress | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<SavedProgress>
    return { ayahs: Array.isArray(value.ayahs) ? value.ayahs : [], ...(value.lastRead ? { lastRead: value.lastRead } : {}) }
  } catch { return null }
}

export async function loadUserProgress(uid: string): Promise<SavedProgress> {
  const scoped = readProgress(localProgressKey(uid))
  const legacy = scoped ? null : readProgress('ward:progress')
  try {
    const snapshot = await getDoc(progressPath(uid))
    if (snapshot.exists()) {
      const value = snapshot.data() as Partial<SavedProgress>
      const progress = { ayahs: Array.isArray(value.ayahs) ? value.ayahs : [], ...(value.lastRead ? { lastRead: value.lastRead } : {}) }
      localStorage.setItem(localProgressKey(uid), JSON.stringify(progress))
      return progress
    }
    const initial = scoped ?? legacy ?? emptyProgress
    if (scoped || legacy) await saveUserProgress(uid, initial)
    if (legacy) localStorage.removeItem('ward:progress')
    return initial
  } catch {
    return scoped ?? legacy ?? emptyProgress
  }
}

export async function saveUserProgress(uid: string, progress: SavedProgress) {
  const stored = { ayahs: progress.ayahs, ...(progress.lastRead ? { lastRead: progress.lastRead } : {}), updatedAt: serverTimestamp() }
  await setDoc(progressPath(uid), stored, { merge: true })
}

export async function loadAccountAudioTrack(uid: string, edition: string, surah: number): Promise<AccountAudioTrack | null> {
  try {
    const snapshot = await getDoc(audioTrackPath(uid, edition, surah))
    if (!snapshot.exists()) return null
    const value = snapshot.data() as Partial<AccountAudioTrack>
    if (!value.audioUrl || !Array.isArray(value.ayahs)) return null
    return value as AccountAudioTrack
  } catch { return null }
}

export async function saveAccountAudioTrack(uid: string, edition: string, surah: number, track: AccountAudioTrack) {
  await setDoc(audioTrackPath(uid, edition, surah), { ...track, updatedAt: serverTimestamp() }, { merge: true })
}

async function cachedAudio(url: string) {
  if (!('caches' in window)) throw new Error('متصفحك لا يدعم حفظ الصوت')
  const cache = await caches.open('ward-audio-v1')
  const key = new Request(url, { method: 'GET' })
  return { cache, key, response: await cache.match(key) }
}

export async function getAccountAudioState(uid: string, surah: number, edition: string): Promise<AccountAudioState> {
  let audioIsOnDevice = false
  try {
    const url = localStorage.getItem(localAudioKey(uid, edition, surah))
    if (url && (await cachedAudio(url)).response) audioIsOnDevice = true
  } catch { /* Continue to check the cloud copy when local storage is unavailable. */ }
  try {
    await getMetadata(audioFilePath(uid, edition, surah))
    return 'cloud'
  } catch (error) {
    if ((error as { code?: string })?.code !== 'storage/object-not-found' && audioIsOnDevice) return 'device'
    return audioIsOnDevice ? 'device' : 'none'
  }
}

export async function getAccountAudioUrl(uid: string, surah: number, edition: string): Promise<string | null> {
  return getAccountAudioPlaybackUrl(uid, surah, edition)
}

/** Prefer the on-device copy; download a cloud copy once and cache it for later offline playback. */
async function getAccountAudioPlaybackUrl(uid: string, surah: number, edition: string): Promise<string | null> {
  try {
    const cachedUrl = localStorage.getItem(localAudioKey(uid, edition, surah))
    if (cachedUrl) {
      const { response } = await cachedAudio(cachedUrl)
      if (response && response.type !== 'opaque') return URL.createObjectURL(await response.blob())
    }
  } catch { /* Fall through to the account copy when local storage is unavailable. */ }

  try {
    const file = audioFilePath(uid, edition, surah)
    const cloudUrl = await getDownloadURL(file)
    const blob = await getBlob(file)
    const { cache, key } = await cachedAudio(cloudUrl)
    await cache.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } }))
    localStorage.setItem(localAudioKey(uid, edition, surah), cloudUrl)
    return URL.createObjectURL(blob)
  } catch {
    return getAccountAudioUrl(uid, surah, edition)
  }
}

/** Keep one authenticated copy in Firebase Storage and cache a local copy for offline playback. */
export async function saveAudioForAccount(
  uid: string,
  url: string,
  surah: number,
  edition: string,
  options: { cacheLocally?: boolean } = {},
): Promise<'uploaded' | 'restored'> {
  const maxAudioBytes = 150 * 1024 * 1024
  const localCache = options.cacheLocally === false ? null : await cachedAudio(url)
  const file = audioFilePath(uid, edition, surah)
  let cloudExists = true
  try { await getMetadata(file) } catch (error) {
    if ((error as { code?: string })?.code === 'storage/object-not-found') cloudExists = false
    else throw error
  }

  if (cloudExists) {
    if (localCache && (!localCache.response || localCache.response.type === 'opaque')) {
      const blob = await getBlob(file)
      await localCache.cache.put(localCache.key, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } }))
    }
    if (localCache) {
      localStorage.setItem(localAudioKey(uid, edition, surah), url)
    }
    return 'restored'
  }

  let blob: Blob
  if (localCache?.response && localCache.response.type !== 'opaque') blob = await localCache.response.blob()
  else {
    const response = await fetch(url, { mode: 'cors', cache: 'reload' })
    if (!response.ok) throw new Error(`تعذّر جلب ملف الصوت (${response.status})`)
    const contentLength = Number(response.headers.get('Content-Length'))
    if (contentLength >= maxAudioBytes) {
      void response.body?.cancel()
      throw Object.assign(new Error('ملف التلاوة أكبر من الحد المسموح للتخزين السحابي.'), { code: 'storage/file-too-large' })
    }
    blob = await response.blob()
  }
  if (blob.size >= maxAudioBytes) throw Object.assign(new Error('ملف التلاوة أكبر من الحد المسموح للتخزين السحابي.'), { code: 'storage/file-too-large' })
  await uploadBytes(file, blob, { contentType: blob.type || 'audio/mpeg' })
  if (localCache) {
    await localCache.cache.put(localCache.key, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } }))
    localStorage.setItem(localAudioKey(uid, edition, surah), url)
  }
  return 'uploaded'
}
