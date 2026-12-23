import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { providePort, WriteRefused } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

const written: { path: string; content: string }[] = []
const GATED = '/Gated'
vi.mock('../../file-writes/src/api', async (original) => ({
  ...(await original<typeof import('../../file-writes/src/api')>()),
  writeNewNote: (path: string, content: string) => {
    if (path.startsWith(`${GATED}/`)) return Promise.reject(new WriteRefused(path, 'read'))
    written.push({ path, content })
    return Promise.resolve(path)
  },
}))
const READ = '/Theirs'
theirs.add(READ)
const { linkWords, siteDropped } = await import('./dropped-site')
const sites = {
  activeSpace: null,
  device: { expand: () => undefined },
  freeNameOnDisk: async (_dir: string, wanted: string) => wanted,
  showEntry: () => undefined,
  freshEntry: (path: string) => ({ path, name: path, is_dir: false }) as never,
}
test("a link's own words name it", () => {
  expect(linkWords('<a href="https://svelte.dev/docs">Svelte  docs</a>')).toBe('Svelte docs')
  expect(linkWords('')).toBe('')
  expect(linkWords('<meta charset="utf-8"><a href="x"><b>Tom</b> &amp; Jerry&#39;s</a>')).toBe("Tom & Jerry's")
})
test('a character reference no character has is left as written', () => {
  expect(linkWords('<a href="x">a &#x110000; b &#99999999; c</a>')).toBe('a &#x110000; b &#99999999; c')
})
test('a link dropped on the list is a web note there, named by its words or its site', async () => {
  const path = await siteDropped(
    sites,
    '/Space/Read',
    'https://svelte.dev/docs/runes\r\n',
    '<a href="https://svelte.dev/docs/runes">Runes</a>',
  )
  expect(path?.replaceAll('\\', '/')).toBe('/Space/Read/Runes.url')
  expect(written.at(-1)?.content).toContain('URL=https://svelte.dev/docs/runes')
  const bare = await siteDropped(sites, '/Space', 'https://www.bbc.co.uk/news', '')
  expect(bare?.replaceAll('\\', '/')).toBe('/Space/bbc.co.uk.url')
})
test('the first site dropped whose name is punycode is named as itself', async () => {
  const path = await siteDropped(sites, '/Space', 'https://xn--mnchen-3ya.de/', '')
  expect(path?.replaceAll('\\', '/')).toBe('/Space/münchen.de.url')
})
test('nothing for a link no web tab may open', async () => {
  expect(await siteDropped(sites, '/Space', 'javascript:alert(1)', '')).toBeNull()
  expect(await siteDropped(sites, '/Space', 'file:///C:/a.md', '')).toBeNull()
})
test('nothing for a link dropped in a space shared to be read', async () => {
  written.length = 0
  expect(await siteDropped(sites, `${READ}/Links`, 'https://svelte.dev/docs', '')).toBeNull()
  expect(written).toEqual([])
})
test('a link dropped where the gate refuses the write is told so and nothing is made', async () => {
  const { SHARED_TO_READ } = await import('../../platform/src/api')
  const said: string[] = []
  const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
  written.length = 0
  try {
    expect(await siteDropped(sites, GATED, 'https://svelte.dev/docs', '')).toBeNull()
  } finally {
    told()
  }
  expect(said).toEqual([SHARED_TO_READ])
  expect(written).toEqual([])
})
