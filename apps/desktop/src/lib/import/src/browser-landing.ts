import type { BrowserId } from '@orden/contracts'
import type { Space } from '../../workspace/src/api'
import type { Arriving } from './run.svelte'
import { arcSidebar } from './arc'
import { droppedLine, withMarks } from './browser-extras'
import { BROWSER_NAMES, browserFile, browserJson, type BrowserProfile, openAccess } from './browsers'
import { chromiumSidebar } from './chromium'
import { firefoxSidebar } from './firefox'
import { mozJson } from './mozlz4'
import type { Sidebar } from './sidebar'
import { landSpaces } from './sidebar-landing'
import { sidebarImport } from './sidebar-plan'
import { type SafariFiles, safariSidebar } from './safari'
import { readSnss, type SnssSession } from './snss'
import { invoke, nameOf } from '../../platform/src/api'

interface Read {
  sidebar: Sidebar
  lost: string[]
}
const CONTAINERS = 'Containers stay in Firefox'
const SAVED = (browser: string) => `Saved tab groups and the reading list stay in ${browser}`
const WORKSPACES = (browser: string) => `${browser}’s workspaces come in as one space`
const KEPT: Partial<Record<BrowserId, (browser: string) => string>> = {
  chrome: SAVED,
  chromium: SAVED,
  brave: SAVED,
  edge: () => 'Workspaces and collections stay in Edge',
  vivaldi: WORKSPACES,
  opera: WORKSPACES,
  'opera-gx': WORKSPACES,
}
export async function landBrowser(profile: BrowserProfile, several: boolean, told: Arriving): Promise<Space> {
  const browser = BROWSER_NAMES[profile.browser]
  const name = several ? `${browser} (${profile.name})` : browser
  const firefox = profile.browser === 'firefox'
  const nothing = `Nothing could be read out of ${browser}.`
  const read = await readProfile(profile, name, told)
  if (!read) throw new Error(nothing)
  const sidebar = await withMarks(read.sidebar, profile.browser, profile.path)
  const { spaces, lost } = sidebarImport(sidebar, new Date(), firefox ? CONTAINERS : null)
  const kept = KEPT[profile.browser]
  const lines = [...lost, ...read.lost, ...droppedLine(sidebar), ...(kept ? [kept(browser)] : [])]
  return landSpaces(spaces, lines, nothing, told)
}
async function readProfile(profile: BrowserProfile, name: string, told: Arriving): Promise<Read | null> {
  if (profile.browser === 'safari') return readSafari(name)
  if (profile.browser === 'firefox') return readFirefox(profile, name, told)
  if (profile.browser === 'arc') return (await readArc(profile, told)) ?? readChromium(profile, name, told)
  return readChromium(profile, name, told)
}
async function readFirefox(profile: BrowserProfile, name: string, told: Arriving): Promise<Read | null> {
  let session: unknown = null
  for (const file of profile.files.filter((one) => one.includes('sessionstore'))) {
    session = await browserFile(told, profile, file, mozJson)
    if (session) break
  }
  let bookmarks: unknown = null
  if (profile.files.includes('places.sqlite')) {
    const args = { browser: 'firefox', profile: profile.path }
    bookmarks = await browserJson(told, 'places.sqlite', invoke('read_browser_places', args))
  }
  const backup = profile.files.find((one) => one.startsWith('bookmarkbackups/'))
  if (!bookmarks && backup) bookmarks = await browserFile(told, profile, backup, mozJson)
  if (!session && !bookmarks) return null
  return { sidebar: firefoxSidebar(session, bookmarks, name), lost: [] }
}
const BOOKMARK_FILES = ['Bookmarks', 'AccountBookmarks']
const isSession = (file: string): boolean =>
  file.startsWith('Sessions') || file === 'Current Session' || file === 'Last Session'
async function readChromium(profile: BrowserProfile, name: string, told: Arriving): Promise<Read | null> {
  let session: SnssSession | null = null
  let locked = false
  for (const file of profile.files.filter(isSession)) {
    const read = await browserFile(told, profile, file, readSnss)
    if (read === 'locked') locked = true
    else if (read) {
      session = read
      break
    }
  }
  const [bookmarks, account] = await Promise.all(
    BOOKMARK_FILES.map(async (file) =>
      profile.files.includes(file) ? await browserFile(told, profile, file, jsonIn) : null,
    ),
  )
  if (!session && !bookmarks && !account) return null
  const lost =
    !session && locked
      ? [`${BROWSER_NAMES[profile.browser]} keeps its open tabs locked, so only its bookmarks came.`]
      : []
  return { sidebar: chromiumSidebar(session, bookmarks, name, account), lost }
}
async function readArc(profile: BrowserProfile, told: Arriving): Promise<Read | null> {
  const said = await browserJson(told, 'StorableSidebar.json', invoke('read_arc_sidebar', { profile: profile.path }))
  const arc = arcSidebar(said, nameOf(profile.path))
  if (!arc) return null
  const lost = arc.stayed ? ['Easels and notes stay in Arc'] : []
  return { sidebar: arc.sidebar, lost }
}
const jsonIn = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes))
const NO_ACCESS = 'no access'
async function readSafari(name: string): Promise<Read | null> {
  let said: string
  try {
    said = await invoke('read_safari')
  } catch (error) {
    if (error === NO_ACCESS || (error instanceof Error && error.message === NO_ACCESS)) {
      await openAccess()
      throw new Error(
        'macOS keeps Safari’s tabs and bookmarks behind Full Disk Access. Turn Orden on there, then ask again.',
        { cause: error },
      )
    }
    return null
  }
  return { sidebar: safariSidebar(JSON.parse(said) as SafariFiles, name), lost: [] }
}
