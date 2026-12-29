import { expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { ownMarkup } from './html-block'

test('a block of HTML is read in time that grows with its length, whatever is left open', () => {
  for (const piece of [
    '<a "',
    '<a \'"',
    '<a "\'"',
    '<!--',
    '<!',
    '<script>',
    '<script ',
    '<style>',
    '<style>a</style',
    '<a b=',
    '<',
  ])
    expect(
      growth((count: number) => ownMarkup(piece.repeat(count)), 20_000),
      piece,
    ).toBeLessThan(GROWS_AT_MOST)
  expect(growth((count: number) => ownMarkup(`<a ${'b '.repeat(count)}>`), 20_000)).toBeLessThan(GROWS_AT_MOST)
}, 60_000)
test('a tag of any length is read', () => {
  const src = `data:image/png;base64,${'A'.repeat(12_000_000)}`
  expect(ownMarkup(`<img src=${src}>`)).toHaveLength(src.length + 12)
})
test('a script or a style sheet is not drawn and the HTML around it is, however it is written', () => {
  for (const script of [
    '<style>body, .a > b { color: red }</style>',
    '<STYLE media="screen">@media (width < 500px) { p::before { content: "</div>" } }</style\n>',
    '<script>alert(1)</script>',
    '<SCRIPT type="module">\nif (1 <b> 2) at.innerHTML = \'<table>\'\n</script >',
    '<script src="thing.js"></script>',
    '<script type="text/template"><p>a template</p></script>',
  ])
    expect(ownMarkup(`<div id="dial">${script}<b>as it is</b></div>`), script).toBe(
      '<div id="dial"><b>as it is</b></div>',
    )
  expect(ownMarkup('<p>a</p><script><b>never closed')).toBe('<p>a</p>&lt;script&gt;&lt;b&gt;never closed')
})
