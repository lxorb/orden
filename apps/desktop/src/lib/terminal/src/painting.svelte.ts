import type { ITheme } from '@xterm/xterm'
import { onceAFrame } from '../../platform/src/api'
import { chrome } from '../../theme/src/api'
import { monospace, terminalContrast, terminalGround, terminalTheme } from './look'
import { sessions } from './running'
import { shells } from './shells.svelte'

export interface Look {
  theme: ITheme
  fontFamily: string
  fontSize: number
  minimumContrastRatio: number
}
export function lookNow(): Look {
  const theme = terminalTheme(document.documentElement, !shells.themed.on)
  chrome.terminal = terminalGround(theme)
  return { theme, fontFamily: monospace(), fontSize: shells.size, minimumContrastRatio: terminalContrast() }
}
const repaint = onceAFrame(() => {
  if (!sessions.size) return
  const look = lookNow()
  for (const one of sessions.values()) one.repaint(look)
})
const DECLARES = /--[\w-]+\s*:/
const UNTHEMED = /^--(overview-|wallpaper-|glass-|flight-|keyboard$|zoom$)/
const declares = (node: Node) => node.nodeName === 'STYLE' && DECLARES.test(node.textContent ?? '')
const tokens = (style: string | null) =>
  [...(style ?? '').matchAll(/(?:^|;)\s*(--[\w-]+)\s*:([^;]*)/g)]
    .filter(([, name = '']) => !UNTHEMED.test(name))
    .map(([, name = '', value = '']) => `${name}:${value.trim()}`)
    .sort()
    .join(';')
function restyled({ type, target, attributeName, oldValue, addedNodes, removedNodes }: MutationRecord): boolean {
  if (type === 'attributes') {
    const now = (target as Element).getAttribute(attributeName ?? '')
    return attributeName === 'style' ? tokens(oldValue) !== tokens(now) : oldValue !== now
  }
  if (type === 'characterData')
    return target.parentNode?.nodeName === 'STYLE' && DECLARES.test(`${oldValue ?? ''}\n${target.textContent ?? ''}`)
  if (target.nodeName === 'STYLE')
    return declares(target) || [...removedNodes].some((node) => DECLARES.test(node.textContent ?? ''))
  return [...addedNodes, ...removedNodes].some(declares)
}
$effect.root(() => {
  $effect(() => {
    const read = [shells.size, shells.themed.on]
    if (read.length) repaint()
  })
})
const page = new MutationObserver((records) => {
  if (records.some(restyled)) repaint()
})
page.observe(document.documentElement, {
  attributes: true,
  attributeOldValue: true,
  attributeFilter: ['data-theme', 'style', 'class'],
})
page.observe(document.head, { childList: true, subtree: true, characterData: true, characterDataOldValue: true })
