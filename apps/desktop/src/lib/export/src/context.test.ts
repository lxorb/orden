import { findLinks } from '@orden/markdown/links'
import { SpaceRoles } from '../../../../test/roles'
// @vitest-environment jsdom
import { EVERYWHERE } from '@orden/contracts'
import { contrastCss } from '@orden/themes/contrast'
import { glassCss } from '@orden/themes/glass'
import { graphiteCss } from '@orden/themes/graphite'
import { wallpaperCss } from '@orden/themes/wallpaper'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { stamped, theme } from '../../theme/src/api'
import '../../theme-ports'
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
    rootAround: () => null,
    protection: { locked: () => false },
  },
}))
vi.mock('../../modes/src/api', () => ({
  choices: { page: undefined, exportAppearance: 'light' },
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    embedNote: (name: string) =>
      Promise.resolve({ path: `/s/Work/${name}.md`, text: `${name} \`[@Mira](orden://person/ab-12)\`` }),
    relativeTarget: () => '../Q1: costs/Why?.md',
    spaceRead: () => Promise.resolve(),
  },
  picturesOf: () => () => null,
  pictureBeside: () => (path: string) => path,
  picturePath: (src: string) =>
    ({ 'R&D.png': '/space/Notes/R&D.png', 'attachments/cat.png': '/space/attachments/cat.png' })[src] ?? null,
}))
vi.mock('../../link-index/src/late', () => ({ picturesWrittenOut: (source: string) => source }))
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
  test('leave out a note embedded for a reach when its file really lies outside that reach, and write no id of another', async () => {
    world.active = open('/s/Work/Plan.md')
    lands.set('/s/Work/Linked.md', '/s/Home/Secret.md')
    try {
      const { readNote } = await renderOptions(openTarget(), (path) => path.startsWith('/s/Work/'))
      expect([await readNote?.('Linked'), await readNote?.('Own')]).toEqual([
        null,
        { path: '/s/Work/Own.md', text: 'Own `@Mira`' },
      ])
    } finally {
      lands.clear()
    }
  })
})
describe('an export that looks as the app does', () => {
  const PAIR = `[data-theme=light] { --bg: #fff; }\n[data-theme=dark] { --bg: #000; }`
  const looks = () => renderOptions(openTarget(), EVERYWHERE, undefined, 'app')
  const carried = async () => (await looks()).css
  beforeEach(async () => {
    world.active = open('Notes/plan.md')
    themeFiles.clear()
    theme.select('default')
    theme.setScheme('dark')
    await theme.reload()
  })
  test('carries the sheet of a built-in theme worn, Graphite or Contrast, in the scheme worn', async () => {
    theme.select('graphite')
    expect(await carried()).toContain(graphiteCss)
    expect((await looks()).scheme).toBe('dark')
    theme.select('contrast')
    expect(await carried()).toContain(contrastCss)
  })
  test('carries the sheet of a theme file worn', async () => {
    themeFiles.set('rose', PAIR)
    await theme.reload()
    theme.select('file:rose')
    expect(await looks()).toMatchObject({
      css: expect.stringContaining(PAIR),
      printed: { scheme: 'light', css: expect.stringContaining(PAIR) },
    })
  })
  test('is printed as Classic is when the theme worn is dark only', async () => {
    themeFiles.set('night', ':root { --bg: #000; }')
    await theme.reload()
    theme.select('file:night')
    const { css, printed } = await looks()
    theme.select('default')
    expect(css).toContain('--bg: #000')
    expect(printed).toEqual((await looks()).printed)
  })
  test('carries the colours of Glass and Wallpaper, and never the picture behind the window', async () => {
    theme.select('glass')
    expect(await carried()).toContain(glassCss)
    theme.select('wallpaper')
    expect(await carried()).toContain(wallpaperCss)
    expect(await carried()).not.toContain('--wallpaper-picture:')
  })
  test('carries what is chosen among the settings the theme offers', async () => {
    const dial = '--orden-setting-warmth: range "Warmth" 0 100 40 %;'
    themeFiles.set('warm', `:root { ${dial} }`)
    await theme.reload()
    theme.select('file:warm')
    await vi.waitFor(() => expect(theme.settings.map((one) => one.id)).toContain('warmth'))
    theme.set('warmth', 70)
    expect(await carried()).toContain('--orden-warmth: 70%;')
  })
  test('carries the built-in Graphite for the store copy worn before it was built in, as the copy carried', async () => {
    themeFiles.set(
      'graphite',
      stamped({ id: 'graphite', name: 'Graphite', author: 'Orden', version: '2.0.0' }, graphiteCss),
    )
    theme.select('file:graphite')
    await theme.reload()
    expect(theme.id).toBe('graphite')
    expect(await carried()).toContain(graphiteCss)
  })
})
