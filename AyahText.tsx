import type { TajweedWord } from './types'
import { normalizeArabic, tajweedWords } from './tajweed'

type Props = {
  text: string
  ayahKey: string
  colorRules: Record<string, boolean>
  masked?: 'all' | 'first' | 'random'
  revealed?: Record<string, boolean>
  correctWords?: string[]
  onReveal?: (wordKey: string) => void
}

const amiriQuranMarks = /[\u0670\u06DF\u06E0]/u

function paintWords(words: TajweedWord[], props: Props) {
  return words.map((word, wordIndex) => {
    const isSpace = word.length === 1 && /^\s+$/u.test(word[0].text)
    if (isSpace) return word[0].text
    const wordKey = `${props.ayahKey}-${wordIndex}`
    const accessibleText = word.map((chunk) => chunk.text).join('')
    const quranFontClass = amiriQuranMarks.test(accessibleText) ? 'quran-word-amiri-fallback' : ''
    const isCorrect = props.correctWords?.includes(normalizeArabic(accessibleText))
    const shouldHide = props.masked !== undefined && (
      props.masked === 'all' || (props.masked === 'first' && wordIndex > 0) || (props.masked === 'random' && wordIndex > 0 && wordIndex % 3 !== 0)
    ) && !props.revealed?.[wordKey] && !isCorrect
    return (
      <span
        key={wordKey}
        className={`quran-word ${quranFontClass} ${shouldHide ? 'masked-word' : ''} ${isCorrect ? 'word-correct' : ''}`}
        onClick={shouldHide ? (event) => { event.stopPropagation(); props.onReveal?.(wordKey) } : undefined}
        role={shouldHide ? 'button' : undefined}
        tabIndex={shouldHide ? 0 : undefined}
        onKeyDown={shouldHide ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.stopPropagation(); props.onReveal?.(wordKey) } } : undefined}
        aria-label={shouldHide ? 'اضغط لإظهار الكلمة مؤقتاً' : undefined}
      >
        {word.map((chunk, index) => {
          const enabled = chunk.rule && props.colorRules[chunk.rule.id] !== false
          const text = chunk.text
          return chunk.rule ? (
            <span
              key={`${wordKey}-${index}`}
              className="tajweed-letter"
              title={chunk.rule.title}
              data-tajweed={chunk.rule.id}
              style={{ color: enabled ? chunk.rule.color : undefined }}
            >{text}</span>
          ) : text
        })}
      </span>
    )
  })
}

export default function AyahText(props: Props) {
  return <>{paintWords(tajweedWords(props.text), props)}</>
}
