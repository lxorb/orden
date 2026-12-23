import { turned } from '@orden/contracts'
import { insideItsSpace, relativeTo, isRecord, isString, withOrWithout } from '../../platform/src/api'
import { carriedKeys, keysOutside, moving, rekeyed } from '../../file-ops/src/api'
import type { Calls, Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:folder-icons'
export const MOST_FOLDER_ICONS = 400
const LONGEST_ICON = 2048
const LONGEST_TINT = 64
const SETTLING = 700
export function folderIconMap(value: unknown, longest = LONGEST_ICON): Record<string, string> {
  if (!isRecord(value)) return {}
  const out: Record<string, string> = {}
  for (const [path, name] of Object.entries(value)) {
    if (Object.keys(out).length >= MOST_FOLDER_ICONS) break
    if (!insideItsSpace(path) || !isString(name)) continue
    const said = name.trim()
    if (said && said.length <= longest) out[path] = said
  }
  return out
}
interface Looks {
  icons: Record<string, string>
  colors: Record<string, string>
}
function same(one: Record<string, string>, other: Record<string, string>): boolean {
  const keys = Object.keys(one)
  return keys.length === Object.keys(other).length && keys.every((key) => one[key] === other[key])
}
export class FolderIcons extends SharedBySpace<Looks> {
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      (one) => ({ icons: folderIconMap(one.icons), colors: folderIconMap(one.colors, LONGEST_TINT) }),
      { icons: {}, colors: {} },
      {
        fold: (theirs, mine, _, base) => ({
          icons: folderIconMap(turned(mine.icons, base?.icons ?? {}, theirs.icons)),
          colors: folderIconMap(turned(mine.colors, base?.colors ?? {}, theirs.colors), LONGEST_TINT),
        }),
        same: (one, other) => same(one.icons, other.icons) && same(one.colors, other.colors),
      },
      { sending: SETTLING },
    )
  }
  of(root: string): Record<string, string> {
    return this.held(root).icons
  }
  iconOf(path: string, root = this.root()): string | null {
    if (root === null) return null
    return this.of(root)[relativeTo(root, path)] ?? null
  }
  tintOf(path: string, root = this.root()): string | null {
    if (root === null) return null
    return this.held(root).colors[relativeTo(root, path)] ?? null
  }
  set(path: string, name: string | null, tint: string | null = null) {
    const root = this.root()
    if (root === null) return
    const at = relativeTo(root, path)
    if (!insideItsSpace(at) || (name?.length ?? 0) > LONGEST_ICON || (tint?.length ?? 0) > LONGEST_TINT) return
    this.mine(root, ({ icons, colors }) =>
      name !== null && Object.keys(icons).length >= MOST_FOLDER_ICONS && !(at in icons)
        ? {}
        : { icons: withOrWithout(icons, at, name), colors: withOrWithout(colors, at, name === null ? null : tint) },
    )
  }
  moved(from: string, to: string, root = this.root(), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    if (!move.was) return
    if (!move.across) {
      this.mine(root, ({ icons, colors }) => ({ icons: rekeyed(icons, move), colors: rekeyed(colors, move) }))
      return
    }
    let gone: Looks = { icons: {}, colors: {} }
    this.mine(root, (held) => {
      const icons = carriedKeys(held.icons, move)
      const colors = carriedKeys(held.colors, move)
      gone = { icons: icons.went, colors: colors.went }
      return { icons: icons.left, colors: colors.left }
    })
    this.mine(move.there, (held) => {
      const icons = { ...held.icons }
      for (const [path, name] of Object.entries(gone.icons)) {
        if (Object.keys(icons).length >= MOST_FOLDER_ICONS && !(path in icons)) break
        icons[path] = name
      }
      const colors = { ...held.colors }
      for (const [path, colour] of Object.entries(gone.colors)) if (path in icons) colors[path] = colour
      return { icons, colors }
    })
  }
  gone(path: string, root = this.root()) {
    if (root === null) return
    const at = relativeTo(root, path)
    if (!at) return
    this.mine(root, ({ icons, colors }) => ({
      icons: keysOutside(at, icons, root),
      colors: keysOutside(at, colors, root),
    }))
  }
  adopt(root: string, theirs: unknown, theirTints: unknown, accountId: string, readOnly = false) {
    void this.meets(root, { icons: theirs, tints: theirTints }, accountId, readOnly)
  }
  protected heard(_root: string, { icons, tints }: Said): Partial<Looks> {
    const looks = { icons: folderIconMap(icons) }
    return tints === undefined ? looks : { ...looks, colors: folderIconMap(tints, LONGEST_TINT) }
  }
  protected send(calls: Calls, token: string, spaceId: string, { icons, colors }: Looks, was: Said) {
    return calls.saveFolderIcons(token, spaceId, icons, colors, was)
  }
}
