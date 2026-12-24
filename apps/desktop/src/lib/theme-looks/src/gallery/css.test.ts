import { expect, test } from 'vitest'
import { tokensOn } from './css'

test.each([
  [':root', '.card'],
  ['html', ':not(html):where(.card)'],
  ['body', ':where(.card) > *'],
  ['[data-theme="dark"]', ':where(.card)[data-theme=dark]'],
  [":root[ data-theme = 'light' ]", '.card[data-theme=light]'],
  ["html[data-theme='light']", ':not(html):where(.card)[data-theme=light]'],
  [":root,\n[data-theme='dark'], .orden-row", '.card, :where(.card)[data-theme=dark]'],
])('the tokens of %j land on a card with the weight they have on the page', (selector, aimed) => {
  expect(tokensOn('.card', `/* { */ ${selector} { color: red; --bg: #123; --font: 'a;b' }`)).toBe(
    `${aimed} {--bg: #123; --font: 'a;b';}`,
  )
})
test('a rule for a note, a rule in an at-rule and a rule without tokens stay off a card', () => {
  expect(tokensOn('.card', '#write h1 { --bg: #123; }\n:root { color: red; }')).toBe('')
  expect(tokensOn('.card', '@media print { :root { --bg: #123; } }')).toBe('')
})
test('a block nobody closed ends with the sheet, as it does in a browser', () => {
  expect(tokensOn('.card', "@import 'a.css'; :root { --bg: #123")).toBe('.card {--bg: #123;}')
})
