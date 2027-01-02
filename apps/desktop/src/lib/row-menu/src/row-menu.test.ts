import { SpaceRoles } from '../../../../test/roles'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
const theirs = new SpaceRoles()

providePort('archive', {
  archive: () => Promise.resolve(),
  unarchive: () => Promise.resolve(),
  show: () => Promise.resolve(),
})
const { bookmarkAll, bookmarkEntry } = await import('./api')
const { itemMenu, rowMenu } = await import('./row-menu')
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { hiddenKinds } = await import('../../gates/src/api')
type Entry = import('../../workspace/src/api').Entry
const entry = (path: string, is_dir: boolean, children: Entry[] = []): Entry => ({
  name: path.split('/').pop() ?? path,
  path,
  is_dir,
  modified: 0,
  created: 0,
  children,
})
const note = (path: string) => entry(path, false)
const folder = (path: string, children: Entry[] = []) => entry(path, true, children)
const PAPER = ['Rename', 'Choose an icon', 'Duplicate', 'Archive', 'Delete']
const NOTE = ['New note inside', ...PAPER]
const nested = folder('/s/A', [note('/s/A/A.md'), note('/s/A/B.md')])
const plain = folder('/s/Projects', [note('/s/Projects/plan.md')])
const loose = note('/s/loose.md')
const paper = note('/s/paper.pdf')
const tree = folder('/s', [nested, plain, loose, paper])
function labels(entry: Entry): string[] {
  return rowMenu(entry).flatMap((one) => (one === null ? [] : [one.label]))
}
beforeEach(() => {
  hiddenKinds.change(() => [])
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
  workspace.activeSpaceId = 's'
  workspace.tree = tree
  workspace.clearSelection()
  theirs.clear()
  workspace.archive.forget('/s')
})
describe('every row', () => {
  const rows = [nested, plain, loose, paper]
  test('offers no folder, anywhere, under any name', () => {
    for (const entry of rows) {
      for (const label of labels(entry)) {
        expect(label.toLowerCase(), entry.path).not.toContain('folder')
      }
    }
  })
  test('opens, renames and deletes, in that order', () => {
    for (const entry of rows) {
      const said = labels(entry)
      expect(said, entry.path).not.toContain('Open')
      expect(said, entry.path).toContain('Rename')
      expect(said.at(-1), entry.path).toBe('Delete')
    }
  })
  test('moves on a touch screen only', () => {
    for (const entry of rows) expect(labels(entry), entry.path).not.toContain('Move')
    viewport.device = 'phone'
    try {
      for (const entry of rows) expect(labels(entry), entry.path).toContain('Move')
      workspace.picked.select('/s/loose.md')
      workspace.picked.toggle('/s/paper.pdf')
      expect(labels(loose)).toContain('Move')
    } finally {
      viewport.device = 'desktop'
    }
  })
})
describe('a note', () => {
  test('can hold a note, and can be copied', () => {
    expect(labels(loose)).toEqual(NOTE)
  })
})
describe('a note, with chats to send it to', () => {
  test('offers no Send to chat', async () => {
    const { account } = await import('../../accounts/src/account.svelte')
    Object.defineProperty(account, 'me', { value: 'signed in' })
    expect(labels(loose)).not.toContain('Send to chat')
  })
})
describe('new note inside', () => {
  test('offers every kind, each made in the row', async () => {
    const row = rowMenu(plain).find((one) => one?.label === 'New note inside')
    const kinds = (await row?.more?.()) ?? []
    expect(kinds.map((one) => one?.label)).toEqual(['New note', 'New canvas', 'New notebook', 'New web page'])
    expect(kinds.filter((one) => !one?.icon).map((one) => one?.label)).toEqual([])
    const made = (['createNote', 'createCanvas', 'createPages', 'createWebsite'] as const).map((name) =>
      vi.spyOn(workspace, name).mockResolvedValue(undefined),
    )
    for (const one of kinds) one?.run()
    await vi.waitFor(() => {
      for (const spy of made) expect(spy).toHaveBeenCalledWith('/s/Projects')
    })
  })
})
describe('a note that holds notes', () => {
  test('is the same menu', () => {
    expect(labels(nested)).toEqual(labels(loose))
  })
})
describe('a folder nobody has written a note in', () => {
  test('offers exactly what a note offers', () => {
    expect(labels(plain)).toEqual(labels(nested))
  })
})
describe('a paper', () => {
  test('holds nothing, wears an icon and duplicates as a paper', () => {
    expect(labels(paper)).toEqual(PAPER)
  })
})
describe('a file with nowhere of its own to write an icon', () => {
  const kinds = ['/s/paper.pdf', '/s/photo.png', '/s/Mail.application', '/s/Table.base', '/s/Old.webloc']
  test('still offers the picker, every kind of it', () => {
    for (const path of kinds) expect(labels(note(path)), path).toContain('Choose an icon')
  })
  test('wears the icon from the space, and puts it down again', async () => {
    const { iconChoice } = await import('../../icon-picker/src/api')
    const { chosenIcon } = await import('../../marks/src/api')
    const { wear } = await import('../../icon-picker/src/icon-target')
    const press = (path: string, label: string) =>
      rowMenu(note(path))
        .find((one) => one?.label === label)
        ?.run()
    for (const path of kinds) {
      press(path, 'Choose an icon')
      const asked = iconChoice.target
      expect(asked, path).not.toBeNull()
      if (asked) wear(asked, 'rocket', null)
      iconChoice.close()
      expect(chosenIcon(path), path).toBe('rocket')
      expect(labels(note(path)), path).not.toContain('Remove icon')
      press(path, 'Choose an icon')
      const again = iconChoice.target
      if (again) wear(again, null, null)
      iconChoice.close()
      expect(chosenIcon(path), path).toBeNull()
    }
  })
})
describe('a file the account could share', () => {
  test('is shared, protected and given a cover from the note header, not from the sidebar', () => {
    expect(labels(loose)).toEqual(NOTE)
    expect(labels(nested)).toEqual(NOTE)
    expect(labels(paper)).toEqual(PAPER)
    for (const label of ['Share', 'Protect', 'Set cover', 'Publish']) expect(labels(loose)).not.toContain(label)
  })
})
describe('a row that is part of a selection of several', () => {
  test('stands for the lot, and offers only what makes sense for a lot', () => {
    workspace.picked.select('/s/loose.md')
    workspace.picked.toggle('/s/paper.pdf')
    expect(labels(loose)).toEqual(['Open all', 'Archive', 'Delete 2 items'])
  })
  test('and a tab menu bookmarks the lot, or takes the lot out once all are in', () => {
    const paths = ['/s/loose.md', '/s/A']
    const press = (label: string) =>
      bookmarkAll(paths)
        .find((one) => one?.label === label)
        ?.run()
    press('Add to Essentials')
    expect(workspace.bookmarks.list.map((one) => one.path)).toEqual(['loose.md', 'A/A.md'])
    expect(bookmarkAll(paths).map((one) => one?.label)).toEqual(['Remove from Essentials'])
    press('Remove from Essentials')
    expect(workspace.bookmarks.list).toEqual([])
  })
  test('while a selection of one is an ordinary row', () => {
    workspace.picked.select('/s/loose.md')
    expect(labels(loose)).not.toContain('Open all')
  })
})
describe('a space shared to be read', () => {
  const WRITING = [
    'New note inside',
    'Rename',
    'Move',
    'Choose an icon',
    'Set cover',
    'Change cover',
    'Remove cover',
    'Archive',
    'Duplicate',
    'Delete',
  ]
  test('a row offers to open it and nothing that writes', () => {
    theirs.add('/s')
    viewport.device = 'phone'
    try {
      for (const entry of [nested, plain, loose, paper]) {
        const said = labels(entry)
        expect(said, entry.path).not.toContain('Open')
        for (const label of WRITING) expect(said, entry.path).not.toContain(label)
      }
    } finally {
      viewport.device = 'desktop'
    }
  })
  test('nor does a selection of several', () => {
    theirs.add('/s')
    workspace.picked.select('/s/loose.md')
    workspace.picked.toggle('/s/paper.pdf')
    expect(labels(loose)).toEqual(['Open all'])
  })
})
describe('the archive', () => {
  test('is offered on every row, and not in a space shared to be read', () => {
    for (const entry of [nested, plain, loose, paper]) expect(labels(entry)).toContain('Archive')
    theirs.add('/s')
    expect(labels(loose)).not.toContain('Archive')
  })
  test('offers what is in it to be opened, taken back and deleted, and nothing in a space shared to be read', () => {
    workspace.archive.change('/s', ['A', 'loose.md', 'paper.pdf'], [])
    const inside = nested.children[1]
    for (const entry of [nested, loose, paper, ...(inside ? [inside] : [])])
      expect(labels(entry), entry.path).toEqual(['Open', 'Open in new tab', 'Unarchive', 'Delete'])
    theirs.add('/s')
    for (const entry of [nested, loose, paper]) expect(labels(entry), entry.path).toEqual(['Open', 'Open in new tab'])
  })
  test('and deletes what is archived itself, but no folder something archived is hidden in', () => {
    workspace.archive.change('/s', ['Projects/plan.md'], [])
    expect(workspace.deletable(['/s/Projects/plan.md', '/s/loose.md'])).toEqual(['/s/Projects/plan.md', '/s/loose.md'])
    expect(workspace.deletable(['/s/Projects', '/s/loose.md'])).toEqual(['/s/loose.md'])
  })
  test('and a selection counts only the rows that can go', async () => {
    workspace.archive.change('/s', ['Projects/plan.md'], [])
    workspace.picked.select('/s/loose.md')
    workspace.picked.toggle('/s/Projects')
    expect(labels(loose)).toContain('Delete 1 item')
  })
})
describe('a note in Essentials', () => {
  const words = (entry: Entry) =>
    itemMenu(entry, bookmarkEntry(workspace.bookmarks.forEntry(entry))).flatMap((one) => (one ? [one.label] : []))
  test('has the acts of every other note, and the one that takes it out', () => {
    workspace.bookmarks.toggleAll([workspace.bookmarks.forEntry(loose) ?? { kind: 'note', path: '', text: '' }])
    const own = ['Open in new tab', 'Choose an icon', 'Duplicate', 'Remove from Essentials']
    expect(words(loose)).toEqual([...own, 'Archive', 'Delete'])
    theirs.add('/s')
    expect(words(loose)).toEqual(['Open in new tab', 'Remove from Essentials'])
    theirs.clear()
    workspace.bookmarks.toggleAll([workspace.bookmarks.forEntry(loose) ?? { kind: 'note', path: '', text: '' }])
  })
})
describe('another sync tool’s copy', () => {
  const clash = note('/s/loose (# Name clash 2026-10-05 a1b2c3C #).md')
  const orphan = note('/s/gone (# Name clash 2026-10-05 a1b2c3C #).md')
  beforeEach(() => {
    workspace.tree = folder('/s', [nested, plain, loose, paper, clash, orphan])
  })
  test('offers to compare it with the note it was made of, after the ways to open it', () => {
    const said = labels(clash)
    expect(said[0]).toBe('Compare with original')
    expect(said.at(-1)).toBe('Delete')
  })
  test('and opens the note with the copy to its side', async () => {
    const opened: string[] = []
    const openRow = vi.spyOn(workspace, 'openRow').mockImplementation((path) => {
      opened.push(`here ${path}`)
      return Promise.resolve()
    })
    const openAside = vi.spyOn(workspace, 'openAside').mockImplementation((path) => {
      opened.push(`aside ${path}`)
      return Promise.resolve()
    })
    rowMenu(clash)
      .find((one) => one?.label === 'Compare with original')
      ?.run()
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    expect(opened).toEqual(['here /s/loose.md', `aside ${clash.path}`])
    openRow.mockRestore()
    openAside.mockRestore()
  })
  test('is the plain menu once the note it was made of has gone', () => {
    expect(labels(orphan)).toEqual(labels(loose))
  })
})
describe('search', () => {
  test('is never left out from a row', () => {
    for (const entry of [nested, plain, loose, paper]) {
      expect(labels(entry)).not.toContain('Search here again')
    }
  })
  test('but a row left out before can be searched again, and only that row', () => {
    workspace.excluded.toggle(plain.path)
    const inside = plain.children[0]
    expect(labels(plain)).toContain('Search here again')
    expect(inside && labels(inside)).not.toContain('Search here again')
    rowMenu(plain)
      .find((one) => one?.label === 'Search here again')
      ?.run()
    expect(workspace.excluded.has(plain.path)).toBe(false)
    expect(labels(plain)).not.toContain('Search here again')
  })
})
describe('the undo', () => {
  test('is not in a row’s menu, nor a selection’s', () => {
    const undo = vi.spyOn(workspace.undone, 'label', 'get').mockReturnValue('Undo deleting plan')
    expect(labels(loose).at(-1)).toBe('Delete')
    workspace.picked.select('/s/loose.md')
    workspace.picked.toggle('/s/paper.pdf')
    expect(labels(loose).at(-1)).toBe('Delete 2 items')
    undo.mockRestore()
  })
})
describe('on a touch screen', () => {
  test('a row opens in a new tab from its menu, a folder without a note of its own does not', () => {
    viewport.device = 'phone'
    try {
      expect(labels(loose)[0]).toBe('Open in new tab')
      expect(labels(nested)[0]).toBe('Open in new tab')
      expect(labels(plain)).not.toContain('Open in new tab')
      theirs.add('/s')
      expect(labels(loose)[0]).toBe('Open in new tab')
    } finally {
      viewport.device = 'desktop'
    }
    expect(labels(loose)).not.toContain('Open in new tab')
  })
})
