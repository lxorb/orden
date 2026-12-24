import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { commandRowsLoaded, registerCommandRows } from '@orden/contracts'
import type { MenuGroup, MenuAction, MenuRow } from '../../ui-kit/src/api'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
registerCommandRows('export', async () => (await import('../../export/src/api')).exportCommands)
await commandRowsLoaded()
const { appMenu } = await import('./app-menu')
const { ISSUES_URL, RELEASES_URL, SOURCE_URL } = await import('../../updates/src/links')
const { updates } = await import('../../updates/src/api')
const { isSubmenu, walkableRows } = await import('../../ui-kit/src/api')
const { appCommands } = await import('../../commands/src/api')
const { BY_ID } = await import('../../shortcuts/src/api')
const { workspace } = await import('../../workspace/src/api')
const menu = (): MenuGroup[] => appMenu({ palette: () => undefined, fullscreen: () => undefined })
function group(id: string): MenuGroup {
  const found = menu().find((one) => one.id === id)
  if (!found) throw new Error(`no ${id} group in the menu`)
  return found
}
function rows(id: string): MenuRow[] {
  return group(id).rows.filter((row) => row !== null)
}
function actions(id: string): MenuAction[] {
  return rows(id).filter((row): row is MenuAction => row !== null && !isSubmenu(row))
}
const labels = (id: string): string[] => actions(id).map((row) => row.label)
describe('the shape of the menu', () => {
  test('has the six groups a menu bar has, and no seventh for exporting', () => {
    expect(menu().map((one) => one.id)).toEqual(['file', 'edit', 'paragraph', 'format', 'view', 'help'])
  })
  test('keeps Export under File, as one row with rows of its own, and Find under Edit', () => {
    const submenus = rows('file').filter(isSubmenu)
    expect(submenus.map((one) => one.label)).toEqual(['Export'])
    expect(submenus[0]?.rows.length).toBeGreaterThan(5)
    const find = rows('edit').filter(isSubmenu)
    expect(find.map((one) => one.rows.map((row) => row?.label))).toEqual([
      ['Find', 'Replace', 'Find next', 'Find previous'],
    ])
  })
  test('never goes deeper than one submenu', () => {
    for (const one of menu()) {
      for (const row of one.rows.filter((row) => row !== null && isSubmenu(row))) {
        if (!isSubmenu(row)) continue
        expect(row.rows.filter(isSubmenu), one.id).toEqual([])
      }
    }
  })
})
describe('File', () => {
  test('is making, Export, Print, Version history and closing, and nothing else', () => {
    const read = group('file').rows.map((row) => (row === null ? '---' : row.label))
    const printing = typeof window !== 'undefined' && typeof window.print === 'function'
    expect(read.filter((label) => !/^(New|Close|Reopen)/.test(label))).toEqual([
      '---',
      'Export',
      ...(printing ? ['Print'] : []),
      '---',
      'Version history',
      '---',
    ])
    expect(read[0]).toBe('New note')
    expect(read.at(-1)).toBe('Close window')
  })
  test('greys out what the palette greys out: the history of a note without a file, and folding without a note', () => {
    workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
    workspace.activeSpaceId = 's'
    workspace.openBlank('A note', '# A\n')
    const shut = (all: MenuAction[]) => all.filter((one) => one.disabled).map((one) => one.label)
    for (const rows of [[...actions('file'), ...actions('view')], appCommands()])
      expect(shut(rows)).toEqual(expect.arrayContaining(['Version history', 'Fold', 'Unfold everything']))
    workspace.tabs = []
  })
  test('and every row it gave up is still in the palette and on its key', () => {
    const offered = new Set(appCommands().map((one) => one.id))
    const commands = ['new', 'import', 'space', 'settings']
    for (const id of [...commands, 'close', 'reopen', 'new-window', 'new-private', 'close-window']) {
      expect(offered.has(id), id).toBe(true)
    }
    const keys = ['app.new', 'app.close', 'app.reopen', 'app.new-private', 'app.close-window', 'app.settings']
    for (const id of keys) expect(BY_ID.get(id)?.key, id).toBeTruthy()
  })
  test('and every row only the menu had is in the palette now', () => {
    const offered = appCommands().map((one) => one.label)
    for (const label of [
      ...['Undo', 'Redo', 'Inline math', 'Superscript', 'Subscript', 'Paste as plain text'],
      ...['Find next', 'Find previous', 'Fullscreen'],
      ...["What's new", 'Report an issue', 'Source code'],
    ]) {
      expect(offered, label).toContain(label)
    }
  })
  test('and there is no Save anywhere: not in the palette and not on a key', () => {
    const offered = appCommands().map((one) => one.id)
    expect(offered).not.toContain('save')
    expect(offered).not.toContain('save-as')
    expect(BY_ID.has('app.save')).toBe(false)
    expect(BY_ID.has('app.save-as')).toBe(false)
    expect([...BY_ID.values()].filter((one) => one.key === 'Mod-s')).toEqual([])
  })
})
describe('Edit', () => {
  test('offers both pastes and the search', () => {
    expect(labels('edit')).toEqual([
      'Undo',
      'Redo',
      'Cut',
      'Copy',
      'Paste',
      'Paste as plain text',
      'Select all',
      'Search',
    ])
  })
  test('and the rows that walk from one match to the next, on their keys', () => {
    const find = rows('edit').find(isSubmenu)?.rows ?? []
    const commands = find.flatMap((row) => (row && 'command' in row ? [row.command] : []))
    expect(commands).toEqual(['edit.find', 'edit.replace', 'edit.find-next', 'edit.find-previous'])
  })
})
describe('Paragraph and Format', () => {
  test('offer the blocks a note is written out of', () => {
    for (const label of [
      'Task list',
      'Callout',
      'Footnote',
      'Table of contents',
      'Picture',
      'One heading level up',
      'One heading level down',
    ]) {
      expect(labels('paragraph'), label).toContain(label)
    }
  })
  test('offer a comment, which is the one mark that is not for the reader', () => {
    expect(labels('format')).toContain('Comment')
  })
})
describe('View and Help', () => {
  test('Help opens with the list of keys, and View ends with stepping through a web tab, grey without one', () => {
    expect(labels('help')[0]).toBe('Keyboard shortcuts')
    const last = actions('view').slice(-4)
    expect(last.map((row) => [row.label, row.disabled])).toEqual([
      ['Reload', true],
      ['Hard reload', true],
      ['Back', true],
      ['Forward', true],
    ])
  })
  test('sends a bug to the repository the app is written in', () => {
    expect(labels('help')).toContain('Report an issue')
    expect(ISSUES_URL.startsWith(SOURCE_URL)).toBe(true)
    expect(RELEASES_URL.startsWith(SOURCE_URL)).toBe(true)
  })
  test("opens What's new in the app, with what has come since, not on a web page", () => {
    const news = vi.spyOn(updates, 'showNews').mockResolvedValue(undefined)
    actions('help')
      .find((row) => row.label === "What's new")
      ?.run()
    expect(news).toHaveBeenCalledOnce()
    news.mockRestore()
  })
})
describe('the palette', () => {
  test('ticks the theme in use rather than writing a word beside it', () => {
    const themes = appCommands().filter((one) => one.id.startsWith('theme:'))
    expect(themes.length).toBeGreaterThan(0)
    for (const row of themes) expect(row.hint, row.id).toBeUndefined()
    expect(themes.filter((one) => one.checked).length).toBe(1)
  })
  test('offers the three the scheme can be, one of them ticked', () => {
    const modes = appCommands().filter((one) => one.id.startsWith('scheme:'))
    expect(modes.map((one) => one.id)).toEqual(['scheme:system', 'scheme:dark', 'scheme:light'])
    expect(modes.filter((one) => one.checked).length).toBe(1)
  })
})
describe('where a key may stand in a menu', () => {
  const act = (label: string, disabled = false): MenuAction => ({
    label,
    disabled,
    run: () => undefined,
  })
  test('is every row there is, in the order they are drawn', () => {
    expect(walkableRows([act('one'), act('two'), act('three')])).toEqual([0, 1, 2])
  })
  test('is never a rule between groups', () => {
    expect(walkableRows([act('one'), null, act('two')])).toEqual([0, 2])
  })
  test('is never a row that is greyed out', () => {
    expect(walkableRows([act('one'), act('two', true), act('three')])).toEqual([0, 2])
  })
  test('is a row that leads to more rows, which is where it leads', () => {
    const rows: MenuRow[] = [act('one'), { label: 'Export', rows: [act('as a PDF')] }]
    expect(walkableRows(rows)).toEqual([0, 1])
  })
  test('has nowhere at all in an empty list', () => {
    expect(walkableRows([])).toEqual([])
    expect(walkableRows([null, null])).toEqual([])
  })
  test('is somewhere in the File group, which is live whatever is open', () => {
    expect(walkableRows(group('file').rows).length).toBeGreaterThan(0)
  })
  test('is nowhere in a group where every row is greyed out', () => {
    const paragraph = group('paragraph')
    expect(paragraph.rows.length).toBeGreaterThan(0)
    expect(walkableRows(paragraph.rows)).toEqual([])
  })
})
