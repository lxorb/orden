import { providePort } from '@orden/contracts'
import { mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'

const disk = new Disk()
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => (await disk.invoke(command, args)) as T,
})
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { default: Reading } = await (await import('./api')).loadReading()
async function drawn(text: string, was?: string): Promise<HTMLElement> {
  const note = new NoteDoc(
    { kind: 'note', path: '/space/Plan.md', name: 'Plan.md', text, dirty: false },
    () => undefined,
  )
  const target = document.createElement('div')
  const shown = mount(Reading, {
    target,
    props: { tab: new Tab(note, ''), focused: false, ...(was === undefined ? {} : { was }) },
  })
  onTestFinished(() => unmount(shown))
  const page = target.querySelector('article')!
  await vi.waitFor(() => expect(page.childElementCount).toBeGreaterThan(1), { timeout: 10_000 })
  page.querySelector('.orden-note-head')?.remove()
  return page
}
const marked = (was: string, is: string) => drawn(is, was)
const without = (page: HTMLElement, change: 'added' | 'removed'): string => {
  const left = page.cloneNode(true) as HTMLElement
  for (const one of left.querySelectorAll(`.orden-${change}`)) one.remove()
  return left.textContent.replace(/\s+/g, ' ').trim()
}
const said = (page: HTMLElement, change: 'added' | 'removed') =>
  [...page.querySelectorAll(`.orden-${change}`)].map((one) => one.textContent.trim())

test('a version is drawn as its note is, whatever changed in it, with nothing marked where nothing changed (lxorb/orden-issues#3403)', async () => {
  const text =
    '# Trip\n\n| a | b |\n| - | - |\n| 1 | $x^2$ |\n\n$$\nA = QR\n$$\n\n- [ ] pack\n\n```js\nconst a = 1\n```\n'
  expect((await marked(text, text)).innerHTML).toBe((await drawn(text)).innerHTML)
})
test('the words that changed are marked, and each version can be read out of the page (lxorb/orden-issues#3403)', async () => {
  const was = '# Trip\n\nA flat in Alfama, near the river.\n\n- Thursday: Baixa\n- Sunday: home\n'
  const is =
    '# Trip to Lisbon\n\nA flat in Belém, near the river.\n\n- Thursday: Baixa\n- Friday: Belém\n- Sunday: home\n'
  const page = await marked(was, is)
  expect(said(page, 'added')).toEqual(['to Lisbon', 'Belém,', 'Friday: Belém'])
  expect(said(page, 'removed')).toEqual(['Alfama,'])
  expect(without(page, 'added')).toBe('Trip A flat in Alfama, near the river. Thursday: Baixa Sunday: home')
})
test('a changed table stays one table: a cell is marked inside, a row and a column as they are (lxorb/orden-issues#3403)', async () => {
  const page = await marked(
    '| day | lift |\n| - | - |\n| mon | 80 |\n| tue | 85 |\n',
    '| day | lift | rest |\n| - | - | - |\n| mon | 90 | 2 |\n| tue | 85 | 3 |\n| wed | 70 | 4 |\n',
  )
  expect(page.querySelectorAll('table')).toHaveLength(1)
  expect(page.querySelector('td:nth-child(2)')?.innerHTML).toBe(
    '<del class="orden-removed">80</del><ins class="orden-added">90</ins>',
  )
  expect([...page.querySelectorAll('tr, th, td')].filter((one) => one.matches('.orden-added'))).toHaveLength(4)
})
test('a formula, a picture and an address that changed are marked whole, the old one before the new (lxorb/orden-issues#3403)', async () => {
  const page = await marked(
    'So $A = QR$ holds.\n\nSee [the paper](https://example.com/one) for it.\n\n![Lake](lake.png)\n',
    'So $A = LU$ holds.\n\nSee [the paper](https://example.com/two) for it.\n\n![Lake](sea.png)\n',
  )
  const each = (change: string) => [
    page.querySelector(`.orden-${change} > [data-tex]`)?.getAttribute('data-tex'),
    page.querySelector(`.orden-${change} > a`)?.getAttribute('href'),
    page.querySelector(`.orden-${change} > img`) !== null,
  ]
  expect(each('removed')).toEqual(['A = QR', 'https://example.com/one', true])
  expect(each('added')).toEqual(['A = LU', 'https://example.com/two', true])
})
test('a task ticked off is shown as it was and as it is, one below the other (lxorb/orden-issues#3403)', async () => {
  const page = await marked('- [ ] Ask for the key\n- Go\n', '- [x] Ask for the key\n- Go\n')
  const items = [...page.querySelectorAll('li')].map((one) => [
    one.classList.item(1),
    one.querySelector('input')?.checked,
  ])
  expect(items).toEqual([
    ['orden-removed', false],
    ['orden-added', true],
    [null, undefined],
  ])
})
test('a gone word keeps the space before it, and an old cover leaves the head to the new one (lxorb/orden-issues#3403)', async () => {
  const page = await marked(
    '---\ncover: lake.png\n---\nIt takes *three* hours. Then rest there.\n\nEnd.\n',
    '---\ncover: sea.png\n---\nIt takes *four* days. Then rest there.\n\nEnd.\n',
  )
  expect(page.querySelector('p')?.textContent).toContain('It takes three hours.')
  expect([...page.querySelectorAll('.orden-cover')].map((one) => one.classList.contains('orden-added'))).toEqual([true])
})
test('code keeps its lines, and what is gone leaves no second place to jump to (lxorb/orden-issues#3403)', async () => {
  const page = await marked(
    '```js\nconst a = 1\nreturn a\n```\n\nAn old end. ^end\n',
    '```js\nconst a = 2\nreturn a\n```\n\nSome other words here now. ^end\n',
  )
  expect(without(page, 'removed')).toContain('const a = 2 return a')
  expect(page.querySelector('pre')?.textContent.trim().split('\n')).toHaveLength(2)
  expect(page.querySelectorAll('[id="^end"]')).toHaveLength(1)
})
