import {
  insideItsSpace,
  relativeTo,
  isRecord,
  isString,
  readEach,
  readPaths,
  withOrWithout,
} from '../../platform/src/api'
import { landed, parted } from '../../file-ops/src/api'
import type { Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:folder-icons'
export const MOST_FOLDER_ICONS = 400
const LONGEST_ICON = 2048
const LONGEST_TINT = 64
const SETTLING = 700
export function folderIconMap(value: unknown, longest = LONGEST_ICON): Record<string, string> {
  const nameIn = (one: unknown) => {
    const name = isString(one) ? one.trim() : ''
    return name && name.length <= longest ? name : null
  }
  return readPaths(value, nameIn, MOST_FOLDER_ICONS)
}
interface Looks {
  icons: Record<string, string>
  colors: Record<string, string>
}
interface Worn {
  icon: string
  tint: string | null
}
function wornIn(saved: unknown): Worn | null {
  const { icon, tint } = isRecord(saved) ? saved : {}
  return isString(icon) ? { icon, tint: isString(tint) ? tint : null } : null
}
function dressed({ icons, colors }: Looks, at: string, name: string | null, tint: string | null): Looks {
  return name !== null && Object.keys(icons).length >= MOST_FOLDER_ICONS && !(at in icons)
    ? { icons, colors }
    : { icons: withOrWithout(icons, at, name), colors: withOrWithout(colors, at, name === null ? null : tint) }
}
export class FolderIcons extends SharedBySpace<Looks, Record<string, Worn>> {
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      { icons: ['icons', folderIconMap], colors: ['tints', (value) => folderIconMap(value, LONGEST_TINT)] },
      {
        sending: SETTLING,
        lying: {
          read: (saved) => readEach(saved, wornIn),
          cut: ({ icons, colors }, at, root) => {
            const [icon, color] = [parted(icons, at, root), parted(colors, at, root)]
            const went = Object.entries(icon.went).map(([rest, name]) => {
              return [rest, { icon: name, tint: color.went[rest] ?? null }] as const
            })
            return went.length
              ? { left: { icons: icon.left, colors: color.left }, went: Object.fromEntries(went) }
              : null
          },
          lay: (held, at, went, how) =>
            Object.entries(went).reduce((looks, [rest, { icon, tint }]) => {
              const path = landed(at, rest)
              return how === 'back' && path in held.icons ? looks : dressed(looks, path, icon, tint)
            }, held),
        },
      },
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
    this.mine(root, (held) => dressed(held, at, name, tint))
  }
  protected override heard(root: string, said: Said): Partial<Looks> {
    const looks = super.heard(root, said)
    if (said.tints === undefined) delete looks.colors
    return looks
  }
}
