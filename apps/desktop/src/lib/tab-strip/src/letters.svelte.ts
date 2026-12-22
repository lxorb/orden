import { defaultKeyFor } from '@orden/editor'
import { untrack } from 'svelte'
import { rowName, insideSpace, isString, Kept, recordOf } from '../../platform/src/api'
import { FIXED_ENTRIES, SHORTCUTS } from '../../shortcuts/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { isTile } from '../../space-kept/src/api'
import { workspace } from '../../workspace/src/api'
import { lettersFor, takenUnderAlt } from './letters'

class EssentialLetters {
  private readonly kept = new Kept('orden:essential-letters', (saved) => recordOf(saved, isString))
  get given(): Record<string, string> {
    const given = this.reckoned
    untrack(() => this.remember(given))
    return given
  }
  private readonly reckoned = $derived.by((): Record<string, string> => {
    const platform = shortcuts.platform
    const root = workspace.activeSpace?.root
    if (platform === 'mac' || root === undefined) return {}
    const essentials = workspace.bookmarks.list.filter(isTile).flatMap((mark) => {
      const path = insideSpace(root, mark.path)
      const entry = workspace.entryAt(path)
      return entry && !entry.is_dir ? [{ path, name: rowName(entry.name, false) }] : []
    })
    if (!essentials.length) return {}
    const taken = takenUnderAlt(
      [
        ...SHORTCUTS.map((one) => shortcuts.keyFor(one.id)),
        ...FIXED_ENTRIES.map((one) => defaultKeyFor(one, platform)),
      ],
      platform,
    )
    return lettersFor(
      essentials,
      untrack(() => this.kept.value),
      taken,
    )
  })
  pathOf(letter: string): string | null {
    for (const [path, worn] of Object.entries(this.given)) if (worn === letter) return path
    return null
  }
  private remember(given: Record<string, string>) {
    if (Object.entries(given).every(([path, letter]) => this.kept.value[path] === letter)) return
    this.kept.change((kept) => ({ ...kept, ...given }))
  }
}
export const essentialLetters = new EssentialLetters()
