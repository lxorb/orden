import { pressLoaded, type NotesBrought } from '@orden/contracts'
import { busy } from '../../ui-kit/src/api'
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
import { type Brought, startImport } from './run.svelte'
import { insideFolder, pickedFolder, sourcesFrom } from './sources'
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
    const { pickFolder } = await pressLoaded(() => import('../../ui-controls/src/api'))
    const picked = await pickFolder()
    const name = pickedFolder(picked)
    if (!name) return NOT_PICKED
    return this.bringing({
      name,
      label: `the folder “${name}”`,
      read: async () => ({ sources: await sourcesFrom(insideFolder(picked)) }),
    })
  }
  async files(): Promise<NotesBrought> {
    const { pickFiles } = await pressLoaded(() => import('../../ui-controls/src/api'))
    const picked = await pickFiles()
    if (!picked.length) return NOT_PICKED
    const [first] = picked
    return this.bringing({
      name: (format) => folderNameFor(picked, format),
      label: picked.length === 1 && first ? `“${first.name}”` : `${String(picked.length)} files`,
      title: picked.length === 1 && first ? first.name : `${String(picked.length)} files`,
      read: async () => ({ sources: await sourcesFrom(picked) }),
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
      return { picked: true, trouble: await startImport(bring) }
    } finally {
      this.asked--
    }
  }
}
export const migrating = new Migrating()
