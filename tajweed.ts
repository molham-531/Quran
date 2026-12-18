import { tajweedRules } from './data'
import type { TajweedChunk, TajweedRule, TajweedWord } from './types'

const codeToRule = new Map(tajweedRules.flatMap((rule) => rule.codes.map((code) => [code, rule] as const)))
const combiningMark = /^\p{M}$/u
const isAttachedDecoration = (character: string) => combiningMark.test(character) || character === '\u0640'

/**
 * Keep combining signs with their base glyph. When a sign has a separate tajweed
 * annotation, the base letter's own rule takes precedence so the sign cannot
 * introduce a second color over part of that letter's shape.
 */
function normalizeGlyphRuns(chunks: TajweedChunk[]): TajweedChunk[] {
  const glyphs: TajweedChunk[] = []
  for (const chunk of chunks) {
    for (const character of Array.from(chunk.text)) {
      const previous = glyphs[glyphs.length - 1]
      const previousCharacters = previous ? Array.from(previous.text) : []
      const previousCharacter = previousCharacters[previousCharacters.length - 1]
      if (isAttachedDecoration(character) && previous && previousCharacter && !/\s/u.test(previousCharacter)) {
        previous.text += character
        // A mark-only annotation colors an otherwise unmarked base. If the base is
        // already assigned a rule, keep that rule for the whole grapheme cluster.
        if (!previous.rule && chunk.rule) previous.rule = chunk.rule
      } else {
        glyphs.push({ text: character, ...(chunk.rule ? { rule: chunk.rule } : {}) })
      }
    }
  }

  const runs: TajweedChunk[] = []
  for (const glyph of glyphs) {
    const previous = runs[runs.length - 1]
    if (previous && previous.rule === glyph.rule) previous.text += glyph.text
    else runs.push({ ...glyph })
  }
  return runs
}

/** Parse AlQuran Cloud's compact [h:9421[ٱ] annotation stream without inserting markup. */
export function parseTajweed(text: string): TajweedChunk[] {
  const chunks: TajweedChunk[] = []
  const marker = /\[([a-z])(?::\d+)?\[/uy
  // AlQuran Cloud uses U+0672 in positions where the Uthmani text needs the
  // superscript alef mark. Normalize before splitting rule runs so U+0670
  // stays attached to its base and cannot be colored as a floating glyph.
  const quranText = text.replace(/\u0672/gu, '\u0670').replace(/\u06ED/gu, '')
  const activeRules: (TajweedRule | undefined)[] = []
  let pendingText = ''
  let pendingRule: TajweedRule | undefined
  const activeRule = () => {
    for (let index = activeRules.length - 1; index >= 0; index -= 1) {
      if (activeRules[index]) return activeRules[index]
    }
    return undefined
  }
  const flushText = () => {
    if (pendingText) chunks.push({ text: pendingText, ...(pendingRule ? { rule: pendingRule } : {}) })
    pendingText = ''
  }

  let cursor = 0
  while (cursor < quranText.length) {
    if (quranText[cursor] === '[') {
      marker.lastIndex = cursor
      const match = marker.exec(quranText)
      if (match) {
        flushText()
        activeRules.push(codeToRule.get(match[1]))
        cursor = marker.lastIndex
        pendingRule = activeRule()
        continue
      }
      cursor += 1
      continue
    }

    if (quranText[cursor] === ']' && activeRules.length) {
      flushText()
      activeRules.pop()
      cursor += 1
      pendingRule = activeRule()
      continue
    }
    if (quranText[cursor] === ']') {
      cursor += 1
      continue
    }

    const character = String.fromCodePoint(quranText.codePointAt(cursor)!)
    const rule = activeRule()
    if (pendingText && pendingRule !== rule) {
      flushText()
      pendingRule = rule
    }
    pendingText += character
    cursor += character.length
  }
  flushText()
  return normalizeGlyphRuns(chunks.length ? chunks : [{ text: quranText }])
}

/** Split tagged chunks into words while retaining each tagged letter's original color rule. */
export function tajweedWords(text: string): TajweedWord[] {
  const words: TajweedWord[] = []
  let current: TajweedWord = []
  for (const chunk of parseTajweed(text)) {
    const parts = chunk.text.match(/\s+|[^\s]+/gu) ?? []
    for (const part of parts) {
      if (/^\s+$/u.test(part)) {
        if (current.length) words.push(current)
        current = []
        words.push([{ text: part }])
      } else {
        current.push({ text: part, ...(chunk.rule ? { rule: chunk.rule } : {}) })
      }
    }
  }
  if (current.length) words.push(current)
  return words
}

export function normalizeArabic(value: string) {
  return value
    .replace(/\[[a-z](?::\d+)?\[/gu, '')
    .replace(/\]/gu, '')
    .normalize('NFD')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .replace(/[۞۩،؛؟,.!:'"“”()\[\]{}ـ]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}
