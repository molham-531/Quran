import { BookOpen, Check, CircleHelp, Cloud, Download, Eye, EyeOff, Headphones, Mic, MicOff, Repeat2, Sparkles } from 'lucide-react'
import type { ViewMode } from './types'
import type { AccountAudioState } from './firebase'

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
  audioAccountState: AccountAudioState
  savingAudio: boolean
  onDownloadAudio: () => void
  offlinePackProgress: { done: number; total: number } | null
  onDownloadFullQuran: () => void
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
  { value: 'ar.minshawi', label: 'محمد صديق المنشاوي' },
  { value: 'ar.alafasy', label: 'مشاري العفاسي' },
]

export default function MemorizationPanel(props: Props) {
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
          <select id="reciter" value={props.reciter} onChange={(event) => props.onReciter(event.target.value)}>{reciters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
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
          <button className="button-secondary full-width offline-save-button" onClick={props.onDownloadAudio} disabled={props.savingAudio}>
            {props.savingAudio ? <><Download size={15} className="spin" /> جارٍ حفظ الصوت في حسابك…</> : props.audioAccountState === 'device' ? <><Check size={15} /> الصوت محفوظ في الحساب وهذا الجهاز</> : props.audioAccountState === 'cloud' ? <><Cloud size={15} /> الصوت محفوظ في الحساب · نزّله لهذا الجهاز</> : <><Download size={15} /> حفظ صوت السورة في الحساب</>}
          </button>
          <button className="button-secondary full-width offline-save-button" onClick={props.onDownloadFullQuran}>
            {props.offlinePackProgress ? <><Download size={15} /> إيقاف الحفظ ({props.offlinePackProgress.done}/{props.offlinePackProgress.total})</> : <><Download size={15} /> حفظ المصحف في حسابك لهذا القارئ</>}
          </button>
        </div>
        <p className="offline-audio-note">تُحفظ نسخة واحدة في مساحة حسابك، وتُحمّل على كل جهاز عند طلب الاستماع دون إنترنت. المصحف كاملًا يحتاج مساحة كبيرة.</p>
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
