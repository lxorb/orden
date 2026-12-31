import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import Code from 'lucide/dist/esm/icons/code.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import { HERE } from '@orden/contracts'
import { noteName, openOutside } from '../../platform/src/api'
import { placeOf } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { copyPictureRow, copySelection, copyText } from '../../ui-controls/src/api'
import { DIVIDER, hear, longPress, menu, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'
import { textFieldOf, together } from '../../ui-kit/src/api'
import { webHref, workspace } from '../../workspace/src/api'
import { linkTo, pathRows } from './chat-parts'

export type Act = MenuItem & { path?: string; copy?: () => Promise<boolean>; rows?: MenuEntry[] }
export function copies(words: () => string): Act {
  const copy = () => copyText(words())
  return { label: 'Copy text', icon: Copy, copy, run: () => void copy() }
}
export const inFront = () => (workspace.panelTab ? placeOf(workspace.panelTab.note) : HERE)
export const leadsOut = (href: string) => /^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')
export const jumpTo = (href: string) => ({ path: href, target: href, heading: null, block: null, page: null })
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
function linkRows(href: string, onleave?: () => void): MenuEntry[] {
  if (!href || href.startsWith('#')) return []
  if (leadsOut(href)) {
    return [
      ...(webHref(href) === null
        ? []
        : [{ label: 'Open in the browser', icon: ExternalLink, run: () => void openOutside(href) }]),
      { label: 'Copy link address', icon: Link, run: () => void copyText(href) },
    ]
  }
  const from = inFront()
  const open = () => {
    onleave?.()
    void workspace.followLink(jumpTo(href), 'front', from)
  }
  return [
    { label: 'Open in new tab', icon: AppWindow, run: open },
    { label: 'Copy link', icon: Link, run: () => void copyText(linkTo({ path: href, name: noteName(href) })) },
  ]
}
function underRows(target: Element, { root, onleave }: Said): MenuEntry[] {
  const code = target.closest('.code')?.querySelector<HTMLElement>('.code-copy')
  const picture = target.closest('img') ?? target.closest('button')?.querySelector<HTMLImageElement>(':scope > img')
  return [
    ...pathRows(target, root, onleave),
    ...linkRows(target.closest('a')?.getAttribute('href') ?? '', onleave),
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
    const rows = [...chosenRows(node), DIVIDER, ...underRows(target, now), DIVIDER, ...acts]
    if (rows.some((one) => one !== DIVIDER)) menu.show('chat', event, rows)
  })(node)
