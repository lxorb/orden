import type { NotesBrought, PickedFile } from '@orden/contracts'
import { pickFiles, pickFolder } from '../../ui-controls/src/api'
import { busy, message } from '../../ui-kit/src/api'
import { isDesktop } from '../../platform/src/api'
import { landBrowser } from './browser-landing'
import {
  BROWSER_LOGOS,
  BROWSER_NAMES,
  type BrowserProfile,
  type FoundBrowser,
  foundBrowsers,
  ZEN_LOGO,
} from './browsers'
import { folderNameFor } from './folder-name'
import { readers } from './read'
import { type Brought, startImport } from './run.svelte'
import { insideFolder, pickedFolder, type Source, sourcesFrom } from './sources'
import type { Rows } from './table'
import { type Vault, vaults, vaultSources } from './vaults'
import { landZen } from './zen-landing'
import { type ZenProfile, zenProfiles } from './zen-profiles'

const NOT_PICKED: NotesBrought = { picked: false, trouble: null }
const PAGES = { notes: 'pages', files: 'other files' }
class Migrating {
  private asked = $state(0)
  get working(): boolean {
    return this.asked > 0
  }
  vaults = $state.raw<Vault[] | null>(null)
  profiles = $state.raw<ZenProfile[] | null>(null)
  browsers = $state.raw<FoundBrowser[]>([])
  browserProfiles = $state.raw<BrowserProfile[] | null>(null)
  async obsidian() {
    const found = isDesktop ? await vaults() : []
    if (found.length) this.vaults = found
    else await this.folder()
  }
  back() {
    this.vaults = null
    this.profiles = null
    this.browserProfiles = null
  }
  async findBrowsers() {
    if (!isDesktop) return
    this.browsers = await foundBrowsers()
  }
  async browser(found: FoundBrowser) {
    const [only] = found.profiles
    if (found.profiles.length > 1) this.browserProfiles = found.profiles
    else if (only) await this.browserProfile(only, false)
  }
  browserProfile(profile: BrowserProfile, several = true): Promise<NotesBrought> {
    const browser = BROWSER_NAMES[profile.browser]
    this.browserProfiles = null
    const label = several ? `${browser} (${profile.name})` : browser
    return this.bringing({
      label,
      title: label,
      where: profile.path,
      slug: BROWSER_LOGOS[profile.browser],
      words: PAGES,
      land: (told) => landBrowser(profile, several, told),
    })
  }
  async zen() {
    const found = await zenProfiles()
    const [only] = found
    if (found.length > 1) this.profiles = found
    else if (only) await this.zenProfile(only)
    else busy.failed('Zen’s tabs could not be read.')
  }
  zenProfile(profile: ZenProfile): Promise<NotesBrought> {
    this.profiles = null
    return this.bringing({
      label: 'Zen',
      title: 'Zen',
      where: profile.path,
      slug: ZEN_LOGO,
      words: PAGES,
      land: (told) => landZen(profile, told),
    })
  }
  vault(vault: Vault): Promise<NotesBrought> {
    return this.bringing({
      name: vault.name,
      label: `my Obsidian vault “${vault.name}”`,
      where: vault.path,
      read: async () => ({ sources: await vaultSources(vault) }),
    })
  }
  async onlyVault(): Promise<NotesBrought> {
    const found = isDesktop ? await vaults() : []
    const [only] = found
    if (found.length !== 1 || !only) return this.folder()
    return this.vault(only)
  }
  async folder(): Promise<NotesBrought> {
    return this.picked(await pickFolder())
  }
  async files(): Promise<NotesBrought> {
    return this.picked(await pickFiles())
  }
  async picked(picked: readonly PickedFile[], sources?: Source[], rows?: Rows): Promise<NotesBrought> {
    const [first, ...rest] = picked
    if (!first) return NOT_PICKED
    const folder = pickedFolder(picked)
    const title = folder ?? (rest.length ? `${String(picked.length)} files` : first.name)
    return this.bringing({
      name: (format) => folderNameFor(picked, format),
      label: folder ? `the folder “${folder}”` : rest.length ? title : `“${title}”`,
      title,
      read: async () => ({ sources: sources ?? (await sourcesFrom(insideFolder(picked))) }),
      rows,
    })
  }
  todoist(token: string, completed: boolean): Promise<NotesBrought> {
    return this.bringing({
      name: 'Todoist',
      label: 'my Todoist account',
      title: 'Todoist',
      read: async () => {
        const { planOf, readTodoistAccount } = await import('./todoist')
        const account = await readTodoistAccount(fetch, token, { completed }).catch((error: unknown) => {
          throw new Error(message(error, 'Todoist could not be reached.'), { cause: error })
        })
        return { plan: planOf(account) }
      },
    })
  }
  appleNotes(): Promise<NotesBrought> {
    return this.bringing({
      name: 'Apple Notes',
      label: 'my notes in Apple Notes',
      read: async () => {
        const apple = await import('./apple')
        const plan = await apple.readMacNotes().catch((error: unknown) => {
          const fault = apple.notesFault(error)
          throw Object.assign(new Error(fault.said), { noAccess: fault.noAccess })
        })
        return { plan }
      },
    })
  }
  private async bringing(bring: Brought): Promise<NotesBrought> {
    this.asked++
    this.vaults = null
    try {
      if ('read' in bring) await readers()
      return { picked: true, trouble: await startImport(bring) }
    } finally {
      this.asked--
    }
  }
}
export const migrating = new Migrating()
