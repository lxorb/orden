import { findLinks } from '@orden/markdown/links'
import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
// @vitest-environment jsdom
import { EVERYWHERE } from '@orden/contracts'
import { contrastCss } from '@orden/themes/contrast'
import { graphiteCss } from '@orden/themes/graphite'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { stamped, theme } from '../../theme/src/api'
import '../../theme-ports'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

const world = vi.hoisted(() => ({
  active: null as { doc: string; name: string; path: string | null; note: object } | null,
  asked: 0,
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    wordsNow: () => {
      world.asked += 1
    },
    get active() {
      return world.active
    },
    rootHolding: () => null,
    protection: { locked: () => false },
  },
}))
vi.mock('../../modes/src/api', () => ({
  choices: { page: undefined, exportAppearance: 'light' },
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    embedSource: () => null,
    embedNote: (name: string) => Promise.resolve({ path: `/s/Work/${name}.md`, content: name }),
    relativeTarget: () => '../Q1: costs/Why?.md',
    spaceRead: () => Promise.resolve(),
  },
  picturesOf: () => () => null,
  pictureBeside: () => (path: string) => path,
  picturesWrittenOut: (source: string) => source,
  picturePath: (src: string) =>
    ({ 'R&D.png': '/space/Notes/R&D.png', 'attachments/cat.png': '/space/attachments/cat.png' })[src] ?? null,
}))
const lands = vi.hoisted(() => new Map<string, string>())
const themeFiles = vi.hoisted(() => new Map<string, string>())
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args?: { path?: string }) => {
    if (command === 'list_themes')
      return Promise.resolve(
        [...themeFiles.keys()].map((id) => ({ id: `file:${id}`, name: id, path: `/themes/${id}` })),
      )
    if (command === 'read_theme')
      return Promise.resolve(themeFiles.get(args?.path?.slice('/themes/'.length) ?? '') ?? '')
    if (command !== 'held_at') return Promise.resolve('')
    const path = lands.get(args?.path ?? '') ?? args?.path ?? ''
    const root = (one: string) => /^\/s\/[^/]+(?=\/)/.exec(one)?.[0] ?? null
    return Promise.resolve({ root: root(path), written: root(args?.path ?? ''), path })
  },
  isNative: false,
  assetPath: () => null,
}))
const { openTarget, renderOptions } = await import('./context')
const open = (path: string | null) => ({ doc: '# Plan', name: 'Plan.md', path, note: { path, shared: null } })
test('the open note is read after everything holding words of its own has handed them over', () => {
  world.active = open('Notes/plan.canvas')
  const before = world.asked
  openTarget()
  expect(world.asked).toBe(before + 1)
})
describe('the render options for the open note', () => {
  test('link another note under the name its own export has on a disk', async () => {
    world.active = open('Notes/plan.md')
    const [link] = findLinks('[[Why?]]')
    expect(link && (await renderOptions(openTarget(), EVERYWHERE)).link?.(link)).toBe('../Q1： costs/Why？.md')
  })
  test('show its HTML as characters when it is somebody else’s', async () => {
    world.active = open('/theirs/plan.md')
    theirs.share('/theirs')
    expect((await renderOptions(openTarget(), EVERYWHERE)).escapeHtml).toBe(true)
  })
  test('find a picture where the note shows it, and leave one nowhere as written', async () => {
    world.active = open('/space/Notes/Day/plan.md')
    const { resolveImage } = await renderOptions(openTarget(), EVERYWHERE)
    expect(await resolveImage?.('attachments/cat.png')).toBe('/space/attachments/cat.png')
    expect(await resolveImage?.('gone.png')).toBe('gone.png')
  })
  test('leave it markup when it is the reader’s own', async () => {
    world.active = open('Notes/plan.md')
    expect((await renderOptions(openTarget(), EVERYWHERE)).escapeHtml).toBe(false)
  })
  test('look a picture up by the name it has, not as the page writes it', async () => {
    world.active = open('Notes/plan.md')
    expect(await (await renderOptions(openTarget(), EVERYWHERE)).resolveImage?.('R&amp;D.png')).toBe(
      '/space/Notes/R&D.png',
    )
  })
  test('leave out a note embedded for a reach when its file really lies outside that reach', async () => {
    world.active = open('/s/Work/Plan.md')
    lands.set('/s/Work/Linked.md', '/s/Home/Secret.md')
    try {
      const { readNote } = await renderOptions(openTarget(), (path) => path.startsWith('/s/Work/'))
      expect([await readNote?.('Linked'), await readNote?.('Own')]).toEqual([
        null,
        expect.objectContaining({ path: '/s/Work/Own.md' }),
      ])
    } finally {
      lands.clear()
    }
  })
})
describe('an export that looks as the app does', () => {
  const PAIR = `[data-theme=light] { --bg: #fff; }\n[data-theme=dark] { --bg: #000; }`
  const carried = async () => (await renderOptions(openTarget(), EVERYWHERE, undefined, 'app')).css
  beforeEach(async () => {
    world.active = open('Notes/plan.md')
    themeFiles.clear()
    theme.select('default')
    theme.setScheme('dark')
    await theme.reload()
  })
  test('carries the sheet of a built-in theme worn, Graphite or Contrast, in the scheme worn', async () => {
    theme.select('graphite')
    expect(await carried()).toBe(graphiteCss)
    expect((await renderOptions(openTarget(), EVERYWHERE, undefined, 'app')).scheme).toBe('dark')
    theme.select('contrast')
    expect(await carried()).toBe(contrastCss)
  })
  test('carries the sheet of a theme file worn', async () => {
    themeFiles.set('rose', PAIR)
    await theme.reload()
    theme.select('file:rose')
    expect(await carried()).toBe(PAIR)
  })
  test('carries no sheet for Classic', async () => {
    theme.select('default')
    expect(await carried()).toBe('')
  })
  test('carries no sheet for Glass and Wallpaper, which have one but are made to be seen through', async () => {
    for (const id of ['glass', 'wallpaper']) {
      theme.select(id)
      expect(await theme.wornSheet()).not.toBe('')
      expect(await carried()).toBe('')
    }
  })
  test('carries the built-in Graphite for the store copy worn before it was built in, as the copy carried', async () => {
    themeFiles.set(
      'graphite',
      stamped({ id: 'graphite', name: 'Graphite', author: 'Orden', version: '2.0.0' }, graphiteCss),
    )
    theme.select('file:graphite')
    await theme.reload()
    expect(theme.id).toBe('graphite')
    expect(await carried()).toBe(graphiteCss)
  })
})
