import { expect, test } from 'vitest'
import { plainOf, screenText } from './previews'

test('what a terminal printed is its words, without colours, titles, returns and a sequence cut off', () => {
  const printed = '\x1b]0;title\x07\x1b[32mok\x1b[0m\r\nnext \x1b[2K\x1b]8;;x\x1b\\line\tend\r\n\x1b]0;a\x1bb'
  expect(plainOf(printed)).toBe('ok\nnext line\tend\n')
})
test('a terminal is the last lines of its screen, its colours and the cursor taken out', () => {
  const screen = '\x1b[32mok\x1b[0m one\r\ntwo\r\n\x1b]0;title\x07three\r\n\r\n'
  expect(screenText(screen, 2)).toBe('two\nthree')
  expect(screenText(screen, 10)).toBe('ok one\ntwo\nthree')
})
