import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import type { NoteJump } from '@orden/editor'
import { type LinkedPlace, type LinkKind, pageFragment, placeWritten } from '@orden/markdown/links'
import { reveal } from '../../../files-out/src/api'
import { links } from '../../../link-index/src/api'
import { fileMark } from '../../../marks/src/api'
import {
  cannotFind,
  insideSpace,
  isDesktop,
  nameOf,
  noteName,
  platform,
  spaceHolding,
  spaceNamed,
  withinSpace,
} from '../../../platform/src/api'
import { copyText } from '../../../ui-controls/src/api'
import { type MenuEntry, viewport } from '../../../ui-kit/src/api'
import { followNote, workspace } from '../../../workspace/src/api'
import { linkTo } from '../retrieve'
import { type Here, linksTo, placeOf, withPaths } from './paths'

let home: string | null = null
const homeFound = isDesktop
  ? import('@tauri-apps/api/path')
      .then((path) => path.homeDir())
      .then((found) => (home = found))
      .catch(() => null)
  : Promise.resolve(null)
function opensHere(path: string): boolean {
  if (spaceHolding(workspace.spaces, path) === null) return false
  const mark = fileMark(nameOf(path))
  return mark !== 'file' && mark !== 'picture'
}
function chatHere(root: string | null): Here {
  return {
    root,
    system: platform(),
    spaces: workspace.spaces,
    holds: (path) => links.holdsFile(path),
    opens: opensHere,
    reveals: isDesktop,
  }
}
export const chatPaths = (html: string, root: string | null): string => withPaths(html, chatHere(root))
function soughtIn(target: string, root: string | null): { root: string; target: string }[] {
  const own = root === null ? [] : [{ root, target }]
  const holding = spaceHolding(workspace.spaces, target)
  const [, name = '', rest = ''] = /^([^\\/]+)[\\/](.+)$/.exec(target) ?? []
  const space = holding ?? spaceNamed(workspace.spaces, name)
  const inside = holding ? withinSpace(holding.root, target) : rest
  return space && inside ? [...own, { root: space.root, target: `/${inside}` }] : own
}
export function linkedFile(target: string, root: string | null, kind: LinkKind): string | null {
  for (const sought of soughtIn(target, root)) {
    const held = links.reachedOf(sought.root, { kind, target: sought.target })
    if (held !== null) return insideSpace(sought.root, held)
  }
  const here = chatHere(root)
  return linksTo(target, here) ? placeOf(target, here, home) : null
}
function saidAt(under: EventTarget | null): LinkedPlace | null {
  const at = under as Element | null
  const path = at?.closest<HTMLElement>('[data-path]')?.dataset.path
  if (path !== undefined) return { target: path, heading: null, block: null }
  const href = at?.closest('a')?.getAttribute('href')
  return href ? placeWritten(href) : null
}
function opens(said: LinkedPlace, path: string, follow: (jump: NoteJump, space: string) => void) {
  if (viewport.drawer) workspace.closePanel('right')
  const space = workspace.rootHolding(path)
  const inside = space === null ? null : withinSpace(space, path)
  if (space === null || inside === null) void reveal(path)
  else follow({ ...said, path: inside, page: pageFragment(said.heading) }, space)
}
export function followSaid(event: MouseEvent, root: string | null, onleave?: () => void): void {
  const said = saidAt(event.target)
  if (!said) return
  event.preventDefault()
  const read = soughtIn(said.target, root).map((sought) => links.spaceRead(sought.root))
  void Promise.all([homeFound, ...read]).then(() => {
    const path = linkedFile(said.target, root, 'markdown')
    if (path === null) {
      cannotFind()
      return
    }
    onleave?.()
    opens(said, path, (jump, space) => followNote(jump, event, space))
  })
}
export function saidRows(under: Element, root: string | null, onleave?: () => void): MenuEntry[] {
  const said = saidAt(under)
  const path = said && linkedFile(said.target, root, 'markdown')
  if (!said || !path || !opensHere(path)) return []
  const run = () => {
    onleave?.()
    opens(said, path, (jump, space) => void workspace.followLink(jump, 'front', space))
  }
  const copy = () => {
    const space = workspace.rootHolding(path)
    void copyText(linkTo({ path: (space && withinSpace(space, path)) ?? path, name: noteName(path) }))
  }
  return [
    { label: 'Open in new tab', icon: AppWindow, run },
    ...(under.closest('a') ? [{ label: 'Copy link', icon: Link, run: copy }] : []),
  ]
}
