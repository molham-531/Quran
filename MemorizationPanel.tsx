import { BookOpen, Check, CircleHelp, CloudDownload, CloudOff, Eye, EyeOff, Headphones, LoaderCircle, Mic, MicOff, Repeat2, Sparkles, UserRound } from 'lucide-react'
import type { ViewMode } from './types'

type AudioCloudState = 'guest' | 'checking' | 'available' | 'device' | 'cloud' | 'saving' | 'error' | 'too-large' | 'unavailable'

type Props = {
  mode: ViewMode
  onMode: (mode: ViewMode) => void
  start: number
  end: number
  max: number
  onRange: (start: number, end: number) => void
  repeat: number
  onRepeat: (value: number) => void
  reciter: string
  onReciter: (value: string) => void
  playing: boolean
  preparing: boolean
  siteAudioIncluded: boolean
  audioSurahName: string
  audioAvailable: boolean
  signedIn: boolean
  audioCloudState: AudioCloudState
  fullQuranSave: { status: 'idle' | 'saving' | 'paused' | 'complete' | 'error'; edition: string; completed: number; skipped: number; message?: string }
  onSaveAudio: () => void
  onSaveFullQuran: () => void
  onStopFullQuranSave: () => void
  onSignIn: () => void
  onPlay: () => void
  onPlaySurah: () => void
  onStop: () => void
  mask: 'all' | 'first' | 'random'
  onMask: (value: 'all' | 'first' | 'random') => void
  listening: boolean
  onListen: () => void
  onListenOnline: () => void
  transcript: string
  spokenWords: { text: string; correct: boolean }[]
  speechError: string
  speechRemoteAvailable: boolean
}

export const reciters = [
  { value: 'ar.husary', label: 'محمود خليل الحصري' },
  { value: 'ar.minshawi', label: 'محمد صديق المنشاوي - مرتل' },
  { value: 'ar.abdulbasit', label: 'عبد الباسط عبد الصمد' },
]

export default function MemorizationPanel(props: Props) {
  const fullQuranSave = props.fullQuranSave.edition === props.reciter ? props.fullQuranSave : null
  return (
    <section className="card practice-card">
      <div className="practice-heading">
        <div className="practice-icon"><Sparkles size={19} /></div>
        <div>
          <span className="eyebrow">خطوة صغيرة كل يوم</span>
          <h2>الحفظ والتسميع</h2>
        </div>
      </div>
      <div className="practice-tabs" role="tablist" aria-label="أوضاع القراءة">
        <button role="tab" aria-selected={props.mode === 'reading'} className={props.mode === 'reading' ? 'selected' : ''} onClick={() => props.onMode('reading')}><BookOpen size={15} /> قراءة</button>
        <button role="tab" aria-selected={props.mode === 'memorize'} className={props.mode === 'memorize' ? 'selected' : ''} onClick={() => props.onMode('memorize')}><Repeat2 size={15} /> حفظ</button>
        <button role="tab" aria-selected={props.mode === 'selftest'} className={props.mode === 'selftest' ? 'selected' : ''} onClick={() => props.onMode('selftest')}><CircleHelp size={15} /> تسميع</button>
      </div>

      {props.mode === 'memorize' && <div className="practice-content">
        <p className="practice-hint">حدّد الآيات؛ تُتلى متتابعة حتى نهاية المدى، أو شغّل السورة كاملة.</p>
        <div className="range-fields">
          <label>من آية<input type="number" min={1} max={props.max} value={props.start} onChange={(event) => props.onRange(Math.max(1, Number(event.target.value)), props.end)} /></label>
          <span className="range-separator">إلى</span>
          <label>إلى آية<input type="number" min={1} max={props.max} value={props.end} onChange={(event) => props.onRange(props.start, Math.min(props.max, Number(event.target.value)))} /></label>
        </div>
        <div className="setting-row">
          <label htmlFor="reciter">القارئ</label>
          <select id="reciter" value={props.reciter} onChange={(event) => props.onReciter(event.target.value)} disabled={props.fullQuranSave.status === 'saving'}>{reciters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        </div>
        <div className="setting-row">
          <label htmlFor="repeat">التكرار</label>
          <select id="repeat" value={props.repeat} onChange={(event) => props.onRepeat(Number(event.target.value))}>{[1, 2, 3, 5, 10].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'مرة' : 'مرات'}</option>)}</select>
        </div>
        <div className="practice-actions">
          <button className="button-primary full-width" onClick={props.playing || props.preparing ? props.onStop : props.onPlay}>
            {props.playing ? <><Headphones size={16} /> إيقاف التلاوة</> : props.preparing ? <><Headphones size={16} /> إلغاء التجهيز</> : <><Headphones size={16} /> تلاوة المدى المحدد</>}
          </button>
          <button className="button-secondary full-width" onClick={props.onPlaySurah}><Headphones size={15} /> استمع للسورة كاملة</button>
          {props.siteAudioIncluded && <p className="offline-audio-note">الصوت يُبث عند الطلب من مكتبة MP3Quran، ولا يحتاج تنزيل ملفات على جهازك.</p>}
          {props.audioAvailable && <div className="audio-cloud-card">
            <div className="audio-cloud-heading">
              <span className="audio-cloud-icon"><CloudDownload size={16} /></span>
              <span><strong>صوت سورة {props.audioSurahName}</strong><small>{props.audioCloudState === 'cloud' ? 'محفوظ في حسابك؛ أول تشغيل على جهاز جديد ينزّله مرة واحدة' : props.audioCloudState === 'device' ? 'موجود على هذا الجهاز؛ إعادة السماع تستخدم النسخة المحلية' : props.audioCloudState === 'too-large' ? 'حجم هذا الملف يتجاوز حد التخزين السحابي' : 'احفظ نسخة بحسابك؛ وبعد تنزيلها تعمل من الجهاز دون إعادة التحميل'}</small></span>
            </div>
            <button className="button-secondary full-width audio-cloud-action" onClick={props.signedIn ? props.onSaveAudio : props.onSignIn} disabled={props.audioCloudState === 'checking' || props.audioCloudState === 'saving' || props.audioCloudState === 'cloud' || props.audioCloudState === 'too-large'}>
              {props.audioCloudState === 'checking' ? <><LoaderCircle size={14} className="spin" /> جارٍ التحقق</>
                : props.audioCloudState === 'saving' ? <><LoaderCircle size={14} className="spin" /> جارٍ الحفظ في الحساب</>
                  : props.audioCloudState === 'cloud' ? <><Check size={14} /> محفوظ في السحابة</>
                    : props.audioCloudState === 'too-large' ? <><CloudOff size={14} /> حجم الملف أكبر من الحد</>
                    : !props.signedIn ? <><UserRound size={14} /> سجّل الدخول للحفظ السحابي</>
                      : <><CloudDownload size={14} /> {props.audioCloudState === 'error' ? 'حاول حفظ التلاوة مجددًا' : 'احفظ التلاوة في حسابي'}</>}
            </button>
            <div className="audio-bulk-save">
              <p>احفظ سور هذا القارئ الـ١١٤ في الحساب نفسه. كرّر العملية لكل قارئ تريد إضافته.</p>
              {fullQuranSave?.status === 'saving' ? <>
                <progress className="audio-bulk-progress" max={114} value={fullQuranSave.completed} aria-label="تقدم حفظ المصحف كاملًا" />
                <small>جارٍ الحفظ: {fullQuranSave.completed} من ١١٤ سورة · محفوظة مسبقًا: {fullQuranSave.skipped}</small>
                <button className="button-secondary full-width audio-cloud-action" onClick={props.onStopFullQuranSave}>إيقاف بعد السورة الحالية</button>
              </> : <>
                <button className="button-secondary full-width audio-cloud-action" onClick={props.signedIn ? props.onSaveFullQuran : props.onSignIn} disabled={fullQuranSave?.status === 'complete'}>
                  {fullQuranSave?.status === 'complete' ? <><Check size={14} /> اكتمل حفظ المصحف لهذا القارئ</>
                    : <><CloudDownload size={14} /> {fullQuranSave?.status === 'paused' || fullQuranSave?.status === 'error' ? 'استكمل حفظ المصحف كاملًا' : 'احفظ المصحف كاملًا لهذا القارئ'}</>}
                </button>
                {fullQuranSave?.message && <small>{fullQuranSave.message}</small>}
              </>}
              <small>حفظ الأصوات يستهلك مساحة ونقل بيانات من مساحة Firebase المشتركة للمشروع.</small>
            </div>
          </div>}
        </div>
      </div>}

      {props.mode === 'selftest' && <div className="practice-content">
        <p className="practice-hint">حدّد مدى الآيات، ثم سمّعها. الكلمات المطابقة تظهر بالأخضر والخطأ بالأحمر.</p>
        <div className="range-fields">
          <label>من آية<input type="number" min={1} max={props.max} value={props.start} onChange={(event) => props.onRange(Math.max(1, Number(event.target.value)), props.end)} /></label>
          <span className="range-separator">إلى</span>
          <label>إلى آية<input type="number" min={1} max={props.max} value={props.end} onChange={(event) => props.onRange(props.start, Math.min(props.max, Number(event.target.value)))} /></label>
        </div>
        <div className="mask-options" role="group" aria-label="طريقة إخفاء الكلمات">
          <button className={props.mask === 'all' ? 'active' : ''} onClick={() => props.onMask('all')}><EyeOff size={14} /> إخفاء كامل</button>
          <button className={props.mask === 'first' ? 'active' : ''} onClick={() => props.onMask('first')}><Eye size={14} /> أول كلمة</button>
          <button className={props.mask === 'random' ? 'active' : ''} onClick={() => props.onMask('random')}><Sparkles size={14} /> عشوائي</button>
        </div>
        <button className={`button-primary full-width listen-button ${props.listening ? 'listening' : ''}`} onClick={props.onListen}>{props.listening ? <><MicOff size={16} /> إيقاف التسميع</> : <><Mic size={16} /> ابدأ التسميع الصوتي</>}</button>
        {(props.transcript || props.listening) && <div className="transcript-box" aria-live="polite"><span>ما التقطه المتصفح</span><p className="recognized-words">{props.spokenWords.length ? props.spokenWords.map((word, index) => <span key={`${index}-${word.text}`} className={word.correct ? 'recognized-correct' : 'recognized-wrong'}>{word.text} </span>) : props.transcript || 'جارٍ التقاط تلاوتك…'}</p></div>}
        {props.speechError && <div className="speech-note">{props.speechError}</div>}
        {props.speechRemoteAvailable && !props.listening && <button className="button-secondary full-width speech-online-button" onClick={props.onListenOnline}>أوافق على إرسال الصوت للتعرف عبر الإنترنت</button>}
        <div className="speech-note">يعتمد التعرف الصوتي على دعم المتصفح للغة العربية.</div>
      </div>}

      {props.mode === 'reading' && <div className="practice-content reading-note">
        <div className="note-icon"><BookOpen size={17} /></div>
        <p>على مهلٍ، آيةً آية. يمكنك النقر على أي آية لقراءة تفسيرها وحفظ موضعها.</p>
      </div>}
    </section>
  )
}
