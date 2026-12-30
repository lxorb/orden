import { providePort, webPages } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { toBase64 } from '../../platform/src/bytes'
import { readShortcut } from '@orden/scan/shortcut'
import { SIDEBAR as ARC } from './arc.fixture'
import type { BrowserProfile } from './browsers'
import * as chromium from './chromium.fixture'
import { BOOKMARKS, SESSION } from './firefox.fixture'
import * as safariFiles from './safari.fixture'
import type { Planned } from './plan'
import type { Arriving } from './run.svelte'
import { mozLz4Of } from './zen.fixture'

const files = new Map<string, unknown>()
let places: unknown = BOOKMARKS
let safari: unknown = null
let arc: unknown = null
let marksOf: Record<string, string> = {}
let refuses = false
const asked: string[] = []
const written: { root: string; files: Planned[] }[] = []
const spaces: { id: string; name: string; root: string }[] = []
const marks: { path: string }[] = []
const packed = (value: unknown) => toBase64(mozLz4Of(new TextEncoder().encode(JSON.stringify(value))))
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    asked.push(`${command} ${String(args.file ?? args.profile)}`)
    if (command === 'read_browser_file') {
      const held = files.get(String(args.file))
      return held === undefined ? Promise.reject(new Error('no such file')) : Promise.resolve(held)
    }
    if (command === 'read_browser_places') {
      return places === null ? Promise.reject(new Error('locked')) : Promise.resolve(JSON.stringify(places))
    }
    if (command === 'read_safari') {
      return typeof safari === 'string' ? Promise.reject(new Error(safari)) : Promise.resolve(JSON.stringify(safari))
    }
    if (command === 'read_browser_icons') {
      const pages = args.pages as string[]
      return Promise.resolve(
        JSON.stringify(Object.fromEntries(pages.flatMap((page) => (marksOf[page] ? [[page, marksOf[page]]] : [])))),
      )
    }
    if (command === 'read_arc_sidebar') {
      return Promise.resolve(JSON.stringify(arc))
    }
    if (command === 'open_full_disk_access') return Promise.resolve()
    if (command === 'read_note') return Promise.reject(new Error('not found'))
    return Promise.reject(new Error(`no ${command} here`))
  },
  isDesktop: true,
}))
vi.mock('./apply', () => ({
  UNWRITABLE: 'unwritable',
  importSpace: async (placed: (named: (path: string) => string) => Planned[], wanted: string) => {
    const { workspace } = await import('../../workspace/src/api')
    const space = await workspace.addSpace(wanted)
    if (!space) throw new Error('unwritable')
    const named = (path: string) => path
    const files = placed(named)
    written.push({ root: space.root, files })
    return { space, landed: files, named }
  },
}))
providePort('web.pages', {
  ...webPages(),
})
vi.mock('../../workspace/src/api', () => {
  let active: string | null = null
  return {
    workspace: {
      spaces,
      get activeSpaceId() {
        return active
      },
      addSpace: (name: string) => {
        if (refuses) return Promise.reject(new Error('the disk said no'))
        const space = { id: name, name, root: `/spaces/${name}` }
        spaces.push(space)
        active = space.id
        return Promise.resolve(space)
      },
      showSpace: (id: string) => {
        active = id
        return Promise.resolve()
      },
      arranged: { set: () => undefined },
      sorting: { settle: () => undefined },
      setIcon: () => undefined,
      folderIcons: { iconOf: () => null },
      setFolderIcon: () => undefined,
      bookmarks: {
        has: (mark: { path: string }) => marks.some((one) => one.path === mark.path),
        toggleAll: (added: typeof marks) => void marks.push(...added),
      },
    },
  }
})
const { landBrowser } = await import('./browser-landing')
const ENGINES = {
  version: 14,
  engines: [{ id: 'ddg', _name: 'DuckDuckGo', _isConfigEngine: true, _metaData: {} }],
  metaData: { appDefaultEngineId: 'google', defaultEngineId: 'ddg' },
}
const arriving = (): Arriving => ({ landed: [], failed: [], lost: [] })
let told = arriving()
const FIREFOX: BrowserProfile = {
  browser: 'firefox',
  name: 'default-release',
  path: '/firefox/x1.default-release',
  files: [
    'sessionstore-backups/recovery.jsonlz4',
    'sessionstore.jsonlz4',
    'places.sqlite',
    'bookmarkbackups/bookmarks-2026-10-17.jsonlz4',
  ],
}
beforeEach(() => {
  files.clear()
  places = BOOKMARKS
  safari = null
  arc = null
  marksOf = {}
  refuses = false
  asked.length = 0
  written.length = 0
  spaces.length = 0
  told = arriving()
  marks.length = 0
})
describe('a Firefox profile brought into Orden', () => {
  test('is a space of its tabs, its pinned tab an Essential, its bookmarks a folder', async () => {
    files.set('sessionstore.jsonlz4', packed(SESSION))
    const space = await landBrowser(FIREFOX, false, told)
    expect(space.name).toBe('Firefox')
    const paths = written[0]?.files.map((one) => one.path) ?? []
    expect(paths).toContain('Mail.url')
    expect(paths).toContain('Docs/The guide.url')
    expect(paths).toContain('Saved groups/Trip/Hotel.url')
    expect(paths).toContain('Bookmarks/Bookmarks toolbar/Work/Board.url')
    expect(marks).toEqual([{ kind: 'note', path: 'Mail.url', text: '' }])
    expect(told.lost).toEqual(['Containers stay in Firefox', '2 pages not on the web stay behind'])
    expect(asked[0]).toBe('read_browser_file sessionstore-backups/recovery.jsonlz4')
  })
  test("wears its sites' marks and brings only its tabs and bookmarks, never its history", async () => {
    files.set('sessionstore.jsonlz4', packed(SESSION))
    marksOf = { 'https://mail.example.com/': 'data:image/png;base64,iVBORw0KGgo=' }
    await landBrowser({ ...FIREFOX, files: [...FIREFOX.files, 'favicons.sqlite'] }, false, told)
    const mail = written[0]?.files.find((one) => one.path === 'Mail.url')
    expect(mail?.kind === 'note' && readShortcut(mail.text)?.icon).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(asked.some((one) => one.includes('history'))).toBe(false)
  })
  test('leaves the search engine here alone and says nothing of the one the browser had', async () => {
    files.set('sessionstore.jsonlz4', packed(SESSION))
    files.set('search.json.mozlz4', packed(ENGINES))
    await landBrowser({ ...FIREFOX, files: [...FIREFOX.files, 'search.json.mozlz4'] }, false, told)
    expect(asked.some((one) => one.includes('search.json'))).toBe(false)
    expect(told.lost.join(' ')).not.toMatch(/search/i)
  })
  test("takes the day's copy of the bookmarks where the database cannot be read", async () => {
    places = null
    files.set('bookmarkbackups/bookmarks-2026-10-17.jsonlz4', packed(BOOKMARKS))
    await landBrowser(FIREFOX, true, told)
    expect(spaces.map((one) => one.name)).toEqual(['Firefox (default-release)'])
    expect(written[0]?.files.map((one) => one.path)).toContain('Bookmarks/Bookmarks menu/Recipes.url')
  })
  test('says why when its space cannot be made', async () => {
    files.set('sessionstore.jsonlz4', packed(SESSION))
    refuses = true
    await expect(landBrowser(FIREFOX, false, told)).rejects.toThrow('the disk said no')
  })
  test('says so when nothing of the profile can be read', async () => {
    places = null
    await expect(landBrowser(FIREFOX, false, told)).rejects.toThrow('Nothing could be read out of Firefox.')
    expect(spaces).toEqual([])
  })
})
const CHROME: BrowserProfile = {
  browser: 'chrome',
  name: 'Person 1',
  path: '/chrome/Default',
  files: ['Bookmarks', 'Sessions/Session_13436813666016900', 'Sessions_Encrypted/Session_2'],
}
const PREFERENCES = {
  default_search_provider_data: { template_url_data: { keyword: 'duckduckgo.com', short_name: 'DuckDuckGo' } },
}
const bookmarksFile = () => toBase64(new TextEncoder().encode(JSON.stringify(chromium.BOOKMARKS)))
describe('a Chrome profile brought into Orden', () => {
  test('is a space of its tabs and groups, its pinned tab an Essential, its bookmarks a folder', async () => {
    files.set('Bookmarks', bookmarksFile())
    files.set('Sessions/Session_13436813666016900', chromium.SESSION)
    const space = await landBrowser(CHROME, false, told)
    expect(space.name).toBe('Chrome')
    const paths = written[0]?.files.map((one) => one.path) ?? []
    expect(paths).toContain('mail.example.com.url')
    expect(paths).toContain('Docs/docs.example.com guide.url')
    expect(paths).toContain('Bookmarks/Bookmarks bar/Work/Board.url')
    expect(marks).toEqual([{ kind: 'note', path: 'mail.example.com.url', text: '' }])
    expect(told.lost).toEqual([
      '1 page not on the web stays behind',
      'Saved tab groups and the reading list stay in Chrome',
    ])
  })
  test('leaves the search engine here alone, whatever its Preferences say', async () => {
    files.set('Bookmarks', bookmarksFile())
    files.set('Preferences', toBase64(new TextEncoder().encode(JSON.stringify(PREFERENCES))))
    await landBrowser({ ...CHROME, files: [...CHROME.files, 'Preferences'] }, false, told)
    expect(asked.some((one) => one.includes('Preferences'))).toBe(false)
    expect(told.lost.join(' ')).not.toMatch(/search/i)
  })
  test("brings the Google account's bookmarks a signed-in profile keeps apart", async () => {
    const account = {
      roots: {
        bookmark_bar: {
          children: [{ type: 'url', url: 'https://wiki.example.com/', name: 'Wiki' }],
        },
      },
    }
    files.set('AccountBookmarks', toBase64(new TextEncoder().encode(JSON.stringify(account))))
    await landBrowser({ ...CHROME, files: ['AccountBookmarks', ...CHROME.files] }, false, told)
    const paths = written[0]?.files.map((one) => one.path) ?? []
    expect(paths).toEqual(['Bookmarks/Bookmarks bar/Wiki.url'])
  })
  test('brings the bookmarks alone where the session is encrypted, and says so', async () => {
    files.set('Bookmarks', bookmarksFile())
    files.set('Sessions_Encrypted/Session_2', toBase64(chromium.LOCKED))
    await landBrowser(CHROME, false, told)
    const paths = written[0]?.files.map((one) => one.path) ?? []
    expect(paths.every((path) => path.startsWith('Bookmarks/'))).toBe(true)
    expect(told.lost).toEqual([
      'Chrome keeps its open tabs locked, so only its bookmarks came.',
      '1 page not on the web stays behind',
      'Saved tab groups and the reading list stay in Chrome',
    ])
  })
})
describe('an Arc profile brought into Orden', () => {
  const ARC_PROFILE: BrowserProfile = {
    browser: 'arc',
    name: 'Default',
    path: '/Users/me/Library/Application Support/Arc/User Data/Default',
    files: ['Sessions/Session_13436813666016900', 'History', 'Favicons'],
  }
  test('is a space for each of its spaces, its Favorites the Essentials', async () => {
    arc = ARC
    files.set('Sessions/Session_13436813666016900', chromium.SESSION)
    const space = await landBrowser(ARC_PROFILE, false, told)
    expect(space.name).toBe('Personal')
    expect(spaces.map((one) => one.name)).toEqual(['Personal', 'Work'])
    expect(marks.map((one) => one.path)).toEqual(['Inbox.url', 'Calendar.url'])
    expect(told.lost).toEqual(['Easels and notes stay in Arc'])
    expect(asked).not.toContain('read_browser_file Sessions/Session_13436813666016900')
  })
  test('is read as any Chromium where Arc keeps no sidebar', async () => {
    files.set('Sessions/Session_13436813666016900', chromium.SESSION)
    const space = await landBrowser(ARC_PROFILE, false, told)
    expect(space.name).toBe('Arc')
    expect(told.failed).toEqual([])
  })
})
const words = (text: string) => toBase64(new TextEncoder().encode(text))
test.each([
  [FIREFOX, 'sessionstore.jsonlz4', words('mozLz40\0 broken')],
  [CHROME, 'Bookmarks', words('{"roots": {"bookmark_bar"')],
  [CHROME, 'Sessions/Session_13436813666016900', words('no session at all')],
])(
  'a file that is there and cannot be made out is listed as not read, the rest of the profile comes',
  async (profile, file, bytes) => {
    files.set('Bookmarks', bookmarksFile())
    files.set('Sessions/Session_13436813666016900', chromium.SESSION)
    files.set(file, bytes)
    await landBrowser({ ...profile, files: [...new Set([file, ...profile.files])] }, false, told)
    expect(written).not.toEqual([])
    expect(told.failed).toContainEqual({ path: file, why: 'Could not be read.' })
  },
)
const SAFARI: BrowserProfile = {
  browser: 'safari',
  name: 'Safari',
  path: '/Users/me/Library/Safari',
  files: [],
}
describe('Safari brought into Orden', () => {
  test('is a space of its tab groups, its pinned tab, its bookmarks and its Reading List', async () => {
    safari = { bookmarks: safariFiles.BOOKMARKS, tabs: safariFiles.TABS, session: null }
    const space = await landBrowser(SAFARI, false, told)
    expect(space.name).toBe('Safari')
    const paths = written[0]?.files.map((one) => one.path) ?? []
    expect(paths).toContain('Cars/One.url')
    expect(paths).toContain('Bookmarks/Favorites/Work/Wiki.url')
    expect(paths).toContain('Reading List/A long read.url')
    expect(marks).toEqual([{ kind: 'note', path: 'Mail.url', text: '' }])
    expect(told.lost).toEqual(['1 page not on the web stays behind'])
  })
  test('opens Full Disk Access and says why where macOS kept the files back', async () => {
    safari = 'no access'
    await expect(landBrowser(SAFARI, false, told)).rejects.toThrow(
      'macOS keeps Safari’s tabs and bookmarks behind Full Disk Access. Turn Orden on there, then ask again.',
    )
    expect(asked).toContain('open_full_disk_access undefined')
    expect(spaces).toEqual([])
  })
})
