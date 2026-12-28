import { beforeEach, expect, test } from 'vitest'

const { essentials, landsAt, placeAt, workspace } = await import('./api')
const { landed } = await essentials()
type Dropped = import('./api').Dropped
const file = (path: string, is_dir = false) => {
  return { name: path.slice(path.lastIndexOf('/') + 1), path, is_dir, modified: 0, created: 0, children: [] }
}
const note = (path: string) => ({ kind: 'note' as const, path, text: '' })
const byId = (id: string) => document.getElementById(id)!
let under: string
async function dropOn(id: string, meanwhile: () => void): Promise<Dropped | 'lost'> {
  let come: (code: object) => void = () => undefined
  const code = new Promise<object>((done) => (come = done))
  under = id
  const said = new Promise<Dropped | 'lost'>((tell) => {
    landsAt(
      code,
      { x: 5, y: 5 },
      (_, place) => tell(place),
      () => tell('lost'),
    )
  })
  meanwhile()
  come({})
  return said
}
beforeEach(() => {
  workspace.changeSpaces(() => [
    { id: 's', name: 'Space', root: '/space' },
    { id: 't', name: 'Other', root: '/other' },
  ])
  workspace.activeSpaceId = 's'
  workspace.tree = { ...file('/space', true), children: ['a', 'b', 'c'].map((one) => file(`/space/${one}.md`)) }
  workspace.bookmarks.put('/space', [note('a.md'), note('b.md')])
  document.body.innerHTML = `
    <button id="row" data-path="/space/Trip" aria-expanded="false"></button>
    <ul data-bookmark-drop><li id="tile" data-at="1"></li></ul>
    <main id="chat" data-chat-drop="one"></main>`
  document.elementsFromPoint = () => [byId(under)]
})
test('a drop whose code comes late goes where it was let go of, whatever the elements stand for by then', async () => {
  expect(await dropOn('row', () => (byId('row').dataset.path = '/space/Work'))).toMatchObject({
    row: { path: '/space/Trip', folder: true },
  })
  expect(await dropOn('chat', () => (byId('chat').dataset.chatDrop = 'two'))).toMatchObject({ chat: 'one' })
})
test('the essential let go of beside is the nearest tile of the grid, past its middle or not', () => {
  const [a, b, c] = ['a.md', 'b.md', 'c.md'].map(note)
  workspace.bookmarks.put('/space', [a!, b!, c!])
  const grid = document.querySelector('ul')!
  grid.innerHTML = '<li data-at="0"></li><li data-at="1"></li><li data-at="2"></li>'
  const boxes = [new DOMRect(0, 0, 50, 40), new DOMRect(54, 0, 50, 40), new DOMRect(0, 44, 50, 40)]
  for (const [at, tile] of [...grid.children].entries()) tile.getBoundingClientRect = () => boxes[at]!
  document.elementsFromPoint = () => [grid]
  const at = (x: number, y: number) => placeAt({ x, y }).kept
  expect(at(60, 20)).toEqual({ beside: b, after: false, inGrid: true })
  expect(at(51, 20)).toEqual({ beside: a, after: true, inGrid: true })
  expect(at(53, 20)).toEqual({ beside: b, after: false, inGrid: true })
  expect(at(90, 70)).toEqual({ beside: c, after: true, inGrid: true })
  grid.innerHTML = ''
  expect(at(0, 0)).toEqual({ beside: null, after: false, inGrid: true })
})
test('a file let go of beside an essential lands beside that one, wherever it stands by then, or nowhere', async () => {
  const keep = (place: Dropped | 'lost') => {
    if (place !== 'lost') landed(place, { rows: ['/space/c.md'], mark: null }, file)
    return workspace.bookmarks.list.map((one) => one.path)
  }
  const moved = await dropOn('tile', () => workspace.bookmarks.put('/space', [note('b.md'), note('a.md')]))
  expect(keep(moved)).toEqual(['b.md', 'c.md', 'a.md'])
  workspace.bookmarks.put('/space', [note('a.md'), note('b.md')])
  const gone = await dropOn('tile', () => workspace.bookmarks.put('/space', [note('a.md')]))
  expect(keep(gone)).toEqual(['a.md'])
})
test('a drop is lost when another space is shown before its code comes', async () => {
  expect(await dropOn('row', () => (workspace.activeSpaceId = 't'))).toBe('lost')
})
