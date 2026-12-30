import { expect, test } from 'vitest'
import { fades } from './late'

function strip(whole: number, seen: number) {
  const node = document.createElement('div')
  for (const [name, value] of [
    ['scrollWidth', whole],
    ['clientWidth', seen],
    ['scrollHeight', whole],
    ['clientHeight', seen],
  ] as const)
    Object.defineProperty(node, name, { configurable: true, value })
  document.body.append(node)
  return node
}
const edges = (node: HTMLElement) => [node.hasAttribute('data-fade-start'), node.hasAttribute('data-fade-end')]
test('a row that runs past its end fades there, and fades at the start once scrolled to its end', () => {
  const node = strip(480, 393)
  const off = fades()(node)
  expect(node.dataset.fades).toBe('across')
  expect(edges(node)).toEqual([false, true])
  node.scrollLeft = 87
  node.dispatchEvent(new Event('scroll'))
  expect(edges(node)).toEqual([true, false])
  node.scrollLeft = 40
  node.dispatchEvent(new Event('scroll'))
  expect(edges(node)).toEqual([true, true])
  if (typeof off === 'function') off()
  expect(edges(node)).toEqual([false, false])
  expect(node.dataset.fades).toBeUndefined()
})
test('a row that holds all it carries fades nowhere', () => {
  const node = strip(393, 393)
  fades()(node)
  expect(edges(node)).toEqual([false, false])
})
test('a standing column measures down', () => {
  const node = strip(600, 300)
  fades(true)(node)
  expect(node.dataset.fades).toBe('down')
  node.scrollTop = 300
  node.dispatchEvent(new Event('scroll'))
  expect(edges(node)).toEqual([true, false])
})
