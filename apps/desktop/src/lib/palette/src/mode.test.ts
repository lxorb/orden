import { expect, test } from 'vitest'
import { lineAsked, modeOf } from './mode'

test.each([
  ['plan', 'everything', 'plan'],
  ['> fold ', 'commands', 'fold'],
  ['#intro', 'headings', 'intro'],
  [' #intro', 'everything', '#intro'],
  [':42', 'line', '42'],
  ['SSH  pi@box ', 'hosts', 'pi@box'],
  ['sshkeys', 'everything', 'sshkeys'],
])('%j asks for the list its mark names', (query, mode, term) => expect(modeOf(query)).toEqual({ mode, term }))
test.each([
  ['1', 10, 0],
  ['42', 100, 41],
  ['900', 300, 299],
  ['0', 300, 0],
  ['', 10, null],
  ['4a', 10, null],
  ['-3', 10, null],
  ['3', 0, null],
])('line %j of %i', (term, lines, at) => expect(lineAsked(term, lines)).toBe(at))
