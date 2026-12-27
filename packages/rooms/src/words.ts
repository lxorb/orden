const LOOSE = String.raw`[\u200d\p{M}\p{Emoji_Modifier}\u200c\u0e33\u0eb3\uff9e\uff9f\u{e0020}-\u{e007f}]`
const SPACED = String.raw`(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}\p{M}_]`
const LETTER = `${SPACED}${LOOSE}*`
const SCHEME = String.raw`[a-zA-Z][a-zA-Z\d+.\-]{0,31}://`
const PARTS = String.raw`[*~\x60[\]()|$=<>\p{Extended_Pictographic}\p{RI}\u3000-\u303f\uff00-\uffef]|[,;](?!(?<=\d.)\d)|:${SCHEME}`
const JOINS = String.raw`(?!${PARTS})[\p{P}\p{S}]`
const WORD = `${LETTER}(?:(?:${JOINS})?${LETTER})*`
const IN_ADDRESS = String.raw`[^\s<>()[\]|"\x60\u3000-\u303f\uff00-\uffef]`
const ENDS_ADDRESS = String.raw`(?![*~_.,;:!?'])${IN_ADDRESS}`
const ADDRESS = String.raw`${SCHEME}(?:${IN_ADDRESS}|\(${IN_ADDRESS}*\))*(?:${ENDS_ADDRESS}|\(${IN_ADDRESS}*\))`
const TARGET = String.raw`(?:\]\((?:[^\s()]|\([^\s()]*\))*|\[\[[^[\]|\n]*(?=\]\]|\|)|<[a-zA-Z][a-zA-Z\d+.\-]{0,31}:[^\s<>]*(?=>))${LOOSE}*`
const ONE = String.raw`(?:\p{RI}{2}|[^])(?:${LOOSE}*\u200d\p{Extended_Pictographic})*${LOOSE}*`
const TOKENS = new RegExp(String.raw`${TARGET}|${ADDRESS}|${WORD}|(?:\r?\n|[^\S\r\n]+)${LOOSE}*|${ONE}`, 'gu')
export function tokens(text: string): string[] {
  return text.match(TOKENS) ?? []
}
const cuts = (text: string, at: number) => /[ \t\n]/.test(text.charAt(at)) && /\S/.test(text.charAt(at - 1))
function nameOpen(text: string, at: number): number {
  const open = text.lastIndexOf('[[', at)
  return open < 0 || /[[\]|\n]/.test(text.slice(open + 2, at)) ? -1 : open
}
export function cutBefore(text: string, at: number): number {
  for (let place = at; place > 0; place--) {
    if (!cuts(text, place)) continue
    const open = nameOpen(text, place)
    if (open < 0) return place
    place = open + 1
  }
  return 0
}
export function cutAfter(text: string, other: string, at: number): number {
  const more = other.length - text.length
  for (let place = at; place < text.length; place++) {
    if (!cuts(text, place)) continue
    if (nameOpen(text, place) < 0 && nameOpen(other, place + more) < 0) return place
    const close = text.slice(place).search(/[[\]|\n]/)
    if (close < 0) break
    place += close
  }
  return text.length
}
