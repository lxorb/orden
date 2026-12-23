import { expect, test } from 'vitest'
import { languageName, transcriptCallout } from './transcript'

test('a transcript is one callout that says its language and what wrote it, with the quote mark down every line', () => {
  expect(transcriptCallout('Guten Morgen.\n\nWir fangen an.', 'German', 'whisper')).toBe(
    '> [!quote] Transcript (German)\n> *Written by whisper*\n>\n> Guten Morgen.\n>\n> Wir fangen an.',
  )
  expect(transcriptCallout('Morning.', '', 'whisper')).toContain('> [!quote] Transcript\n')
})
test.each([
  ['de', 'en', 'German'],
  ['de', 'de', 'Deutsch'],
  ['', 'en', ''],
  ['klingon', 'en', 'klingon'],
])('the language %j is named in %j: %j', (code, locale, name) => {
  expect(languageName(code, locale)).toBe(name)
})
