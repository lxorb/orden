import Code from 'lucide/dist/esm/icons/code.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import { openOutside } from '../../platform/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { copyPictureRow, copySelection, copyText } from '../../ui-controls/src/api'
import { DIVIDER, hear, longPress, menu, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'
import { textFieldOf, together } from '../../ui-kit/src/api'
import { webHref } from '../../workspace/src/api'
import { saidRows } from './chat-parts'

export type Act = MenuItem & { path?: string; copy?: () => Promise<boolean>; rows?: MenuEntry[] }
export function copies(words: () => string): Act {
  const copy = () => copyText(words())
  return { label: 'Copy text', icon: Copy, copy, run: () => void copy() }
}
export const leadsOut = (href: string) => /^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')
export const asksMenu = (show: (event: MouseEvent, isHeld: boolean) => void) => (node: HTMLElement) => {
  const held = longPress(node, (event) => show(event, true))
  return together(hear(node, { contextmenu: (event) => show(event, false) }), () => held.destroy())
}
interface Said {
  acts: readonly Act[]
  root: string | null
  onleave?: () => void
}
function chosenRows(node: HTMLElement): MenuEntry[] {
  const selection = getSelection()
  if (!selection?.toString().trim() || !selection.containsNode(node, true)) return []
  return [{ label: 'Copy', icon: Copy, hint: shortcuts.hint('fixed.copy'), run: copySelection }]
}
function addressRows(href: string): MenuEntry[] {
  return [
    ...(webHref(href) === null
      ? []
      : [{ label: 'Open in the browser', icon: ExternalLink, run: () => void openOutside(href) }]),
    { label: 'Copy link address', icon: Link, run: () => void copyText(href) },
  ]
}
function underRows(target: Element, { root, onleave }: Said): MenuEntry[] {
  const code = target.closest('.code')?.querySelector<HTMLElement>('.code-copy')
  const picture = target.closest('img') ?? target.closest('button')?.querySelector<HTMLImageElement>(':scope > img')
  const href = target.closest('a')?.getAttribute('href') ?? ''
  return [
    ...(leadsOut(href) ? addressRows(href) : saidRows(target, root, onleave)),
    ...(code ? [{ label: 'Copy code', icon: Code, run: () => code.click() }] : []),
    ...(picture
      ? [
          copyPictureRow(picture.currentSrc || picture.src),
          { label: 'Open picture', icon: SquareArrowOutUpRight, run: () => picture.click() },
        ]
      : []),
  ]
}
export const hasSaidMenu = (said: () => Said) => (node: HTMLElement) =>
  asksMenu((event) => {
    const { target } = event
    if (!(target instanceof Element) || textFieldOf(target)) return
    const now = said()
    const acts = now.acts.map(({ rows, ...one }) => (rows ? { ...one, more: () => Promise.resolve(rows) } : one))
    menu.show('chat', event, [...chosenRows(node), DIVIDER, ...underRows(target, now), DIVIDER, ...acts])
  })(node)
