import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'
import { memoryStorage } from '../../../../test/storage'

const hard = new Disk()
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => (await hard.invoke(command, args)) as T,
})
vi.mock('../../ui-kit/src/api', async (real) => ({
  ...(await real<object>()),
  scrollbar: () => ({ destroy: () => undefined }),
}))
const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
const { hiddenKinds, KINDS_KEY, BASES_WORD, EXPERIMENTAL_WORD } = await import('../../gates/src/api')
const { workspace, writeNoteText } = await import('../../workspace/src/api')
const { links } = await import('../../link-index/src/api')
const { account } = await import('../../accounts/src/api')
const { default: Reading } = await (await import('../../reading/src/api')).loadReading()
void (await import('../../launch/src/api')).startup.shown()
let times = 0
let note = ''
const FORM = 'views:\n  - type: form\n    name: New\n    order: [ note.stage ]\n'
const TWO = `${FORM}  - type: form\n    name: Other\n`
const fence = (code: string) => `\`\`\`base\n${code}\`\`\`\n`
const changed = async (words: string) => writeNoteText(workspace, note, workspace.active!.doc, words)
const said = (code: string, end: string) => `Words.\n\n> - deep\n>\n>   ![[Forms.base]]\n\n${fence(code)}\n${end}\n`
let shown: ReturnType<typeof mount> | null = null
let target: HTMLElement | null = null
const wait = (what: () => void) =>
  vi.waitFor(
    () => {
      flushSync()
      what()
    },
    { timeout: 10_000 },
  )
const titles = () => [...target!.querySelectorAll<HTMLInputElement>('form input.title')]
const typed = (field: HTMLInputElement, words: string) => {
  field.value = words
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
beforeEach(async () => {
  store.set(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, BASES_WORD]))
  hiddenKinds.restore()
  hard.reset()
  hard.folders.add('/space')
  note = `/space/Note ${++times}.md`
  hard.files.set(note, said(TWO, 'At first.'))
  hard.files.set('/space/Forms.base', FORM)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  await links.build('/space')
  await workspace.loadTree()
  await workspace.open(note)
  target = document.body.appendChild(document.createElement('div'))
  shown = mount(Reading, { target, props: { tab: workspace.active!, focused: true } })
  await wait(() => expect(titles()).toHaveLength(2))
  typed(titles()[0]!, 'In a list')
  typed(titles()[1]!, 'In a fence')
})
afterEach(async () => {
  if (shown) await unmount(shown)
  target?.remove()
})
const drawn = (one: HTMLElement) => one.querySelector('article')!.innerHTML.replace(/ style="[^"]*"/g, '')
async function likeOpened() {
  const fresh = document.createElement('div')
  const other = mount(Reading, { target: fresh, props: { tab: workspace.active!, focused: false } })
  await wait(() => expect(drawn(fresh)).toContain('<!--line 0-->'))
  await wait(() => expect(drawn(target!)).toBe(drawn(fresh)))
  await unmount(other)
}
const kept = () => expect(titles().map((one) => one.value)).toEqual(['In a list', 'In a fence'])
test('a database in a note that is drawn again stays the one it was, with what was typed into it (lxorb/orden-issues#3344)', async () => {
  const were = titles()
  await changed(`New first line.\n\n${said(TWO, 'Then this.')}`)
  await wait(() => expect(target?.textContent).toContain('Then this.'))
  expect(titles()).toEqual(were)
  kept()
})
test('what a note shows stays where only something else changed (lxorb/orden-issues#3344)', async () => {
  const [words, form] = [target!.querySelector('p'), titles()[0]]
  const places = links.version
  await writeNoteText(workspace, '/space/Forms.base', FORM, FORM.replace('New', 'Newer'))
  hard.files.set('/space/Third.md', 'More.\n')
  await links.build('/space')
  expect(links.version).not.toBe(places)
  await changed(`${said(TWO, 'At first.')}\nOne more.\n`)
  await wait(() => expect(target?.textContent).toContain('One more.'))
  expect(target!.querySelector('p')).toBe(words)
  expect(titles()[0]).toBe(form)
  kept()
})
test('a note drawn again shows what it shows when it is opened, whatever changed in it (lxorb/orden-issues#3344)', async () => {
  const notes = ['a - b c', 'new a - other c', 'new a - c', 'c c a', 'c c', 'c c c a -', '- a -'].map((one) =>
    one
      .split(' ')
      .map((word) => (word === '-' ? '- [ ] one\n- two\n' : `${word}\n`))
      .join('\n'),
  )
  for (const words of notes) {
    await changed(words)
    await likeOpened()
  }
  target!.querySelector('article > p')!.remove()
  await changed(`${workspace.active!.doc}\nOne more.\n`)
  await likeOpened()
})
test('a database that changed is drawn anew, and one that went is let go (lxorb/orden-issues#3344)', async () => {
  const [first, second] = titles()
  await changed(said(FORM, 'Shorter.'))
  await wait(() => expect(target?.textContent).toContain('Shorter.'))
  await wait(() => expect(titles()).toHaveLength(2))
  expect(titles()[0]).toBe(first)
  expect(titles()[1]).not.toBe(second)
  await changed('Nothing left.\n')
  await wait(() => expect(target?.textContent).toContain('Nothing left.'))
  expect(titles()).toHaveLength(0)
})
test('a database whose own words are changed in it stays the one it was (lxorb/orden-issues#3344)', async () => {
  const were = titles()
  const lines = () =>
    target!
      .querySelector('article')!
      .innerHTML.match(/<!--line \d+-->/g)
      ?.at(-1)
  const last = lines()
  const press = (name: string) =>
    wait(() => {
      const found = [...document.querySelectorAll('button')].filter(
        (one) => one.ariaLabel === name || one.textContent.trim() === name,
      )
      expect(found).not.toHaveLength(0)
      found.at(-1)?.click()
    })
  await press('Settings')
  await press('Lock view')
  await wait(() => expect(workspace.active!.doc).toContain('locked: true'))
  await wait(() => expect(lines()).not.toBe(last))
  expect(titles()).toEqual(were)
  kept()
})
test('a database that stays is closed once the reader may no longer trust its words (lxorb/orden-issues#3344)', async () => {
  const risky = 'filters: file.name.matches(/(a+)+$/)\nviews:\n  - type: table\n'
  await changed(`${said(TWO, 'At first.')}\n${fence(risky)}`)
  await wait(() => expect(target!.querySelectorAll('.base-block')).toHaveLength(3))
  expect(target?.textContent).not.toContain('This base cannot be read')
  const were = titles()
  account.token = 'one'
  account.heardGuest({ id: 'g1', name: 'Wren' })
  await wait(() =>
    expect(target!.querySelectorAll('.base-block')[2]?.textContent).toContain('This base cannot be read'),
  )
  expect(titles()).toEqual(were)
  kept()
})
