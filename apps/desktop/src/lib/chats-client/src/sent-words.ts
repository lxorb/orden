export function quoteOf(words: string): string {
  return words
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n')
}
export function sentWords(name: string, quote?: { text: string; heading?: string | null }): string {
  const words = quote?.text.trim()
  if (!words) return `[[${name}]] `
  const link = quote?.heading ? `[[${name}#${quote.heading}]]` : `[[${name}]]`
  return `${quoteOf(words)}\n\n${link} `
}
export function headingAbove(text: string, at: number): string | null {
  const lines = text.slice(0, at).split('\n')
  for (let index = lines.length - 1; index >= 0; index--) {
    const found = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[index] ?? '')
    if (found?.[1]) return found[1]
  }
  return null
}
