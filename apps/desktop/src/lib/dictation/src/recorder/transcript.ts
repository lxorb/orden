import { formatWikilink } from '@orden/markdown/links'
import { clockOf, dayOf } from '../../../platform/src/api'

export function embedFor(name: string): string {
  return formatWikilink({ target: name, heading: null, block: null, alias: null, embed: true })
}
export function languageName(code: string, locale: string): string {
  const tidy = code.trim().toLowerCase()
  if (!tidy) return ''
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(tidy) ?? tidy
  } catch {
    return tidy
  }
}
export function transcriptCallout(text: string, language: string, model: string): string {
  return [
    `> [!quote] Transcript${language ? ` (${language})` : ''}`,
    `> *Written by ${model}*`,
    '>',
    ...text.split('\n').map((line) => (line ? `> ${line}` : '>')),
  ].join('\n')
}
export const clockIn = (at: Date): string => clockOf(at).replace(':', '')
export function recordingNoteName(at: Date): string {
  return `Recording ${dayOf(at)} ${clockIn(at)}`
}
