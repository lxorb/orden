import { leadOf } from '@orden/markdown/lead'
import type { Spot } from '../../ui-controls/src/api'

export function without(text: string, span: Spot): string {
  const before = text.slice(0, span.from).replace(/\s+$/u, '')
  const after = text.slice(span.to).replace(/^\s+/u, '')
  return before && after ? `${before} ${after}` : before + after
}
const wordsAt = (line: string): number => leadOf(line.replace(/\s/gu, ' ').replace(/^( *)•(?= )/u, '$1-'), 0).item
export function pastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .slice(wordsAt(line))
        .replace(/^\[.\]\s+/u, '')
        .trim(),
    )
    .filter(Boolean)
}
