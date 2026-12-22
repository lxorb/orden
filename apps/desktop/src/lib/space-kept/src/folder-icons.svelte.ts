import {
  insideItsSpace,
  relativeTo,
  within,
  isRecord,
  isString,
  SharedBySpace,
  withOrWithout,
} from '../../platform/src/api'
import { carriedKeys, moving, rekeyed } from '../../file-ops/src/api'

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
        fold: (theirs, mine) => ({
          icons: { ...theirs.icons, ...mine.icons },
          colors: { ...theirs.colors, ...mine.colors },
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
    const kept = (map: Record<string, string>) =>
      Object.fromEntries(Object.entries(map).filter(([one]) => within(at, one, root) === null))
    this.mine(root, ({ icons, colors }) => ({ icons: kept(icons), colors: kept(colors) }))
  }
  adopt(root: string, theirs: unknown, theirTints: unknown, accountId: string, readOnly = false) {
    const looks: Partial<Looks> = { icons: folderIconMap(theirs) }
    if (theirTints !== undefined) looks.colors = folderIconMap(theirTints, LONGEST_TINT)
    if (this.meets(root, looks, accountId, readOnly)) void this.offer(root)
  }
  protected async push(root: string) {
    const { keepsAll, push } = await import('./pushing')
    const { icons, colors } = this.held(root)
    await push(
      root,
      (api, token, spaceId) => api.saveFolderIcons(token, spaceId, icons, colors),
      () => this.landed(root, { icons, colors }),
      (answer) => keepsAll(answer.icons, icons) && keepsAll(answer.tints, colors),
    )
  }
}
